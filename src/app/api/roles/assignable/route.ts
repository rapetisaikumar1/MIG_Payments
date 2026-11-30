import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { listAssignableRoles } from "@/lib/services/roles";

// GET /api/roles/assignable -> { roles: AssignableRole[] }
// Roles the signed-in user may give to someone (user create/edit forms). Needs user:manage,
// not role:view, so user managers can pick a role without seeing the role editor.
export async function GET() {
  try {
    const actor = await requirePermission("user:manage");
    return json({ roles: await listAssignableRoles(actor) });
  } catch (error) {
    return handleError(error);
  }
}
