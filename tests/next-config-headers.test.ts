import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("response headers (next.config)", () => {
  it("hides the framework banner, keeps pages out of search engines and API responses out of caches", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    const rules = (await nextConfig.headers?.()) ?? [];
    const all = rules.find((rule) => rule.source === "/:path*")?.headers ?? [];
    expect(all).toContainEqual({ key: "X-Robots-Tag", value: "noindex, nofollow" });
    expect(all).toContainEqual({ key: "X-Content-Type-Options", value: "nosniff" });
    const api = rules.find((rule) => rule.source === "/api/:path*")?.headers ?? [];
    expect(api).toContainEqual({ key: "Cache-Control", value: "no-store" });
  });
});
