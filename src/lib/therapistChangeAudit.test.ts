import { describe, expect, it } from "vitest";
import { findUnloggedTherapistChanges } from "./therapistChangeAudit";

const at = (s: number) => new Date(Date.UTC(2026, 10, 1, 10, 0, s)).toISOString();

describe("findUnloggedTherapistChanges", () => {
  it("is empty when every change has a log row at the same moment", () => {
    expect(
      findUnloggedTherapistChanges([{ id: "a", therapist_changed_at: at(0) }], [{ appointment_id: "a", changed_at: at(1) }])
    ).toEqual([]);
  });

  it("flags a change with no log row at all", () => {
    expect(findUnloggedTherapistChanges([{ id: "a", therapist_changed_at: at(0) }], [])).toEqual(["a"]);
  });

  it("flags a change whose only log row is for a different, earlier change", () => {
    expect(
      findUnloggedTherapistChanges(
        [{ id: "a", therapist_changed_at: at(0) }],
        [{ appointment_id: "a", changed_at: new Date(Date.UTC(2026, 9, 1)).toISOString() }]
      )
    ).toEqual(["a"]);
  });

  it("does not match another appointment's log row", () => {
    expect(
      findUnloggedTherapistChanges([{ id: "a", therapist_changed_at: at(0) }], [{ appointment_id: "b", changed_at: at(0) }])
    ).toEqual(["a"]);
  });

  it("ignores an unparseable timestamp rather than flagging it", () => {
    expect(findUnloggedTherapistChanges([{ id: "a", therapist_changed_at: "nope" }], [])).toEqual([]);
  });
});
