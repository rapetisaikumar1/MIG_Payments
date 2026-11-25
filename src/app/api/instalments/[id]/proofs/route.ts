import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addProofs } from "@/lib/services/proofs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    const form = await request.formData();
    const files = form.getAll("file").filter((entry): entry is File => entry instanceof File);
    const proofs = await addProofs(
      user,
      id,
      await Promise.all(
        files.map(async (file) => ({
          bytes: Buffer.from(await file.arrayBuffer()),
          declaredType: file.type,
          originalName: file.name || "screenshot",
        })),
      ),
    );
    return json({
      proofs: proofs.map((proof) => ({
        id: proof.id,
        originalName: proof.originalName,
        contentType: proof.contentType,
        sizeBytes: proof.sizeBytes,
        driveUrl: proof.driveUrl,
      })),
    }, 201);
  } catch (error) {
    return handleError(error);
  }
}
