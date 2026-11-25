import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { deletePlan, updatePlan } from "@/lib/services/plans";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("plan:edit");
    const plan = await updatePlan(user, id, await request.json());
    return json(plan);
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("plan:delete");
    await deletePlan(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
