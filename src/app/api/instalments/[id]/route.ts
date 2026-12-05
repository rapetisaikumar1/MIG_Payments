import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { savePaymentForm } from "@/lib/services/payment-form";

// PATCH /api/instalments/:id
//   { amountReceived?, amountReceivedCents?, dateReceived?, method?, reference?, notes?, markPaid?,
//     actualPayments?: [{ id?, method, currency, amount }] }
//   -> the saved instalment; with actualPayments given, plus actualPayments: ActualPaymentView[]
// Records the payment and, when actualPayments is given, replaces the instalment's whole list
// of actual payment entries in the same save (left out, the stored entries are kept). A
// received amount above zero needs at least one entry, and entries need a received amount
// above zero (checked on the values the save would leave); otherwise 400 and nothing is saved.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("payment:record");
    const instalment = await savePaymentForm(user, id, await request.json());
    return json(instalment);
  } catch (error) {
    return handleError(error);
  }
}
