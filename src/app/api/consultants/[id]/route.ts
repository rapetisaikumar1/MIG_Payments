import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { setConsultantArchived, updateConsultant } from "@/lib/services/consultants";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as { archived?: boolean };
    if (typeof body.archived === "boolean" && Object.keys(body).length === 1) {
      const user = await requirePermission("consultant:archive");
      const consultant = await setConsultantArchived(user, id, body.archived);
      return json(consultant);
    }
    const user = await requirePermission("consultant:edit");
    const consultant = await updateConsultant(user, id, body);
    return json(consultant);
  } catch (error) {
    return handleError(error);
  }
}
