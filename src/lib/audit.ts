import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Writes an audit row. Pass `db` (an interactive transaction client) to commit the
 * audit entry atomically with the change it describes.
 */
export async function writeAudit(
  entry: {
    actor: { id: string; email: string; name: string } | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    before?: Prisma.InputJsonValue | null;
    after?: Prisma.InputJsonValue | null;
  },
  db: Prisma.TransactionClient = prisma,
) {
  await db.auditLog.create({
    data: {
      actorId: entry.actor?.id,
      actorEmail: entry.actor?.email,
      actorName: entry.actor?.name,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary,
      before: entry.before ?? undefined,
      after: entry.after ?? undefined,
    },
  });
}
