import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { createConsultant } from "@/lib/services/consultants";

export async function POST(request: Request) {
  try {
    const user = await requirePermission("consultant:create");
    const body = await request.json();
    const consultant = await createConsultant(user, body);
    return json(consultant, 201);
  } catch (error) {
    return handleError(error);
  }
}
