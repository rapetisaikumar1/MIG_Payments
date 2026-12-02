import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addProofs, addUploadedProofs } from "@/lib/services/proofs";

export const maxDuration = 60;

// Sent after the browser has uploaded the files straight to proof storage.
const uploadedSchema = z.object({
  uploads: z.array(
    z.object({
      path: z.string(),
      originalName: z.string(),
      declaredType: z.string().optional(),
    }),
  ),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    let proofs;
    if (request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      const { uploads } = uploadedSchema.parse(await request.json());
      proofs = await addUploadedProofs(
        user,
        id,
        uploads.map((upload) => ({ ...upload, originalName: upload.originalName || "screenshot" })),
      );
    } else {
      const form = await request.formData().catch(() => {
        throw new ValidationError("Send the files as multipart form data");
      });
      const files = form.getAll("file").filter((entry): entry is File => entry instanceof File);
      proofs = await addProofs(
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
    }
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
