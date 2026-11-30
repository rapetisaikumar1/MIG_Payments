import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { resetUserPassword } from "@/lib/services/users";

// POST /api/users/:id/password { password } | { generate: true }
//   -> { user: UserView, temporaryPassword?: string }  (temporaryPassword only when generated)
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const actor = await requirePermission("user:manage");
    const result = await resetUserPassword(actor, id, await request.json());
    // The generated password is shown once; keep it out of any cache.
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return handleError(error);
  }
}
