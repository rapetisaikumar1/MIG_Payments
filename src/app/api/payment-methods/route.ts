import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createPaymentMethod, listPaymentMethods } from "@/lib/services/payment-methods";

// GET /api/payment-methods -> PaymentMethodView[] (every method, in dropdown order)
export async function GET() {
  try {
    const actor = await requirePermission("payment_method:manage");
    return json(await listPaymentMethods(actor));
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/payment-methods { name } -> 201 PaymentMethodView (added at the end of the list)
export async function POST(request: Request) {
  try {
    const actor = await requirePermission("payment_method:manage");
    return json(await createPaymentMethod(actor, await request.json()), 201);
  } catch (error) {
    return handleError(error);
  }
}
