import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { movePaymentMethod } from "@/lib/services/payment-methods";
import { paymentMethodMoveSchema } from "@/lib/validators";

type Context = { params: Promise<{ id: string }> };

// POST /api/payment-methods/:id/move { direction: "up" | "down" } -> { ok: true }
export async function POST(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("payment_method:manage");
    const { direction } = paymentMethodMoveSchema.parse(await request.json());
    await movePaymentMethod(actor, id, direction);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
