import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createRole, listRoles } from "@/lib/services/roles";

// GET /api/roles -> { roles: RoleView[] }
export async function GET() {
  try {
    const actor = await requirePermission("role:view");
    return json({ roles: await listRoles(actor) });
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/roles { name, description?, permissions: string[] } -> 201 RoleView
export async function POST(request: Request) {
  try {
    const actor = await requirePermission("role:manage");
    return json(await createRole(actor, await request.json()), 201);
  } catch (error) {
    return handleError(error);
  }
}
