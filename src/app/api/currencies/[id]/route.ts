import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { updateCurrency } from "@/lib/services/currencies";

type Context = { params: Promise<{ id: string }> };

// PATCH /api/currencies/:id { name?, active? } -> CurrencyView (the code can't change)
export async function PATCH(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("currency:manage");
    return json(await updateCurrency(actor, id, await request.json()));
  } catch (error) {
    return handleError(error);
  }
}
