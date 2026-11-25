import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { closePlanEarly } from "@/lib/services/plans";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const user = await requirePermission("plan:close");
    const plan = await closePlanEarly(user, id, await request.json());
    return json(plan);
  } catch (error) {
    return handleError(error);
  }
}
