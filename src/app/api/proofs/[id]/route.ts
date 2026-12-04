import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { readProof, removeProof } from "@/lib/services/proofs";
import { PROOF_MIME } from "@/lib/storage/inspect-proof";

// Saved copies get a real extension (".png", not ".img") so they open in the right app.
const EXTENSION_BY_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(PROOF_MIME).map(([extension, mime]) => [mime, extension]),
);

// next.config.ts leaves this route out of its blanket "/api: no-store" header (config headers
// override route headers), so every response here sets its own Cache-Control.
const NO_STORE = "private, no-store";

// A proof's bytes never change under its id (removing a file deletes the id), so the browser
// may reuse them for a day: revisits and the preview dialog then skip the round trip.
// - private: only this browser stores it, never Hostinger's CDN or another shared cache
//   (CDN-Cache-Control repeats that for CDNs that read it, RFC 9213).
// - Vary: Cookie: the cached copy is used only with the same session cookie, so after a
//   logout or another account signs in, the request goes back to the server and its checks.
const PROOF_CACHE_HEADERS = {
  "cache-control": "private, max-age=86400, immutable",
  "cdn-cache-control": "no-store",
  vary: "Cookie",
};

function noStore(response: NextResponse): NextResponse {
  response.headers.set("cache-control", NO_STORE);
  return response;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    // The pending check is handed over so the proof row loads alongside it (401/403 still
    // come before 404, and the row is used only after the check passes).
    const { proof, bytes, url } = await readProof(requirePermission("consultant:view"), id);
    if (url !== undefined) {
      // Large file on Supabase Storage: send the browser to a 60-second signed URL.
      // Never cached: a stored redirect would outlive the URL it points to.
      return NextResponse.redirect(url, { status: 302, headers: { "cache-control": NO_STORE } });
    }
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": proof.contentType,
        "content-length": String(bytes.length),
        "content-disposition": `inline; filename="${proof.id}.${EXTENSION_BY_MIME[proof.contentType] ?? "bin"}"`,
        "x-content-type-options": "nosniff",
        ...PROOF_CACHE_HEADERS,
      },
    });
  } catch (error) {
    // 401 / 403 / 404 must not be reused once the user signs in or is given access.
    return noStore(handleError(error));
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    await removeProof(user, id);
    return noStore(NextResponse.json({ ok: true }));
  } catch (error) {
    return noStore(handleError(error));
  }
}
