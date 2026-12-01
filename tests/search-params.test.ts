import { describe, expect, it } from "vitest";
import { firstParam, firstParams } from "@/lib/search-params";

// Regression: /users?q=a&q=b, /audit?action=A&action=B and /login?next=/a&next=/b crashed
// (string methods / Prisma filters called with an array) and showed the error page.
describe("search params", () => {
  it("keeps the first value of a repeated key", () => {
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam("a")).toBe("a");
    expect(firstParam(undefined)).toBeUndefined();
    expect(firstParam([])).toBeUndefined();
  });

  it("normalises only the listed keys", () => {
    const params = firstParams({ q: ["x", "y"], action: "LOGIN", page: ["2", "3"], other: ["z"] }, ["q", "action", "page", "to"] as const);
    expect(params).toEqual({ q: "x", action: "LOGIN", page: "2" });
    expect("to" in params).toBe(false);
  });
});
