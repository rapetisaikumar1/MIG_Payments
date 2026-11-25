import bcrypt from "bcryptjs";
import { PrismaClient, type Currency } from "@prisma/client";
import { addMonthsISO, parseDateOnly, todayISO } from "../src/lib/dates";
import { generateSchedule } from "../src/lib/schedule";
import { solidPng } from "../src/lib/storage/solid-png";
import { LocalProofStorage } from "../src/lib/storage/proof-storage";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "MigDemo123!";

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL || "admin@mig.example").toLowerCase();
  const adminName = process.env.ADMIN_NAME || "Amina Rahman";
  const adminPassword = process.env.ADMIN_PASSWORD || "Admin12345!";
  const adminHash = await bcrypt.hash(adminPassword, 12);
  const demoHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { name: adminName, passwordHash: adminHash, role: "ADMIN", active: true },
    create: { email: adminEmail, name: adminName, passwordHash: adminHash, role: "ADMIN" },
  });

  const demoUsers = [
    { email: "manager@mig.example", name: "Daniel Cho", role: "ACCOUNTS_MANAGER" as const },
    { email: "staff@mig.example", name: "Priya Singh", role: "ACCOUNTS_STAFF" as const },
    { email: "viewer@mig.example", name: "Owen Brooks", role: "VIEWER" as const },
  ];
  for (const user of demoUsers) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, role: user.role, passwordHash: demoHash, active: true, invitedById: admin.id },
      create: { ...user, passwordHash: demoHash, invitedById: admin.id },
    });
  }

  const demoEmails = [
    "helena.okonkwo@example.com",
    "marcus.leblanc@example.com",
    "sofia.alvarez@example.com",
    "jonah.patel@example.com",
    "amelia.chen@example.com",
    "noah.ibrahim@example.com",
    "claire.beaulieu@example.com",
  ];
  await prisma.consultant.deleteMany({ where: { email: { in: demoEmails } } });

  const staff = await prisma.user.findUniqueOrThrow({ where: { email: "staff@mig.example" } });
  const manager = await prisma.user.findUniqueOrThrow({ where: { email: "manager@mig.example" } });
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthFifteenth = `${today.slice(0, 7)}-15`;

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Helena Okonkwo",
      phone: "+1 416 555 0148",
      email: "helena.okonkwo@example.com",
      currency: "USD",
      notes: "Business analyst. Placed at Northwind Logistics.",
    },
    label: "Northwind Logistics — business analyst",
    totalCents: 1_800_000,
    months: 12,
    firstDate: addMonthsISO(monthFifteenth, -8),
    receipts(rows) {
      return rows.map((row) => (row.dueDate < today ? { amountCents: row.amountCents, date: row.dueDate, method: "EFT", verification: "CONFIRMED" as const } : null));
    },
  });

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Marcus Leblanc",
      phone: "+1 514 555 0194",
      email: "marcus.leblanc@example.com",
      currency: "CAD",
      notes: "Project manager at Harbour & Co. August payment was short.",
    },
    label: "Harbour & Co. — project manager",
    totalCents: 960_000,
    months: 8,
    firstDate: addMonthsISO(monthStart, -5),
    receipts(rows) {
      return rows.map((row, index) => {
        if (index === 0 || index === 1) return { amountCents: row.amountCents, date: row.dueDate, method: "Bank transfer", verification: "CONFIRMED" as const };
        if (index === 2 && row.dueDate < today) {
          return {
            amountCents: 60_000,
            date: row.dueDate,
            method: "Cheque",
            reference: "CHQ-4418",
            verification: "REJECTED" as const,
            rejectionReason: "Cheque image is CAD 400, not the CAD 600 recorded.",
          };
        }
        return null;
      });
    },
  });

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Sofia Alvarez",
      phone: "+1 647 555 0172",
      email: "sofia.alvarez@example.com",
      currency: "USD",
      notes: "Product designer at Lumen Health. October arrived in the following month.",
    },
    label: "Lumen Health — product designer",
    totalCents: 750_000,
    months: 5,
    firstDate: addMonthsISO(monthStart, -2),
    receipts(rows) {
      return rows.map((row, index) => {
        if (index === 0) return { amountCents: row.amountCents, date: row.dueDate, method: "Wire", reference: "LUMEN-09", verification: "CONFIRMED" as const };
        if (index === 1) return { amountCents: row.amountCents, date: monthStart.replace(/-01$/, "-02"), method: "Wire", reference: "LUMEN-10", verification: "CONFIRMED" as const };
        if (index === 2 && today >= `${today.slice(0, 7)}-10`) {
          return { amountCents: 50_000, date: `${today.slice(0, 7)}-10`, method: "EFT", reference: "LUMEN-11-PART" };
        }
        return null;
      });
    },
  });

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Jonah Patel",
      phone: "+1 604 555 0119",
      email: "jonah.patel@example.com",
      currency: "CAD",
      notes: "Data engineer at Birch Analytics. Schedule includes a few cents on the last instalment.",
    },
    label: "Birch Analytics — data engineer",
    totalCents: 1_000_000,
    months: 6,
    firstDate: addMonthsISO(monthStart, -3),
    receipts(rows) {
      return rows.map((row, index) => {
        if (index === 0) return { amountCents: row.amountCents, date: row.dueDate, method: "Interac", verification: "CONFIRMED" as const };
        if (index === 2 && row.dueDate < today) return { amountCents: 50_000, date: row.dueDate, method: "EFT" };
        return null;
      });
    },
  });

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Amelia Chen",
      phone: "+1 403 555 0160",
      email: "amelia.chen@example.com",
      currency: "USD",
      notes: "Placement fee paid in full.",
    },
    label: "Fieldnote Studio — accountant",
    totalCents: 400_000,
    months: 4,
    firstDate: addMonthsISO(monthStart, -8),
    status: "COMPLETED",
    receipts(rows) {
      return rows.map((row) => ({ amountCents: row.amountCents, date: row.dueDate, method: "EFT", verification: "CONFIRMED" as const }));
    },
  });

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Noah Ibrahim",
      phone: "+1 780 555 0133",
      email: "noah.ibrahim@example.com",
      currency: "CAD",
      notes: "Starts next month. No receipts yet.",
    },
    label: "Maple Grid — implementation consultant",
    totalCents: 600_000,
    months: 6,
    firstDate: addMonthsISO(monthStart, 1),
    receipts: () => [],
  });

  await createPlan({
    createdById: admin.id,
    recorderId: staff.id,
    verifierId: manager.id,
    consultant: {
      name: "Claire Beaulieu",
      phone: "+1 438 555 0188",
      email: "claire.beaulieu@example.com",
      currency: "USD",
      notes: "Coordinator at Copperline Retail. The contract ended before any instalments were collected.",
    },
    label: "Copperline Retail — coordinator",
    totalCents: 540_000,
    months: 6,
    firstDate: addMonthsISO(monthFifteenth, -5),
    receipts: () => [],
  });

  const clairePlan = await prisma.paymentPlan.findFirst({
    where: { consultant: { email: "claire.beaulieu@example.com" } },
    include: { instalments: true },
  });
  if (clairePlan) {
    await prisma.paymentPlan.update({
      where: { id: clairePlan.id },
      data: {
        status: "CLOSED_EARLY",
        closureReason: "JOB_LOSS",
        closureNotes: "Copperline ended the placement. No further instalments will be collected.",
        closureDate: parseDateOnly(addMonthsISO(monthStart, -1)),
        closedById: manager.id,
        closedAt: new Date(),
      },
    });
    await prisma.instalment.updateMany({
      where: { planId: clairePlan.id },
      data: { waived: true },
    });
  }

  const proofInstalment = await prisma.instalment.findFirst({
    where: { sequence: 1, plan: { consultant: { email: "sofia.alvarez@example.com" } } },
  });
  if (proofInstalment) {
    const bytes = solidPng();
    const storageKey = `${proofInstalment.id}/seedreceipt01.png`;
    await new LocalProofStorage().put(storageKey, bytes);
    await prisma.paymentProof.create({
      data: {
        instalmentId: proofInstalment.id,
        originalName: "lumen-wire.png",
        contentType: "image/png",
        sizeBytes: bytes.length,
        storageKey,
        uploadedById: staff.id,
      },
    });
  }

  console.log("Seeded MiG Payments.");
  console.log(`Admin: ${adminEmail} / ${adminPassword}`);
  console.log(`Demo manager, staff, viewer password: ${DEMO_PASSWORD}`);
}

async function createPlan(input: {
  createdById: string;
  recorderId: string;
  verifierId: string;
  consultant: { name: string; phone: string; email: string; currency: Currency; notes: string };
  label: string;
  totalCents: number;
  months: number;
  firstDate: string;
  status?: "ACTIVE" | "COMPLETED";
  receipts: (rows: { dueDate: string; amountCents: number }[]) => Array<{
    amountCents: number;
    date: string;
    method: string;
    reference?: string;
    verification?: "PENDING" | "CONFIRMED" | "REJECTED";
    rejectionReason?: string;
  } | null>;
}) {
  const schedule = generateSchedule(input.totalCents, input.months, input.firstDate);
  const receipts = input.receipts(schedule);
  const consultant = await prisma.consultant.create({
    data: {
      ...input.consultant,
      createdById: input.createdById,
    },
  });
  await prisma.paymentPlan.create({
    data: {
      consultantId: consultant.id,
      label: input.label,
      currency: input.consultant.currency,
      totalAmountCents: input.totalCents,
      firstPaymentDate: parseDateOnly(schedule[0].dueDate),
      status: input.status ?? "ACTIVE",
      createdById: input.createdById,
      instalments: {
        create: schedule.map((row, index) => {
          const receipt = receipts[index];
          return {
            sequence: index + 1,
            dueDate: parseDateOnly(row.dueDate),
            amountDueCents: row.amountCents,
            amountReceivedCents: receipt?.amountCents ?? 0,
            dateReceived: receipt ? parseDateOnly(receipt.date) : null,
            method: receipt?.method ?? null,
            reference: receipt?.reference ?? null,
            updatedById: receipt ? input.recorderId : null,
            verificationStatus: receipt ? receipt.verification ?? "PENDING" : "NONE",
            recordedById: receipt ? input.recorderId : null,
            recordedAt: receipt ? new Date() : null,
            verifiedById: receipt && receipt.verification && receipt.verification !== "PENDING" ? input.verifierId : null,
            verifiedAt: receipt && receipt.verification && receipt.verification !== "PENDING" ? new Date() : null,
            rejectionReason: receipt?.rejectionReason ?? null,
          };
        }),
      },
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
