import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { readProof, removeProof } from "@/lib/services/proofs";
import { PROOF_MIME } from "@/lib/storage/inspect-proof";

// Saved copies get a real extension (".png", not ".img") so they open in the right app.
const EXTENSION_BY_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(PROOF_MIME).map(([extension, mime]) => [mime, extension]),
);

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("consultant:view");
    const { proof, bytes, url } = await readProof(user, id);
    if (url !== undefined) {
      // Large file on Supabase Storage: send the browser to a 60-second signed URL.
      return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "private, no-store" } });
    }
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": proof.contentType,
        "content-length": String(bytes.length),
        "content-disposition": `inline; filename="${proof.id}.${EXTENSION_BY_MIME[proof.contentType] ?? "bin"}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    await removeProof(user, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
