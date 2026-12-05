"use client";

import { useId, useOptimistic, useRef, useState, useTransition } from "react";
import PagedList from "@/components/dashboard/PagedList";
import Modal from "@/components/admin/Modal";
import { useConfirm } from "@/lib/useConfirm";
import { useRouter } from "@/lib/useRouter";
import { useSaveSetting } from "@/lib/useSaveSetting";
import { useToast } from "@/lib/toast";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import {
  DEV_REACHOUT_DELETE_REASONS,
  MAX_DEV_REACHOUT_DELETE_NOTE_LENGTH,
  EMAIL_RE,
  MAX_DEV_REACHOUT_EMAIL_LENGTH,
  MAX_DEV_REACHOUT_NOTE_LENGTH,
  groupDevReachoutNotes,
  type DevReachoutNote,
  type DevReachoutNoteRow,
  type DevReachoutStatus,
} from "@/lib/devReachout";

export type DevReachoutRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  message: string;
  status: DevReachoutStatus;
  /** Oldest first. `null` when the notes could not be read -- never shown as
   *  an empty thread, which would invite a duplicate. */
  notes: DevReachoutNote[] | null;
  contacted_at: string | null;
  created_at: string;
};

// The developer's own inbox: whatever was left through "Contact me" under the
// footer, and the two settings that publish that page. Settings is Master
// Admin only, so neither the rows nor these controls reach a scoped admin
// (the dashboard does not even read the table for one).
export default function DevReachoutsTab({
  reachouts,
  devContactEnabled,
  devContactEmail,
}: {
  reachouts: DevReachoutRow[];
  devContactEnabled: boolean;
  devContactEmail: string;
}) {
  return (
    <div className="space-y-6">
      <ContactSettingsCard enabled={devContactEnabled} email={devContactEmail} />

      <section
        aria-label="Developer messages"
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6"
      >
        <h2 className="font-display font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
          Messages
          {reachouts.filter((r) => r.status === "new").length > 0 && (
            <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full">
              {reachouts.filter((r) => r.status === "new").length} new
            </span>
          )}
        </h2>
        {reachouts.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No messages yet. When someone uses Contact me in the footer, what they write will
            show up here.
          </p>
        ) : (
          <PagedList
            noun="message"
            storageKey="admin-dev-reachouts"
            className="space-y-3"
            filterLabel="Filter developer messages"
            filters={[
              { key: "new", label: "New" },
              { key: "contacted", label: "Contacted" },
            ]}
            items={reachouts.map((row) => ({
              id: row.id,
              group: row.status,
              node: <ReachoutCard row={row} />,
            }))}
          />
        )}
      </section>
    </div>
  );
}

function ContactSettingsCard({ enabled, email }: { enabled: boolean; email: string }) {
  const saveSetting = useSaveSetting();
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const emailId = useId();
  const emailHelpId = `${emailId}-help`;

  const [optimisticEnabled, setOptimisticEnabled] = useOptimistic(enabled);
  const [isTogglePending, startToggleTransition] = useTransition();
  const [toggleError, setToggleError] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState(email);
  const [isEmailSaving, setIsEmailSaving] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);

  // The dialog is awaited BEFORE the transition starts, never inside it: the
  // dialog is itself a state update, and one awaited inside the transition it
  // is waiting on never paints. Cancelling returns here and nothing has
  // changed -- the switch is only flipped once the answer is yes.
  async function handleToggle() {
    const next = !optimisticEnabled;
    const ok = await confirm(
      next
        ? "Show the developer credit? The footer line and the /developer pages go live for every visitor."
        : "Hide the developer credit? The footer line disappears and /developer stops opening. Messages already received stay here."
    );
    if (!ok) return;
    setToggleError(null);
    startToggleTransition(async () => {
      setOptimisticEnabled(next);
      try {
        await saveSetting("dev_contact_enabled", next);
        router.refresh();
      } catch (e) {
        setToggleError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  async function handleSaveEmail() {
    const trimmed = emailInput.trim();
    if (trimmed !== "" && (trimmed.length > MAX_DEV_REACHOUT_EMAIL_LENGTH || !EMAIL_RE.test(trimmed))) {
      setEmailError("Please enter a valid email address, or leave it blank to hide it.");
      return;
    }
    setEmailError(null);
    setIsEmailSaving(true);
    try {
      await saveSetting("dev_contact_email", trimmed);
      setEmailInput(trimmed);
    } catch (e) {
      setEmailError(e instanceof Error ? e.message : "Could not save. Please try again.");
      return;
    } finally {
      setIsEmailSaving(false);
    }
    router.refresh();
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="max-w-md">
          <h3 className="font-bold text-sm text-slate-800">
            Show the developer credit and contact page
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            {"The line under the footer's copyright, and the Say hello and Let's talk pages it leads to. Switched off, the line disappears and those pages stop opening. Messages already received stay on this screen."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={optimisticEnabled}
          onClick={handleToggle}
          disabled={isTogglePending}
          className={`text-xs font-semibold px-4 py-2 rounded-lg transition disabled:opacity-60 ${
            optimisticEnabled
              ? "bg-teal-700 hover:bg-teal-800 text-white"
              : "bg-slate-200 hover:bg-slate-300 text-slate-800"
          }`}
        >
          {isTogglePending ? "Saving…" : optimisticEnabled ? "Shown" : "Hidden"}
          <span className="sr-only"> Show the developer credit and contact page</span>
        </button>
      </div>
      {toggleError && <p className="text-[11px] text-red-600 -mt-4">{toggleError}</p>}

      <div className="max-w-md">
        <label htmlFor={emailId} className="block text-xs font-semibold text-slate-700 mb-1">
          {"Email shown on the Let's talk page"}
        </label>
        <div className="flex gap-2">
          <input
            id={emailId}
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            maxLength={MAX_DEV_REACHOUT_EMAIL_LENGTH}
            autoComplete="off"
            placeholder="name@example.com"
            aria-describedby={emailHelpId}
            aria-invalid={emailError ? true : undefined}
            className="w-full p-2.5 rounded-lg border border-slate-300 text-xs"
          />
          <button
            type="button"
            onClick={handleSaveEmail}
            disabled={isEmailSaving || emailInput.trim() === email}
            className="shrink-0 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isEmailSaving ? "Saving…" : "Save"}
          </button>
        </div>
        <p id={emailHelpId} className="text-[11px] text-slate-500 mt-1">
          {'Leave it blank to hide the "Prefer email?" line. The form works either way.'}
        </p>
        {emailError && <p className="text-[11px] text-red-600 mt-1">{emailError}</p>}
      </div>
      {dialog}
    </div>
  );
}

function ReachoutCard({ row }: { row: DevReachoutRow }) {
  const router = useRouter();
  const { show } = useToast();

  const [optimisticStatus, setOptimisticStatus] = useOptimistic<DevReachoutStatus>(row.status);
  const [isStatusPending, startStatusTransition] = useTransition();
  const [statusError, setStatusError] = useState<string | null>(null);

  const contacted = optimisticStatus === "contacted";

  function handleToggleStatus() {
    const next: DevReachoutStatus = contacted ? "new" : "contacted";
    setStatusError(null);
    startStatusTransition(async () => {
      setOptimisticStatus(next);
      try {
        const res = await fetch("/api/admin/update-dev-reachout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: row.id, status: next }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Could not update. Please try again.");
        show(
          next === "contacted"
            ? `${row.name} is marked as contacted`
            : `${row.name} is back in new`
        );
        router.refresh();
      } catch (e) {
        setStatusError(
          e instanceof Error && e.message
            ? e.message
            : "Could not reach the server. Nothing was saved."
        );
      }
    });
  }

  return (
    <div className="p-4 rounded-xl border border-slate-200 text-xs space-y-3">
      <div className="flex items-start justify-between flex-wrap gap-2">
        <div>
          <p className="font-bold text-slate-900">{row.name}</p>
          <p className="text-slate-500 mt-0.5">{formatClinicDateTime(row.created_at)}</p>
        </div>
        <span
          className={`font-semibold px-3 py-1 rounded-full ${
            contacted ? "text-teal-700 bg-teal-50" : "text-amber-700 bg-amber-100"
          }`}
        >
          {contacted
            ? row.contacted_at
              ? `Contacted ${formatClinicDateTime(row.contacted_at)}`
              : "Contacted"
            : "New"}
        </span>
      </div>

      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5">
        <dt className="font-semibold text-slate-500">Email</dt>
        <dd className="text-slate-800 break-all">
          <a href={`mailto:${row.email}`} className="text-teal-700 hover:underline">
            {row.email}
          </a>
        </dd>
        {row.phone && (
          <>
            <dt className="font-semibold text-slate-500">Phone</dt>
            <dd className="text-slate-800">
              <a href={`tel:${row.phone}`} className="text-teal-700 hover:underline">
                {row.phone}
              </a>
            </dd>
          </>
        )}
        <dt className="font-semibold text-slate-500">Message</dt>
        <dd className="whitespace-pre-wrap break-words text-slate-800">{row.message}</dd>
      </dl>

      <NotesThread reachoutId={row.id} name={row.name} notes={row.notes} />

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={handleToggleStatus}
          disabled={isStatusPending}
          className={`font-semibold px-3 py-2 rounded-lg transition disabled:opacity-60 ${
            contacted
              ? "bg-slate-200 hover:bg-slate-300 text-slate-800"
              : "bg-teal-700 hover:bg-teal-800 text-white"
          }`}
        >
          {isStatusPending ? "Saving…" : contacted ? "Move back to new" : "Mark as contacted"}
        </button>
        {statusError && <span className="text-[11px] text-red-600">{statusError}</span>}
        <DeleteReachoutButton id={row.id} name={row.name} />
      </div>
    </div>
  );
}

/**
 * Delete, with a reason. The message and its notes go; the activity log
 * keeps who deleted it, why, and who had sent it.
 */
function DeleteReachoutButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reasonId = useId();
  const noteId = useId();

  function close() {
    if (busy) return;
    setOpen(false);
    setReason("");
    setNote("");
    setError(null);
  }

  async function handleDelete() {
    if (!reason) {
      setError("Choose why this message is being deleted.");
      return;
    }
    if (reason === "other" && !note.trim()) {
      setError("Say why it is being deleted.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/delete-dev-reachout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, reason, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not delete it. Please try again.");
        setBusy(false);
        return;
      }
      setBusy(false);
      setOpen(false);
      show(`The message from ${name} is deleted`);
      router.refresh();
    } catch {
      setError("Could not reach the server. Nothing was deleted.");
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ml-auto rounded-lg border border-red-200 px-3 py-2 font-semibold text-red-700 transition hover:bg-red-50"
      >
        Delete message
      </button>
      {open && (
        <Modal title={`Delete the message from ${name}?`} subtitle="This cannot be undone." onClose={close}>
          <div className="space-y-3 text-xs text-slate-700" data-testid="delete-reachout-confirm">
            <p>The message and its notes are removed. The activity log keeps who deleted it, why, and who sent it.</p>
            <div>
              <label htmlFor={reasonId} className="mb-1 block font-semibold text-slate-800">
                Why is it being deleted? <span className="text-red-600">*</span>
              </label>
              <select
                id={reasonId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-2"
              >
                <option value="">Choose a reason</option>
                {DEV_REACHOUT_DELETE_REASONS.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={noteId} className="mb-1 block font-semibold text-slate-800">
                Note {reason === "other" ? <span className="text-red-600">*</span> : <span className="font-normal text-slate-500">(optional)</span>}
              </label>
              <textarea data-draft={`admin-reachout-delete:${id}`}
                id={noteId}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={MAX_DEV_REACHOUT_DELETE_NOTE_LENGTH}
                rows={2}
                className="w-full rounded-lg border border-slate-300 p-2"
              />
            </div>
            {error && (
              <p role="alert" className="text-red-600">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="rounded-xl bg-slate-200 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-300 disabled:opacity-60"
              >
                Keep it
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={busy}
                className="rounded-xl bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {busy ? "Deleting…" : "Delete message"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

async function postNote(payload: Record<string, unknown>): Promise<DevReachoutNote | null> {
  const res = await fetch("/api/admin/dev-reachout-note", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Could not save the note. Please try again.");
  const row = data.note as DevReachoutNoteRow | undefined;
  return row ? (groupDevReachoutNotes([row])?.get(row.reachout_id)?.[0] ?? null) : null;
}

function errorText(e: unknown) {
  return e instanceof Error && e.message ? e.message : "Could not reach the server. Nothing was saved.";
}

// A dated thread of notes under one message, oldest first, with a box to add
// the next one. A saved note is drawn at once from the route's answer; the
// dashboard's refresh then brings the same rows, which replace these.
function NotesThread({
  reachoutId,
  name,
  notes,
}: {
  reachoutId: string;
  name: string;
  notes: DevReachoutNote[] | null;
}) {
  const router = useRouter();
  const { show } = useToast();
  const composerId = useId();

  const [shown, setShown] = useState(notes);
  const [prevNotes, setPrevNotes] = useState(notes);
  if (notes !== prevNotes) {
    setPrevNotes(notes);
    setShown(notes);
  }

  const [draft, setDraft] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const addingRef = useRef(false);

  async function handleAdd() {
    if (addingRef.current || draft.trim() === "") return;
    addingRef.current = true;
    setAddError(null);
    setIsAdding(true);
    try {
      const note = await postNote({ action: "add", reachoutId, body: draft });
      if (note) setShown((list) => [...(list ?? []), note]);
      setDraft("");
      show(`Note added for ${name}`);
    } catch (e) {
      setAddError(errorText(e));
      return;
    } finally {
      addingRef.current = false;
      setIsAdding(false);
    }
    router.refresh();
  }

  if (shown === null) {
    return (
      <p className="text-[11px] text-slate-500">
        Notes could not be loaded. Refresh the page to try again.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {shown.length > 0 && (
        <div>
          <p className="font-semibold text-slate-500 mb-1">Notes</p>
          <ol aria-label={`Notes on ${name}`} className="rounded-lg border border-slate-200 divide-y divide-slate-200">
            {shown.map((note) => (
              <NoteItem
                key={note.id}
                note={note}
                onSaved={(saved) =>
                  setShown((list) => (list ?? []).map((n) => (n.id === saved.id ? saved : n)))
                }
                onDeleted={() => setShown((list) => (list ?? []).filter((n) => n.id !== note.id))}
              />
            ))}
          </ol>
        </div>
      )}
      <div>
        <label htmlFor={composerId} className="block font-semibold text-slate-500 mb-1">
          Add a note
        </label>
        <textarea data-draft={`admin-reachout-note:${reachoutId}`}
          id={composerId}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          maxLength={MAX_DEV_REACHOUT_NOTE_LENGTH}
          placeholder="Only admins can see this."
          className="w-full p-2.5 rounded-lg border border-slate-300"
        />
        {addError && <p className="text-[11px] text-red-600 mt-1">{addError}</p>}
        <button
          type="button"
          onClick={handleAdd}
          disabled={isAdding || draft.trim() === ""}
          className="mt-2 font-semibold px-3 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 disabled:opacity-60 text-slate-800 transition"
        >
          {isAdding ? "Saving…" : "Save note"}
        </button>
      </div>
    </div>
  );
}

function NoteItem({
  note,
  onSaved,
  onDeleted,
}: {
  note: DevReachoutNote;
  onSaved: (note: DevReachoutNote) => void;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const { show } = useToast();
  const { confirm, dialog } = useConfirm();
  const editId = useId();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.body);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function run(kind: "save" | "delete") {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setBusy(kind);
    try {
      if (kind === "save") {
        const saved = await postNote({ action: "edit", noteId: note.id, body: draft });
        if (saved) onSaved(saved);
        setEditing(false);
        show("Note updated");
      } else {
        await postNote({ action: "delete", noteId: note.id });
        onDeleted();
        show("Note deleted");
      }
    } catch (e) {
      setError(errorText(e));
      return;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
    router.refresh();
  }

  // The decision is awaited before anything is sent, never inside a transition.
  async function handleDelete() {
    if (!(await confirm("Delete this note? This cannot be undone."))) return;
    await run("delete");
  }

  const meta = [
    formatClinicDateTime(note.createdAt),
    note.authorName,
    note.editedAt ? `edited ${formatClinicDateTime(note.editedAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="p-2.5 space-y-1.5">
      {editing ? (
        <>
          <label htmlFor={editId} className="sr-only">
            Edit note
          </label>
          <textarea data-draft={`admin-reachout-note-edit:${note.id}`}
            id={editId}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={MAX_DEV_REACHOUT_NOTE_LENGTH}
            autoFocus
            className="w-full p-2.5 rounded-lg border border-slate-300"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => run("save")}
              disabled={busy !== null || draft.trim() === "" || draft.trim() === note.body}
              className="font-semibold px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white transition"
            >
              {busy === "save" ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(note.body);
                setError(null);
                setEditing(false);
              }}
              disabled={busy !== null}
              className="font-semibold px-3 py-1.5 rounded-lg text-slate-700 hover:bg-slate-100 transition"
            >
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="whitespace-pre-wrap break-words text-slate-800">{note.body}</p>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-slate-500">{meta}</p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setDraft(note.body);
                  setEditing(true);
                }}
                disabled={busy !== null}
                className="font-semibold px-2 py-1 rounded-md text-teal-700 hover:bg-teal-50 transition"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={busy !== null}
                className="font-semibold px-2 py-1 rounded-md text-red-700 hover:bg-red-50 disabled:opacity-60 transition"
              >
                {busy === "delete" ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </>
      )}
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {dialog}
    </li>
  );
}
