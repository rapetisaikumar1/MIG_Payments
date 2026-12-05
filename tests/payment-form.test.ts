import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { saveActualPayments } from "@/lib/services/actual-payments";
import {
  ACTUAL_PAYMENT_REQUIRED_MESSAGE,
  RECEIVED_AMOUNT_REQUIRED_MESSAGE,
} from "@/lib/services/payment-form";
import { PATCH as paymentRoute } from "@/app/api/instalments/[id]/route";
import { PUT as entriesRoute } from "@/app/api/instalments/[id]/actual-payments/route";
import { asActor, jsonRequest, makeUser, params, resetDb, setToken, signInAs } from "./helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => {
      const value = (globalThis as { __migToken?: string }).__migToken;
      return value ? { name: "mig_session", value } : undefined;
    },
    set: () => {},
    delete: () => {},
  }),
}));

beforeEach(async () => {
  await resetDb();
  setToken(undefined);
});

type Entry = { id: string; method: string | null; currency: string; amount: string };

/** Staff signed in, and a CAD plan whose first instalment is due 1,000.00. */
async function setup() {
  const admin = asActor(await makeUser("ADMIN", "form-admin@example.com"));
  const staff = asActor(await makeUser("ACCOUNTS_STAFF", "form-staff@example.com"));
  const consultant = await createConsultant(admin, { name: "Charvi", currency: "CAD" });
  const plan = await createPlan(admin, consultant.id, {
    label: "Charvi placement",
    instalments: [
      { dueDate: "2026-03-01", amountCents: 100_000 },
      { dueDate: "2026-04-01", amountCents: 100_000 },
    ],
  });
  const id = plan.instalments[0].id;
  await signInAs(staff);
  const patch = (body: unknown) => paymentRoute(jsonRequest(`/api/instalments/${id}`, "PATCH", body), params({ id }));
  const put = (body: unknown) =>
    entriesRoute(jsonRequest(`/api/instalments/${id}/actual-payments`, "PUT", body), params({ id }));
  return { staff, id, patch, put };
}

const ENTRY = { method: "EFT", currency: "CAD", amount: "600.00" };

async function stored(id: string) {
  const instalment = await prisma.instalment.findUniqueOrThrow({ where: { id } });
  const entries = await prisma.actualPayment.findMany({ where: { instalmentId: id }, orderBy: { position: "asc" } });
  const audit = await prisma.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } });
  return { instalment, entries, audit };
}

async function expectError(response: Response, message: string) {
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: message });
}

describe("PATCH /api/instalments/:id with actual payments", () => {
  it("saves the payment and its entries together and returns the saved entries", async () => {
    const { id, patch } = await setup();
    const res = await patch({
      amountReceived: "600.00",
      dateReceived: "2026-03-02",
      notes: "first part",
      actualPayments: [ENTRY, { method: "Bank transfer", currency: "INR", amount: "30,000" }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { amountReceivedCents: number; notes: string; verificationStatus: string; actualPayments: Entry[] };
    expect(body).toMatchObject({ amountReceivedCents: 60_000, notes: "first part", verificationStatus: "PENDING" });
    expect(body.actualPayments).toEqual([
      { id: expect.any(String), method: "EFT", currency: "CAD", amount: "600.00" },
      { id: expect.any(String), method: "Bank transfer", currency: "INR", amount: "30000.00" },
    ]);

    const { instalment, entries, audit } = await stored(id);
    expect(instalment.amountReceivedCents).toBe(60_000);
    expect(entries.map((row) => row.id)).toEqual(body.actualPayments.map((entry) => entry.id));
    // Each part still writes its own audit rows.
    expect(audit.map((row) => [row.entityType, row.action])).toEqual([
      ["ActualPayment", "CREATE"],
      ["ActualPayment", "CREATE"],
      ["Payment", "UPDATE"],
    ]);

    // Editing an entry's amount and the payment's notes in one save.
    const edit = await patch({
      amountReceived: "600.00",
      dateReceived: "2026-03-02",
      notes: "edited",
      actualPayments: [{ ...ENTRY, id: body.actualPayments[0].id, amount: "650" }],
    });
    expect(edit.status).toBe(200);
    const edited = (await edit.json()) as { notes: string; actualPayments: Entry[] };
    expect(edited.notes).toBe("edited");
    expect(edited.actualPayments).toEqual([{ id: body.actualPayments[0].id, method: "EFT", currency: "CAD", amount: "650.00" }]);
  });

  it("returns the same response as before when actualPayments is left out", async () => {
    const { staff, id, patch } = await setup();
    await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02" });
    await saveActualPayments(staff, id, { entries: [ENTRY] });

    const res = await patch({ amountReceived: "600.00", dateReceived: "2026-03-02", notes: "note" });
    expect(res.status).toBe(200);
    const body = await res.json();
    // A save that changes nothing returns the saved instalment exactly as recordPayment does.
    const direct = JSON.parse(JSON.stringify(await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02", notes: "note" })));
    expect(body).toEqual(direct);
    // The stored entries are kept.
    expect((await stored(id)).entries).toHaveLength(1);
  });

  it("refuses a received amount without entries, saving nothing", async () => {
    const { id, patch } = await setup();
    const before = await stored(id);
    await expectError(await patch({ amountReceived: "600.00", dateReceived: "2026-03-02" }), ACTUAL_PAYMENT_REQUIRED_MESSAGE);
    await expectError(
      await patch({ amountReceived: "600.00", dateReceived: "2026-03-02", actualPayments: [] }),
      ACTUAL_PAYMENT_REQUIRED_MESSAGE,
    );
    expect(await stored(id)).toEqual(before);
  });

  it("refuses entries without a received amount above zero, saving nothing", async () => {
    const { id, patch } = await setup();
    const before = await stored(id);
    await expectError(await patch({ actualPayments: [ENTRY] }), RECEIVED_AMOUNT_REQUIRED_MESSAGE);
    await expectError(await patch({ amountReceived: "0", actualPayments: [ENTRY] }), RECEIVED_AMOUNT_REQUIRED_MESSAGE);
    expect(await stored(id)).toEqual(before);
  });

  it("needs an entry to mark an instalment paid", async () => {
    const { id, patch } = await setup();
    await expectError(await patch({ markPaid: true }), ACTUAL_PAYMENT_REQUIRED_MESSAGE);
    expect((await stored(id)).instalment.amountReceivedCents).toBe(0);

    const res = await patch({ markPaid: true, actualPayments: [ENTRY] });
    expect(res.status).toBe(200);
    // The amount due is recorded whatever the entries add up to: amounts are never compared.
    expect(await res.json()).toMatchObject({ amountReceivedCents: 100_000, status: "PAID" });
    expect((await stored(id)).entries).toHaveLength(1);
  });

  it("refuses a payment-only change while the payment has a received amount and no entries", async () => {
    const { staff, id, patch } = await setup();
    // Recorded without entries (as internal callers may): the form cannot save it until one is added.
    await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02" });
    await expectError(await patch({ notes: "just a note" }), ACTUAL_PAYMENT_REQUIRED_MESSAGE);
    expect((await stored(id)).instalment.notes).toBeNull();

    const res = await patch({ notes: "just a note", actualPayments: [ENTRY] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ notes: "just a note", amountReceivedCents: 60_000 });
  });

  it("refuses clearing the amount to zero while entries exist", async () => {
    const { staff, id, patch } = await setup();
    await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02" });
    await saveActualPayments(staff, id, { entries: [ENTRY] });
    const before = await stored(id);

    await expectError(await patch({ amountReceived: "0", dateReceived: null }), RECEIVED_AMOUNT_REQUIRED_MESSAGE);
    await expectError(await patch({ amountReceivedCents: 0, dateReceived: null }), RECEIVED_AMOUNT_REQUIRED_MESSAGE);
    expect(await stored(id)).toEqual(before);
  });

  it("accepts clearing the amount and the entries together", async () => {
    const { staff, id, patch } = await setup();
    await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02" });
    await saveActualPayments(staff, id, { entries: [ENTRY] });

    const res = await patch({ amountReceived: "0", dateReceived: null, actualPayments: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ amountReceivedCents: 0, dateReceived: null, verificationStatus: "NONE", actualPayments: [] });
    const { instalment, entries } = await stored(id);
    expect(instalment.amountReceivedCents).toBe(0);
    expect(entries).toHaveLength(0);
  });

  it("saves nothing when an entry is invalid: the payment stays as it was", async () => {
    const { staff, id, patch } = await setup();
    await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02", notes: "kept" });
    await saveActualPayments(staff, id, { entries: [ENTRY] });
    const before = await stored(id);

    await expectError(
      await patch({ amountReceived: "800.00", dateReceived: "2026-03-05", notes: "new", actualPayments: [{ ...ENTRY, method: "Nope" }] }),
      "Actual payment 1: choose an account from the list",
    );
    await expectError(
      await patch({ amountReceived: "800.00", dateReceived: "2026-03-05", actualPayments: [{ ...ENTRY, amount: "-1" }] }),
      "Actual payment 1: enter an amount greater than zero, with up to two decimal places",
    );
    expect(await stored(id)).toEqual(before);
  });

  it("saves no entries when the payment fields are invalid", async () => {
    const { id, patch } = await setup();
    const before = await stored(id);
    await expectError(await patch({ amountReceived: "600.00", actualPayments: [ENTRY] }), "Enter the date the payment was received");
    await expectError(
      await patch({ amountReceived: "600.00", dateReceived: "2026-03-02", method: "Nope", actualPayments: [ENTRY] }),
      "Choose an account from the list.",
    );
    expect(await stored(id)).toEqual(before);
  });
});

describe("PUT /api/instalments/:id/actual-payments against the stored amount", () => {
  it("refuses entries while the stored received amount is zero", async () => {
    const { id, put } = await setup();
    await expectError(await put({ entries: [ENTRY] }), RECEIVED_AMOUNT_REQUIRED_MESSAGE);
    expect((await stored(id)).entries).toHaveLength(0);
    // No entries on an unpaid instalment is fine.
    expect((await put({ entries: [] })).status).toBe(200);
  });

  it("refuses removing every entry while the stored received amount is above zero", async () => {
    const { staff, id, put } = await setup();
    await recordPayment(staff, id, { amountReceived: "600.00", dateReceived: "2026-03-02" });
    const ok = await put({ entries: [ENTRY] });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { entries: Entry[] }).entries).toHaveLength(1);

    await expectError(await put({ entries: [] }), ACTUAL_PAYMENT_REQUIRED_MESSAGE);
    expect((await stored(id)).entries).toHaveLength(1);
  });
});
