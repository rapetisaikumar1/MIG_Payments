import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getUser, updateUser } from "@/lib/services/users";

type Context = { params: Promise<{ id: string }> };

// GET /api/users/:id -> UserView
export async function GET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("user:view");
    return json(await getUser(actor, id));
  } catch (error) {
    return handleError(error);
  }
}

// PATCH /api/users/:id { name?, email?, roleId?, active? } -> UserView
export async function PATCH(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("user:manage");
    return json(await updateUser(actor, id, await request.json()));
  } catch (error) {
    return handleError(error);
  }
}
