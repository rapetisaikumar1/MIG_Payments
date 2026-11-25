import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { verifyPayment } from "@/lib/services/verification";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:verify");
    const instalment = await verifyPayment(user, id, await request.json());
    return json(instalment);
  } catch (error) {
    return handleError(error);
  }
}
