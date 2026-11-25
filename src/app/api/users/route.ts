import { prisma } from "@/lib/prisma";
import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createUser } from "@/lib/services/users";

export async function GET() {
  try {
    await requirePermission("user:manage");
    const users = await prisma.user.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
    });
    return json(users.map((user) => ({ ...user, createdAt: user.createdAt.toISOString() })));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requirePermission("user:manage");
    const user = await createUser(actor, await request.json());
    return json(user, 201);
  } catch (error) {
    return handleError(error);
  }
}
