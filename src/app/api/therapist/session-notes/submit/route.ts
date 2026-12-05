import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import {
  SESSION_NOTE_FIELD_KEYS,
  SESSION_NOTE_FIELD_MAX_CHARS,
  SESSION_NOTE_FREE_TEXT_MAX_CHARS,
  isNoteEditable,
  missingRequiredNoteFields,
  noteVersion,
  sameNoteContent,
  type SessionNoteData,
} from "@/lib/sessionNotes";
import { serverError } from "@/lib/apiError";
import { serverNowMs } from "@/lib/debugClock";
import { formatClinicDateTime } from "@/lib/formatDateTime";

/**
 * A therapist records what they did in one of their own sessions.
 *
 * Creates the note, or updates it while it is still inside its 24-hour
 * edit window (see isNoteEditable) -- one route rather than two, because
 * the client's question is always "save this note for this session" and
 * whether that is an insert or an update is a server-side detail.
 *
 * No condition_access_grant is required, unlike the Pain Map and the
 * intake: this is a record of work this therapist personally did, not an
 * edit to the patient's own submitted history. The gate is simply that the
 * appointment is theirs.
 *
 * Never visible to the patient -- session_notes has no patient select
 * policy at all (see schema.sql). This route must never echo a note back
 * to anyone but its author.
 */
export async function POST(request: NextRequest) {
  // Who is asking, before anything the caller sent is looked at. An
  // anonymous request is refused here rather than after body validation,
  // so an unauthenticated caller never drives this route's parsing and is
  // never told what shape the request should have been.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
    data?: unknown;
    freeText?: unknown;
    /** The note version the editor opened (updated_at ?? created_at). */
    baseUpdatedAt?: unknown;
  }>(request);
  if (parseError) return parseError;

  const { appointmentId } = body;
  if (!appointmentId || typeof appointmentId !== "string") {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Missing note data" }, { status: 400 });
  }

  const raw = body.data as Record<string, unknown>;
  const unknownKeys = Object.keys(raw).filter((k) => !SESSION_NOTE_FIELD_KEYS.has(k));
  if (unknownKeys.length > 0) {
    return NextResponse.json({ error: "Note contains unknown fields." }, { status: 400 });
  }
  const data: SessionNoteData = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "string") {
      return NextResponse.json({ error: "Every answer must be text." }, { status: 400 });
    }
    data[key] = value.trim();
  }

  if (Object.values(data).some((value) => value.length > SESSION_NOTE_FIELD_MAX_CHARS)) {
    return NextResponse.json(
      { error: `Please keep each answer under ${SESSION_NOTE_FIELD_MAX_CHARS.toLocaleString("en-IN")} characters.` },
      { status: 400 }
    );
  }

  const freeText = typeof body.freeText === "string" ? body.freeText.trim() : null;
  if (freeText && freeText.length > SESSION_NOTE_FREE_TEXT_MAX_CHARS) {
    return NextResponse.json(
      { error: `Please keep the free-text note under ${SESSION_NOTE_FREE_TEXT_MAX_CHARS.toLocaleString("en-IN")} characters.` },
      { status: 400 }
    );
  }

  const missing = missingRequiredNoteFields(data);
  if (missing.length > 0) {
    return NextResponse.json(
      { error: "Fill in what you treated, how the patient responded, and the plan for next time." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  // Three independent reads, sent together. They used to run one after the
  // other, and every one is a round trip to the database -- from a server in
  // another continent that was most of the wait on Save. Their answers are
  // still looked at in the same order below: standing first, then whose the
  // session is, then the existing note.
  const [active, { data: appointment }, existingRead] = await Promise.all([
    isProfileActiveAndApproved(user.id),
    // The appointment must be this therapist's own, and must actually have
    // happened -- a note on a future session would be a plan, not a record.
    admin
      .from("appointments")
      .select("id, patient_id, therapist_id, status, slot_time")
      .eq("id", appointmentId)
      .maybeSingle(),
    admin
      .from("session_notes")
      .select("id, created_at, updated_at, data, free_text")
      .eq("appointment_id", appointmentId)
      .maybeSingle(),
  ]);
  if (active === null) return profileCheckUnavailable();
  if (!active) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!appointment || appointment.therapist_id !== user.id) {
    return NextResponse.json({ error: "That session isn't yours." }, { status: 403 });
  }
  if (appointment.status === "cancelled") {
    return NextResponse.json({ error: "That session was cancelled." }, { status: 400 });
  }
  // A note records a session that happened: a completed one, or a
  // confirmed one whose time has come. A `requested` session was never
  // confirmed or delivered -- it used to accept a note once its slot had
  // passed, which put a clinical record on a session nobody held.
  const slotMs = appointment.slot_time ? new Date(appointment.slot_time).getTime() : 0;
  if (appointment.status !== "completed" && appointment.status !== "confirmed") {
    return NextResponse.json(
      { error: "Notes are written for sessions that were confirmed and took place." },
      { status: 400 }
    );
  }
  // Read on the debug bar's clock while the bar is on, like Done's own
  // gate (complete-session): Done opens this note, so a simulated "the
  // session has started" that let Done open it and then refused the save
  // was the same session judged by two clocks. With the bar off it is the
  // real clock. The refusal names the time rather than "once the session
  // has taken place", which read as broken to someone already in it.
  if (appointment.status !== "completed" && slotMs > serverNowMs(request)) {
    return NextResponse.json(
      {
        error: `You can write the note from ${formatClinicDateTime(slotMs)}, when the session starts.`,
      },
      { status: 400 }
    );
  }

  const { data: existing, error: existingError } = existingRead;
  if (existingError) return serverError("therapist/session-notes/submit", existingError);

  if (existing) {
    if (!isNoteEditable(existing, Date.now())) {
      return NextResponse.json(
        { error: "This note is locked - notes can be edited for 24 hours after they're written." },
        { status: 409 }
      );
    }
    // The version the editor was looking at. Two windows editing the same
    // note used to overwrite each other silently; a save based on an older
    // version is refused so the second editor reloads instead of erasing
    // the first's changes.
    const currentVersion = existing.updated_at ?? existing.created_at;
    // The same words as are already stored: a retry of a save whose answer
    // was lost on a weak connection, or a second tap. It already landed, so
    // it is answered as done - never as "changed in another window", and
    // never as a second revision of an unchanged note.
    if (sameNoteContent({ data, freeText }, { data: existing.data as SessionNoteData, freeText: existing.free_text })) {
      return NextResponse.json({ success: true, updated: true, unchanged: true, version: currentVersion });
    }
    if (
      typeof body.baseUpdatedAt === "string" &&
      Date.parse(body.baseUpdatedAt) !== Date.parse(currentVersion)
    ) {
      return NextResponse.json(
        { error: "This note was changed in another window. Close this one and reopen the note to see the latest version." },
        { status: 409 }
      );
    }

    // Keep what we are about to replace. A clinical record whose history
    // can be silently rewritten is not a record -- so if the revision
    // cannot be written, the note is not changed. Its result used to be
    // ignored, and the live note was overwritten with the history lost.
    const { error: revisionError } = await admin.from("session_note_revisions").insert({
      note_id: existing.id,
      data: existing.data,
      free_text: existing.free_text,
    });
    if (revisionError) {
      return serverError("therapist/session-notes/submit", revisionError, {
        message: "Could not save your changes. The note is unchanged -- please try again.",
      });
    }
    // Compare-and-set on the version read above, so a save racing another
    // save lands once rather than both writing over each other.
    const versionGuard = admin
      .from("session_notes")
      .update({ data, free_text: freeText, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    const { data: saved, error } = await (existing.updated_at
      ? versionGuard.eq("updated_at", existing.updated_at)
      : versionGuard.is("updated_at", null)
    )
      .select("id, created_at, updated_at")
      .maybeSingle();
    if (error) {
      return serverError("therapist/session-notes/submit", error);
    }
    if (!saved) {
      return NextResponse.json(
        { error: "This note was changed in another window. Close this one and reopen the note to see the latest version." },
        { status: 409 }
      );
    }
    await recordUserActivity(admin, {
      action: "session_note.written",
      actor: { id: user.id, role: "therapist" },
      appointmentId,
      therapistId: user.id,
      note: "edited",
      details: { updated: true },
    });
    return NextResponse.json({ success: true, updated: true, version: noteVersion(saved as { created_at: string; updated_at: string | null }) });
  }

  const { data: inserted, error } = await admin
    .from("session_notes")
    .insert({
      appointment_id: appointmentId,
      patient_id: appointment.patient_id,
      therapist_id: user.id,
      data,
      free_text: freeText,
    })
    .select("created_at, updated_at")
    .maybeSingle();
  if (error) {
    // Two taps, or a retry racing the first save: the note exists now (one
    // per session, the unique constraint). The same words are the same save.
    if ((error as { code?: string }).code === "23505") {
      const { data: raced } = await admin
        .from("session_notes")
        .select("created_at, updated_at, data, free_text")
        .eq("appointment_id", appointmentId)
        .maybeSingle();
      if (raced && sameNoteContent({ data, freeText }, { data: raced.data as SessionNoteData, freeText: raced.free_text })) {
        return NextResponse.json({ success: true, updated: false, unchanged: true, version: noteVersion(raced) });
      }
      return NextResponse.json(
        { error: "This note was just saved from another window. Close this one and reopen the note to see the latest version." },
        { status: 409 }
      );
    }
    return serverError("therapist/session-notes/submit", error);
  }

  await recordUserActivity(admin, {
    action: "session_note.written",
    actor: { id: user.id, role: "therapist" },
    appointmentId,
    therapistId: user.id,
    details: { updated: false },
  });
  return NextResponse.json({ success: true, updated: false, version: inserted ? noteVersion(inserted) : null });
}
