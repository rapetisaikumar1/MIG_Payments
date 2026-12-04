import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { saveActualPayments } from "@/lib/services/actual-payments";

type Context = { params: Promise<{ id: string }> };

// PUT /api/instalments/:id/actual-payments { entries: [{ id?, currency, amount }] }
//   -> { entries: ActualPaymentView[] }
// Replaces the instalment's whole list of reference-only actual payment entries.
export async function PUT(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("payment:record");
    const entries = await saveActualPayments(actor, id, await request.json());
    return json({ entries });
  } catch (error) {
    return handleError(error);
  }
}
