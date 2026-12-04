import { describe, expect, it } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import nextConfig from "../next.config";

describe("response headers (next.config)", () => {
  it("hides the framework banner, keeps pages out of search engines and API responses out of caches", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    const rules = (await nextConfig.headers?.()) ?? [];
    const all = rules.find((rule) => rule.source === "/:path*")?.headers ?? [];
    expect(all).toContainEqual({ key: "X-Robots-Tag", value: "noindex, nofollow" });
    expect(all).toContainEqual({ key: "X-Content-Type-Options", value: "nosniff" });
    const noStore = rules.filter((rule) =>
      rule.headers.some((header) => header.key === "Cache-Control" && header.value === "no-store"),
    );
    expect(noStore).toHaveLength(1);
    // Matched the way Next matches header sources (strict, case-insensitive).
    const matches = getPathMatch(noStore[0].source, { strict: true, removeUnnamedParams: true });
    for (const path of ["/api", "/api/users", "/api/auth/login", "/api/instalments/abc/proofs", "/api/proofs", "/api/proofs/abc/extra", "/api/proofsx/abc", "/api/reports/export"]) {
      expect(matches(path), path).not.toBe(false);
    }
    // GET /api/proofs/{id} sets its own Cache-Control (private browser caching; no-store on errors).
    expect(matches("/api/proofs/abc123")).toBe(false);
  });
});
