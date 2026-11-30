import { z } from "zod";
import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { prepareProofUploads } from "@/lib/services/proofs";

const schema = z.object({
  files: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      size: z.number().int().nonnegative(),
    }),
  ),
});

// Returns signed upload URLs when proof storage supports direct browser uploads,
// or { mode: "form" } to tell the client to POST the files to ../proofs as multipart.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    const { files } = schema.parse(await request.json());
    return json(await prepareProofUploads(user, id, files));
  } catch (error) {
    return handleError(error);
  }
}
