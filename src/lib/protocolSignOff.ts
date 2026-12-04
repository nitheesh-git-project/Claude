// The written clinical sign-off for each guided-check protocol (QA L1 / L2).
//
// Every protocol step, script, red-flag question and set-up item is marked "to
// be verified by a senior physiotherapist". Until a reviewer has done that and
// it is written down, "verified" is a hope. This registry is where it is
// written down: the reviewer's name, the date and the protocol VERSION they
// reviewed. A protocol whose steps change (a version bump) is no longer
// signed off until it is reviewed again.
//
// Nothing is signed off today -- that is a senior physiotherapist's act, not
// a developer's, and the entries below are deliberately empty. The release
// gate that would hold the guided check back for an unsigned protocol is
// built and switched OFF (`GUIDED_CHECK_REQUIRES_SIGN_OFF`): turning it on
// before the first sign-off would remove the guided check from every patient,
// which is the owner's decision to make, not an accident of a deploy. To sign
// one off: add its entry, set the version it reviewed, and (when every
// protocol is done and the owner agrees) flip the switch. The tests walk the
// whole list, so a new protocol cannot be added without a line here.
//
// Dependency-free so it is testable and the start route can read it.

export type ProtocolSignOff = {
  /** The senior physiotherapist who reviewed it. */
  reviewer: string;
  /** The day they signed it off (YYYY-MM-DD, the clinic's date). */
  reviewedOn: string;
  /** The protocol version they reviewed (`SessionProtocol.version`). */
  protocolVersion: number;
};

/** Hold the guided check back for a protocol with no current sign-off. Off
 *  until the owner decides, so no patient loses it by a deploy. */
export const GUIDED_CHECK_REQUIRES_SIGN_OFF = false;

/** One line per protocol key. `null` is "not reviewed yet". */
export const PROTOCOL_SIGN_OFFS: Readonly<Record<string, ProtocolSignOff | null>> = {
  ortho_knee: null,
  ortho_general: null,
  neuro: null,
  neuro_parkinsons: null,
  pediatrics: null,
  geriatric: null,
  cardiopulmonary: null,
};

export type SignOffStatus = "signed_off" | "not_reviewed" | "needs_review";

/** Whether a protocol, at the version in force, has a written sign-off. */
export function signOffStatus(
  protocolKey: string,
  currentVersion: number,
  registry: Readonly<Record<string, ProtocolSignOff | null>> = PROTOCOL_SIGN_OFFS
): SignOffStatus {
  const entry = registry[protocolKey];
  if (!entry || !entry.reviewer.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.reviewedOn)) return "not_reviewed";
  return entry.protocolVersion === currentVersion ? "signed_off" : "needs_review";
}

/** Whether the guided check may start for this protocol under the gate. */
export function mayStartUnderSignOff(
  protocolKey: string,
  currentVersion: number,
  opts: { required?: boolean; registry?: Readonly<Record<string, ProtocolSignOff | null>> } = {}
): boolean {
  const required = opts.required ?? GUIDED_CHECK_REQUIRES_SIGN_OFF;
  if (!required) return true;
  return signOffStatus(protocolKey, currentVersion, opts.registry) === "signed_off";
}
