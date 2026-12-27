import { describe, it, expect } from "vitest";
import {
  awaitsPatientPayment,
  awaitsPayLaterApproval,
  confirmationIsOverdue,
  confirmsOnAssign,
  needsConfirming,
  neverClosed,
  NEVER_CLOSED_AFTER_MS,
  needsTherapist,
  programmePickWarning,
  programmeTherapistFor,
  type AssignQueueRow,
} from "./sessionAssignQueue";

const draft: AssignQueueRow = {
  therapist_id: null,
  status: "requested",
  payment_status: "unpaid",
  payment_terms: "prepaid",
  package_purchase_id: null,
};

describe("the assign queue", () => {
  it("keeps an unpaid online checkout out of it", () => {
    expect(awaitsPatientPayment(draft, false)).toBe(true);
    expect(needsTherapist(draft, false)).toBe(false);
  });

  it("holds a paid session the auto-assigner could not place", () => {
    const paid = { ...draft, payment_status: "paid" };
    expect(needsTherapist(paid, false)).toBe(true);
    expect(awaitsPatientPayment(paid, false)).toBe(false);
  });

  it("holds a session on terms, which is booked though unpaid", () => {
    const terms = { ...draft, payment_terms: "pay_later" };
    expect(needsTherapist(terms, false)).toBe(true);
  });

  it("holds a session drawn from a purchase", () => {
    expect(needsTherapist({ ...draft, package_purchase_id: "p1" }, false)).toBe(true);
  });

  it("holds an unpaid home visit, which may be cash at the door", () => {
    expect(needsTherapist(draft, true)).toBe(true);
    expect(awaitsPatientPayment(draft, true)).toBe(false);
  });

  it("counts neither an assigned nor a cancelled session", () => {
    expect(needsTherapist({ ...draft, therapist_id: "t1" }, false)).toBe(false);
    expect(awaitsPatientPayment({ ...draft, therapist_id: "t1" }, false)).toBe(false);
    expect(needsTherapist({ ...draft, status: "cancelled" }, false)).toBe(false);
    expect(awaitsPatientPayment({ ...draft, status: "cancelled" }, false)).toBe(false);
  });

  it("treats a missing payment_terms as prepaid", () => {
    expect(awaitsPatientPayment({ ...draft, payment_terms: null }, false)).toBe(true);
  });
});

describe("programmeTherapistFor", () => {
  const locks = {
    packagePurchases: new Map<string, string | null>([
      ["pp-locked", "t-1"],
      ["pp-open", null],
    ]),
    homeVisitPurchases: new Map<string, string | null>([["hv-locked", "t-2"]]),
  };

  it("pre-picks the programme's therapist for an unassigned programme session", () => {
    expect(
      programmeTherapistFor({ therapist_id: null, status: "requested", package_purchase_id: "pp-locked" }, locks)
    ).toBe("t-1");
    expect(
      programmeTherapistFor({ therapist_id: null, status: "requested", home_visit_purchase_id: "hv-locked" }, locks)
    ).toBe("t-2");
  });

  it("has no pre-pick for a programme nobody has been locked to yet", () => {
    expect(
      programmeTherapistFor({ therapist_id: null, status: "requested", package_purchase_id: "pp-open" }, locks)
    ).toBeNull();
  });

  it("has none for a single consultation, an assigned session or a closed one", () => {
    expect(programmeTherapistFor({ therapist_id: null, status: "requested" }, locks)).toBeNull();
    expect(
      programmeTherapistFor({ therapist_id: "t-9", status: "requested", package_purchase_id: "pp-locked" }, locks)
    ).toBeNull();
    expect(
      programmeTherapistFor({ therapist_id: null, status: "cancelled", package_purchase_id: "pp-locked" }, locks)
    ).toBeNull();
  });

  it("follows the purchase, so a reassigned programme moves the pre-pick", () => {
    const moved = { ...locks, packagePurchases: new Map([["pp-locked", "t-3"]]) };
    expect(
      programmeTherapistFor({ therapist_id: null, status: "requested", package_purchase_id: "pp-locked" }, moved)
    ).toBe("t-3");
  });
});

describe("programmePickWarning", () => {
  it("is null while the pre-picked therapist is free", () => {
    expect(programmePickWarning({ therapistId: "t", therapistName: "Dr Ananya", blocks: [] })).toBeNull();
  });
  it("names them when they no longer are", () => {
    expect(
      programmePickWarning({ therapistId: "t", therapistName: "Dr Ananya", blocks: ["On leave."] })
    ).toBe("Dr Ananya is no longer free at this time - pick someone else or move it.");
  });
});

describe("assigned but not confirmed", () => {
  const assigned: AssignQueueRow = { ...draft, therapist_id: "t1" };

  it("confirms on assign only when paid or on pay-later terms", () => {
    expect(confirmsOnAssign({ payment_status: "paid", payment_terms: "prepaid" })).toBe(true);
    expect(confirmsOnAssign({ payment_status: "unpaid", payment_terms: "pay_later" })).toBe(true);
    expect(confirmsOnAssign({ payment_status: "unpaid", payment_terms: "prepaid" })).toBe(false);
    expect(confirmsOnAssign({ payment_status: "unpaid", payment_terms: null })).toBe(false);
  });

  it("queues an assigned, committed session still left requested", () => {
    expect(needsConfirming({ ...assigned, payment_terms: "pay_later" })).toBe(true);
    expect(needsConfirming({ ...assigned, payment_status: "paid" })).toBe(true);
  });

  it("leaves out unassigned, unpaid-prepaid, confirmed and cancelled rows", () => {
    expect(needsConfirming({ ...draft, payment_status: "paid" })).toBe(false);
    expect(needsConfirming(assigned)).toBe(false);
    expect(needsConfirming({ ...assigned, payment_status: "paid", status: "confirmed" })).toBe(false);
    expect(needsConfirming({ ...assigned, payment_status: "paid", status: "cancelled" })).toBe(false);
  });

  it("calls a request overdue only past the promised hours", () => {
    const now = Date.parse("2026-11-26T12:00:00Z");
    expect(confirmationIsOverdue("2026-11-26T07:59:00Z", 4, now)).toBe(true);
    expect(confirmationIsOverdue("2026-11-26T08:30:00Z", 4, now)).toBe(false);
    expect(confirmationIsOverdue(null, 4, now)).toBe(false);
    expect(confirmationIsOverdue("not a date", 4, now)).toBe(false);
  });
});

describe("pay-later bookings wait for approval", () => {
  const pending: AssignQueueRow = { ...draft, payment_terms: "pay_later", pay_later_approval: "pending" };

  it("does not confirm on assign until approved", () => {
    expect(confirmsOnAssign(pending)).toBe(false);
    expect(confirmsOnAssign({ ...pending, pay_later_approval: "declined" })).toBe(false);
    expect(confirmsOnAssign({ ...pending, pay_later_approval: "approved" })).toBe(true);
    // Rows from before approval existed confirm as they always did.
    expect(confirmsOnAssign({ ...pending, pay_later_approval: null })).toBe(true);
    expect(confirmsOnAssign({ ...pending, pay_later_approval: undefined })).toBe(true);
  });

  it("sits in the approval queue, not the staffing ones", () => {
    expect(awaitsPayLaterApproval(pending)).toBe(true);
    expect(needsTherapist(pending, false)).toBe(false);
    expect(needsConfirming({ ...pending, therapist_id: "t1" })).toBe(false);
  });

  it("leaves the approval queue once decided or cancelled", () => {
    expect(awaitsPayLaterApproval({ ...pending, pay_later_approval: "approved" })).toBe(false);
    expect(awaitsPayLaterApproval({ ...pending, status: "cancelled" })).toBe(false);
    expect(needsTherapist({ ...pending, pay_later_approval: "approved" }, false)).toBe(true);
  });
});

describe("neverClosed", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const at = (ms: number) => new Date(now - ms).toISOString();
  const open: AssignQueueRow = { ...draft, status: "confirmed", therapist_id: "t1" };

  it("waits the rest of the therapist's day before it is a job", () => {
    expect(neverClosed({ ...open, slot_time: at(NEVER_CLOSED_AFTER_MS - 60_000) }, now)).toBe(false);
    expect(neverClosed({ ...open, slot_time: at(NEVER_CLOSED_AFTER_MS + 60_000) }, now)).toBe(true);
  });

  it("is only a confirmed session with a therapist", () => {
    const slot_time = at(3 * NEVER_CLOSED_AFTER_MS);
    expect(neverClosed({ ...open, slot_time, status: "completed" }, now)).toBe(false);
    expect(neverClosed({ ...open, slot_time, therapist_id: null }, now)).toBe(false);
    expect(neverClosed({ ...open, slot_time: null }, now)).toBe(false);
  });
});
