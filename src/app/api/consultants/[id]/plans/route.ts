import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createPlan } from "@/lib/services/plans";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("plan:create");
    const plan = await createPlan(user, id, await request.json());
    return json(plan, 201);
  } catch (error) {
    return handleError(error);
  }
}
