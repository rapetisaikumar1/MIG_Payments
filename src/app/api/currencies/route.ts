import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createCurrency, listCurrencies } from "@/lib/services/currencies";

// GET /api/currencies -> CurrencyView[] (every currency, in dropdown order)
export async function GET() {
  try {
    const actor = await requirePermission("currency:manage");
    return json(await listCurrencies(actor));
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/currencies { code, name } -> 201 CurrencyView (added at the end of the list)
export async function POST(request: Request) {
  try {
    const actor = await requirePermission("currency:manage");
    return json(await createCurrency(actor, await request.json()), 201);
  } catch (error) {
    return handleError(error);
  }
}
