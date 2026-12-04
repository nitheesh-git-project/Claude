import { describe, expect, it } from "vitest";
import { composeBookingNotes } from "./bookingFor";
import {
  SELF_SUBJECT,
  isMinorSubject,
  sameSubject,
  subjectColumns,
  subjectFromNotes,
  subjectFromRow,
  subjectHeading,
  subjectMismatchNote,
  subjectOptions,
  type ProfileSubject,
} from "./profileSubject";

const line = (name: string, age: number, relationship: string) =>
  composeBookingNotes(
    { name, age, relationship, someoneWithThem: "yes", guardianConfirmed: age < 18 },
    "knee pain"
  );

const asha: ProfileSubject = { kind: "family", name: "Asha Rao", relationship: "my mother", age: 62 };

describe("reading the booking line", () => {
  it("is null for a session booked for the account holder", () => {
    expect(subjectFromNotes("knee pain")).toBeNull();
    expect(subjectFromNotes(null)).toBeNull();
  });
  it("reads name, relationship and age", () => {
    expect(subjectFromNotes(line("Asha Rao", 62, "my mother"))).toEqual(asha);
  });
});

describe("options a therapist is offered", () => {
  it("one entry per person, newest session first, none for the account holder", () => {
    const options = subjectOptions([
      { id: "a1", notes: line("Asha Rao", 62, "my mother"), slot_time: "2026-06-01T10:00:00Z" },
      { id: "a2", notes: "own session", slot_time: "2026-06-05T10:00:00Z" },
      { id: "a3", notes: line("asha rao", 62, "My Mother"), slot_time: "2026-06-08T10:00:00Z" },
      { id: "a4", notes: line("Ravi Rao", 9, "my son"), slot_time: "2026-06-03T10:00:00Z" },
    ]);
    expect(options.map((o) => [o.appointmentId, o.subject.name])).toEqual([
      ["a3", "asha rao"],
      ["a4", "Ravi Rao"],
    ]);
  });
  it("is empty when every session is the account holder's own", () => {
    expect(subjectOptions([{ id: "a", notes: "x", slot_time: "2026-06-01T10:00:00Z" }])).toEqual([]);
  });
});

describe("stored subject", () => {
  it("round-trips a family member through the columns", () => {
    const cols = subjectColumns(asha);
    expect(cols).toEqual({ subject_kind: "family", subject_name: "Asha Rao", subject_relationship: "my mother", subject_age: 62 });
    expect(subjectFromRow(cols)).toEqual(asha);
  });
  it("anything incomplete reads as the account holder", () => {
    expect(subjectFromRow(null)).toEqual(SELF_SUBJECT);
    expect(subjectFromRow({ subject_kind: "family", subject_name: "  ", subject_relationship: "x", subject_age: 4 })).toEqual(SELF_SUBJECT);
    expect(subjectFromRow({ subject_kind: "family", subject_name: "A", subject_relationship: "x", subject_age: "4" })).toEqual(SELF_SUBJECT);
  });
  it("self writes no name, relationship or age", () => {
    expect(subjectColumns(SELF_SUBJECT)).toEqual({ subject_kind: "self", subject_name: null, subject_relationship: null, subject_age: null });
  });
});

describe("heading and age", () => {
  it("names the person and the booker, and nothing for the account holder", () => {
    expect(subjectHeading(asha, "Priya Sharma")).toBe("Health Profile for Asha Rao (my mother, 62) - booked by Priya Sharma");
    expect(subjectHeading(asha, null)).toBe("Health Profile for Asha Rao (my mother, 62)");
    expect(subjectHeading(SELF_SUBJECT, "Priya")).toBeNull();
  });
  it("a child is a minor at 17 and not at 18", () => {
    expect(isMinorSubject({ ...asha, age: 17 })).toBe(true);
    expect(isMinorSubject({ ...asha, age: 18 })).toBe(false);
    expect(isMinorSubject(SELF_SUBJECT)).toBe(false);
  });
});

describe("a session for somebody else", () => {
  it("is fine when it is the record's person", () => {
    expect(subjectMismatchNote(asha, line("Asha Rao", 62, "my mother"))).toBeNull();
    expect(subjectMismatchNote(SELF_SUBJECT, "knee pain")).toBeNull();
  });
  it("warns when the session is the account holder's and the record is a relative's, and the reverse", () => {
    expect(subjectMismatchNote(asha, "knee pain")).toMatch(/booked for the account holder.*is for Asha Rao/);
    expect(subjectMismatchNote(SELF_SUBJECT, line("Ravi Rao", 9, "my son"))).toMatch(/booked for Ravi Rao.*is for the account holder/);
  });
  it("two different relatives are different people", () => {
    expect(sameSubject(asha, { ...asha, name: "Ravi Rao" })).toBe(false);
    expect(sameSubject(asha, { ...asha, age: 63 })).toBe(true);
  });
});
