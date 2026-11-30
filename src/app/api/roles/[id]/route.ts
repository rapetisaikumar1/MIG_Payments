import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { deleteRole, getRole, updateRole } from "@/lib/services/roles";

type Context = { params: Promise<{ id: string }> };

// GET /api/roles/:id -> RoleView
export async function GET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("role:view");
    return json(await getRole(actor, id));
  } catch (error) {
    return handleError(error);
  }
}

// PATCH /api/roles/:id { name?, description?, permissions? } -> RoleView
export async function PATCH(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("role:manage");
    return json(await updateRole(actor, id, await request.json()));
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/roles/:id -> { ok: true }
export async function DELETE(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("role:manage");
    return json(await deleteRole(actor, id));
  } catch (error) {
    return handleError(error);
  }
}
