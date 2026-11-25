import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import { assertValidProof, detectProof } from "@/lib/storage/inspect-proof";
import { solidPng } from "@/lib/storage/solid-png";

describe("transaction proof files", () => {
  const png = solidPng(8, 8);

  it("accepts a real PNG and rejects other bytes", () => {
    expect(detectProof(png)).toEqual({ mime: "image/png", extension: "png" });
    expect(assertValidProof(png, "image/png").extension).toBe("png");
    expect(detectProof(Buffer.from("hello"))).toBeNull();
    expect(() => assertValidProof(Buffer.from("%PDF-1.4\n"), "image/png")).toThrow(ValidationError);
    expect(() => assertValidProof(Buffer.alloc(0))).toThrow(ValidationError);
  });

  it("accepts JPEG, WEBP, and PDF signatures", () => {
    expect(detectProof(Buffer.from([0xff, 0xd8, 0xff, 0x00]))?.extension).toBe("jpg");
    const webp = Buffer.alloc(12);
    webp.write("RIFF", 0, "ascii");
    webp.write("WEBP", 8, "ascii");
    expect(detectProof(webp)?.extension).toBe("webp");
    expect(detectProof(Buffer.from("%PDF-1.7"))?.extension).toBe("pdf");
  });

  it("rejects a file over the size limit", () => {
    process.env.PROOF_MAX_BYTES = "20";
    expect(() => assertValidProof(png, "image/png")).toThrow(/8 MB|smaller/);
    delete process.env.PROOF_MAX_BYTES;
  });
});
