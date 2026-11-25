import { describe, expect, it } from "vitest";
import { deriveInstalmentStatus } from "@/lib/instalment-status";

const due = "2026-01-15";

describe("missed payment logic", () => {
  it("marks a past-due instalment missed when nothing has been received", () => {
    expect(
      deriveInstalmentStatus({
        dueDate: due,
        amountDueCents: 10_000,
        amountReceivedCents: 0,
        today: "2026-02-01",
      }),
    ).toBe("MISSED");
  });

  it("marks a past-due instalment missed when the payment is only partial", () => {
    expect(
      deriveInstalmentStatus({
        dueDate: due,
        amountDueCents: 10_000,
        amountReceivedCents: 4_000,
        today: "2026-02-01",
      }),
    ).toBe("MISSED");
  });

  it("stays paid when the full amount arrived after the due date", () => {
    expect(
      deriveInstalmentStatus({
        dueDate: due,
        amountDueCents: 10_000,
        amountReceivedCents: 10_000,
        today: "2026-02-01",
      }),
    ).toBe("PAID");
    expect(
      deriveInstalmentStatus({
        dueDate: due,
        amountDueCents: 10_000,
        amountReceivedCents: 10_500,
        today: "2026-02-01",
      }),
    ).toBe("PAID");
  });

  it("is partial before the due date when some money has arrived", () => {
    expect(
      deriveInstalmentStatus({
        dueDate: "2026-03-01",
        amountDueCents: 10_000,
        amountReceivedCents: 2_500,
        today: "2026-02-01",
      }),
    ).toBe("PARTIAL");
  });

  it("is pending when nothing is received and the due date is today or later", () => {
    expect(
      deriveInstalmentStatus({
        dueDate: "2026-02-01",
        amountDueCents: 10_000,
        amountReceivedCents: 0,
        today: "2026-02-01",
      }),
    ).toBe("PENDING");
    expect(
      deriveInstalmentStatus({
        dueDate: "2026-03-01",
        amountDueCents: 10_000,
        amountReceivedCents: 0,
        today: "2026-02-01",
      }),
    ).toBe("PENDING");
  });
});
