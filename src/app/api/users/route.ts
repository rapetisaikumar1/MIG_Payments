import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createUser, listUsers } from "@/lib/services/users";

// GET /api/users?q=&roleId=&status=active|inactive|all  -> { users: UserView[] }
export async function GET(request: Request) {
  try {
    const actor = await requirePermission("user:view");
    const params = new URL(request.url).searchParams;
    const users = await listUsers(actor, {
      q: params.get("q") ?? undefined,
      roleId: params.get("roleId") ?? undefined,
      status: params.get("status") ?? undefined,
    });
    return json({ users });
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/users { name, email, roleId, password, mustChangePassword? } -> 201 UserView
export async function POST(request: Request) {
  try {
    const actor = await requirePermission("user:manage");
    const user = await createUser(actor, await request.json());
    return json(user, 201);
  } catch (error) {
    return handleError(error);
  }
}
