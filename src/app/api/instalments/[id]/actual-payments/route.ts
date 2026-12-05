import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { saveActualPaymentsForm } from "@/lib/services/payment-form";

type Context = { params: Promise<{ id: string }> };

// PUT /api/instalments/:id/actual-payments { entries: [{ id?, method, currency, amount }] }
//   -> { entries: ActualPaymentView[] }   (ActualPaymentView = { id, method, currency, amount })
// Replaces the instalment's whole list of reference-only actual payment entries. A new entry
// needs an active payment method; an existing one may keep the method it was saved with.
// Never changes the instalment itself. Checked against the stored received amount: entries
// need a received amount above zero, and one above zero cannot be left without entries (400).
export async function PUT(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("payment:record");
    const entries = await saveActualPaymentsForm(actor, id, await request.json());
    return json({ entries });
  } catch (error) {
    return handleError(error);
  }
}
