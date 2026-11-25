import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { updateUser } from "@/lib/services/users";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("user:manage");
    const user = await updateUser(actor, id, await request.json());
    return json(user);
  } catch (error) {
    return handleError(error);
  }
}
