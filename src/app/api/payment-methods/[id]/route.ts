import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { deletePaymentMethod, updatePaymentMethod } from "@/lib/services/payment-methods";

type Context = { params: Promise<{ id: string }> };

// PATCH /api/payment-methods/:id { name?, currency?, active? } -> PaymentMethodView (currency: the
// current code unchanged or an active code; it can never be removed)
export async function PATCH(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("payment_method:manage");
    return json(await updatePaymentMethod(actor, id, await request.json()));
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/payment-methods/:id -> { ok: true } (only when no payment uses it)
export async function DELETE(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("payment_method:manage");
    await deletePaymentMethod(actor, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
