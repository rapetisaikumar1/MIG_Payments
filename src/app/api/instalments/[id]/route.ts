import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { recordPayment } from "@/lib/services/payments";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    const instalment = await recordPayment(user, id, await request.json());
    return json(instalment);
  } catch (error) {
    return handleError(error);
  }
}
