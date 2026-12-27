// What a patient's Home asks for, and in what order (Dec 2026).
//
// Every thing Home can ask for already has its own block: the session with its
// Join button, a payment to finish, a pay-later payment the clinic could not
// find, the get-ready list, the health profile. A separate "Your next step"
// card used to sit above them pointing at one of them, so the most urgent
// thing was on the screen twice and the block it pointed at was further down.
//
// Now the blocks themselves are put in order and the first one that asks for
// something carries the words "Your next step". Nothing is announced twice.
//
// What is not here, because it is drawn elsewhere on the same screen: a
// recommendation or proposed times (the "Suggested for you" bar is on every
// patient screen), and booking (the cards under these blocks are the shortest
// way to it).
//
// Dependency-free, unit-tested.

export type HomeBlockKind =
  | "join"
  | "pay"
  | "session"
  | "pay_later"
  | "get_ready"
  | "finish_profile";

export type HomeBlock = {
  kind: HomeBlockKind;
  /** The patient's one next step: at most one block on the screen. */
  isNextStep: boolean;
};

export type HomeBlocksInput = {
  /** The session Home features, if there is one. `joinOpen`: its join window
   *  is open now, so the call is what the patient came for. */
  session: { joinOpen: boolean } | null;
  /** How many booked times are waiting to be paid for. */
  awaitingPayment: number;
  /** The pay-later card is showing. `asks`: the clinic could not find a
   *  payment the patient told it about. Owing nothing late is not a chore. */
  payLater: { asks: boolean } | null;
  /** The get-ready list is showing. `asks`: not ticked off yet. */
  getReady: { asks: boolean } | null;
  /** Questions left in a health profile that is the patient's to fill. */
  profileQuestionsLeft: number | null;
};

/** The minute the Join button opens: `beforeMinutes` ahead of the start. */
export function joinWindowIsOpen(slotTime: string | null | undefined, nowMs: number, beforeMinutes: number): boolean {
  if (!slotTime) return false;
  const start = Date.parse(slotTime);
  return Number.isFinite(start) && nowMs >= start - Math.max(0, beforeMinutes) * 60_000;
}

/** Home's blocks, most urgent first. */
export function patientHomeBlocks(input: HomeBlocksInput): HomeBlock[] {
  const blocks: { kind: HomeBlockKind; asks: boolean }[] = [];
  // A call that can be joined beats everything: it cannot wait.
  if (input.session?.joinOpen) blocks.push({ kind: "join", asks: true });
  // A booked time the patient will lose without paying.
  if (input.awaitingPayment > 0) blocks.push({ kind: "pay", asks: true });
  // A session still ahead is good news, not a chore: there is nothing to do
  // about it until the button opens, so it never claims to be the next step.
  if (input.session && !input.session.joinOpen) blocks.push({ kind: "session", asks: false });
  if (input.payLater) blocks.push({ kind: "pay_later", asks: input.payLater.asks });
  if (input.getReady) blocks.push({ kind: "get_ready", asks: input.getReady.asks });
  if (input.profileQuestionsLeft !== null && input.profileQuestionsLeft > 0) {
    blocks.push({ kind: "finish_profile", asks: true });
  }
  const first = blocks.findIndex((b) => b.asks);
  return blocks.map((b, i) => ({ kind: b.kind, isNextStep: i === first }));
}

type SessionRow = { id: string; status: string; slot_time: string | null };

/**
 * The session Home features: the one whose call is due or under way, else the
 * soonest one ahead. One still waiting for payment is left to its own block,
 * which says when it is and how to keep it.
 */
export function pickHomeSession<T extends SessionRow>(
  rows: readonly T[],
  joinSession: SessionRow | null,
  awaitingPaymentIds: ReadonlySet<string>,
  nowMs: number
): T | null {
  const candidates = rows.filter((r) => {
    if (!r.slot_time || awaitingPaymentIds.has(r.id)) return false;
    if (r.id === joinSession?.id) return true;
    return (r.status === "confirmed" || r.status === "requested") && Date.parse(r.slot_time) > nowMs;
  });
  return candidates.sort((a, b) => Date.parse(a.slot_time!) - Date.parse(b.slot_time!))[0] ?? null;
}
