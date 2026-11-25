import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { readProof, removeProof } from "@/lib/services/proofs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("consultant:view");
    const { proof, bytes } = await readProof(user, id);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": proof.contentType,
        "content-length": String(bytes.length),
        "content-disposition": `inline; filename="${proof.id}.${proof.contentType === "application/pdf" ? "pdf" : "img"}"`,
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
