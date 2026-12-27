"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import { useConfirm } from "@/lib/useConfirm";
import { useUnloadWarning } from "@/lib/useUnloadWarning";
import RichTextEditor from "@/components/RichTextEditor";
import DateField from "@/components/system/DateField";
import AnnouncementDialog from "@/components/dashboard/extras/AnnouncementDialog";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import { parseRichText, sanitizeRichDoc, serializeRichText, toEditorJson } from "@/lib/richText";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_CTA_LABEL_MAX,
  ANNOUNCEMENT_DESTINATIONS,
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  ANNOUNCEMENT_IMAGE_TOO_LARGE,
  ANNOUNCEMENT_IMAGE_TYPES,
  ANNOUNCEMENT_IMAGE_WRONG_TYPE,
  ANNOUNCEMENT_MAX_RECIPIENTS,
  ANNOUNCEMENT_TITLE_MAX,
  AUDIENCE_LABEL,
  BANNER_ASPECT,
  DURATION_PRESETS,
  POPUP_ASPECT,
  announcementStatus,
  clinicInputToIso,
  describeMinutes,
  durationToMinutes,
  isAnnouncementImageType,
  isoToClinicInput,
  isAnnouncementAudience,
  readCtaTargets,
  recipientModeOf,
  resolveCta,
  safeImageUrl,
  scopeLabelFor,
  showsBanner,
  type AnnouncementAudience,
  type AnnouncementImageSlot,
  type AnnouncementRow,
  type AnnouncementStatus,
  type CtaTarget,
  type DashboardAnnouncement,
  type DurationUnit,
} from "@/lib/announcements";

/**
 * Settings -> Notifications: the list, and the form. (The rows are
 * `announcements`; people see them under the bell on their dashboard.)
 *
 * One screen, two states. The list answers "what is on people's dashboards
 * right now, what is coming, and how far it has reached"; the form builds
 * one notification with a live preview beside it, so the admin sees the
 * bell row, the optional Home banner and the real pop-up before anybody
 * else does.
 *
 * The form asks four questions the old one did not: **who** (whole groups,
 * or named people -- only offered with the `people` scope), **how it
 * arrives** (a pop-up once and then the bell, or the bell only -- the
 * stored `auto_open`), **whether it is also the Home banner** (opt-in), and
 * whether people may dismiss it.
 *
 * Every rule about what may be saved lives in src/lib/announcements.ts and
 * is enforced by the route. This form only helps: it offers the three
 * durations people actually use, shows when the announcement will end in
 * the clinic's time, and crops a picture to the banner's shape before it is
 * uploaded -- which is what "it always fits the dashboard" is made of.
 */

type StayMode = "24h" | "3d" | "7d" | "custom" | "until";
type Person = { id: string; name: string; role: string; code: string | null };
type Reach = { seen: number; read: number; dismissed: number };
type TargetDraft = { mode: "screen" | "web"; key: string; url: string };

type Draft = {
  id: string | null;
  draftKey: string;
  alreadyPublished: boolean;
  title: string;
  audiences: AnnouncementAudience[];
  bannerUrl: string | null;
  popupUrl: string | null;
  bodyStored: string | null;
  ctaLabel: string;
  targets: Record<AnnouncementAudience, TargetDraft>;
  startMode: "now" | "at";
  startsAt: string;
  stayMode: StayMode;
  customAmount: string;
  customUnit: DurationUnit;
  endsAt: string;
  dismissible: boolean;
  autoOpen: boolean;
  showBanner: boolean;
  recipientMode: "roles" | "people";
  recipients: Person[];
};

const STATUS_STYLE: Record<AnnouncementStatus, { label: string; className: string }> = {
  live: { label: "Live", className: "bg-emerald-100 text-emerald-800" },
  scheduled: { label: "Scheduled", className: "bg-indigo-100 text-indigo-800" },
  draft: { label: "Draft", className: "bg-amber-100 text-amber-800" },
  ended: { label: "Ended", className: "bg-slate-100 text-slate-700" },
};

function newKey(): string {
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function emptyTargets(): Record<AnnouncementAudience, TargetDraft> {
  return {
    patient: { mode: "screen", key: "book", url: "" },
    therapist: { mode: "screen", key: "availability", url: "" },
    hospital: { mode: "screen", key: "refer", url: "" },
  };
}

function emptyDraft(): Draft {
  return {
    id: null,
    draftKey: newKey(),
    alreadyPublished: false,
    title: "",
    audiences: ["patient"],
    bannerUrl: null,
    popupUrl: null,
    bodyStored: null,
    ctaLabel: "",
    targets: emptyTargets(),
    startMode: "now",
    startsAt: "",
    stayMode: "7d",
    customAmount: "4",
    customUnit: "days",
    endsAt: "",
    dismissible: true,
    autoOpen: false,
    showBanner: false,
    recipientMode: "roles",
    recipients: [],
  };
}

/** The dashboards a people-notice reaches: its people's roles. */
function rolesOf(people: Person[]): AnnouncementAudience[] {
  return ANNOUNCEMENT_AUDIENCES.filter((a) => people.some((p) => p.role === a));
}

/** A stored row as the form's state. `asCopy` starts a new announcement
 *  from an old one ("Use again"): same words and pictures, fresh dates. */
function draftFromRow(row: AnnouncementRow, nowMs: number, asCopy: boolean, recipients: Person[] = []): Draft {
  const targets = emptyTargets();
  const stored = readCtaTargets(row.cta_targets);
  for (const audience of ANNOUNCEMENT_AUDIENCES) {
    const t = stored[audience];
    if (t?.kind === "screen") targets[audience] = { mode: "screen", key: t.key, url: "" };
    else if (t?.kind === "web") targets[audience] = { ...targets[audience], mode: "web", url: t.url };
  }
  const status = announcementStatus(row, nowMs);
  const preset = DURATION_PRESETS.find((p) => p.minutes === row.duration_minutes);
  const keepWindow = !asCopy && status !== "ended";
  const draftKeyFromUrl = (row.banner_image_url ?? row.popup_image_url ?? "").match(
    /\/announcements\/([A-Za-z0-9_-]{8,64})\//
  )?.[1];
  return {
    id: asCopy ? null : row.id,
    // A copy gets its own folder, so replacing a picture on the copy can
    // never change the original's.
    draftKey: asCopy ? newKey() : draftKeyFromUrl ?? newKey(),
    alreadyPublished: !asCopy && !!row.published_at,
    title: row.title,
    audiences: ANNOUNCEMENT_AUDIENCES.filter((a) => row.audiences.includes(a)),
    bannerUrl: safeImageUrl(row.banner_image_url),
    popupUrl: safeImageUrl(row.popup_image_url),
    bodyStored: row.body,
    ctaLabel: row.cta_label ?? "",
    targets,
    startMode: keepWindow && row.starts_at && status === "scheduled" ? "at" : "now",
    startsAt: keepWindow && status === "scheduled" ? isoToClinicInput(row.starts_at) : "",
    stayMode: keepWindow
      ? row.duration_minutes
        ? preset
          ? preset.key
          : "custom"
        : row.ends_at
          ? "until"
          : "7d"
      : "7d",
    customAmount:
      keepWindow && row.duration_minutes && !preset
        ? String(
            row.duration_minutes % (24 * 60) === 0 ? row.duration_minutes / (24 * 60) : Math.round(row.duration_minutes / 60)
          )
        : "4",
    customUnit: keepWindow && row.duration_minutes && !preset && row.duration_minutes % (24 * 60) !== 0 ? "hours" : "days",
    endsAt: keepWindow && !row.duration_minutes ? isoToClinicInput(row.ends_at) : "",
    dismissible: row.dismissible,
    autoOpen: row.auto_open,
    showBanner: showsBanner(row),
    recipientMode: recipientModeOf(row),
    recipients: recipients.filter((p) => isAnnouncementAudience(p.role)),
  };
}

/** Centre-crops a picture to a shape and caps its width, in the browser. A
 *  picture already that shape, and small enough, is sent as it is. */
async function cropToShape(file: File, shape: { width: number; height: number }, maxWidth: number): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const want = shape.width / shape.height;
  const has = bitmap.width / bitmap.height;
  if (Math.abs(has - want) / want < 0.01 && bitmap.width <= maxWidth) {
    bitmap.close();
    return file;
  }
  const cropW = has > want ? Math.round(bitmap.height * want) : bitmap.width;
  const cropH = has > want ? bitmap.height : Math.round(bitmap.width / want);
  const outW = Math.min(maxWidth, cropW);
  const outH = Math.round(outW / want);
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, (bitmap.width - cropW) / 2, (bitmap.height - cropH) / 2, cropW, cropH, 0, 0, outW, outH);
  bitmap.close();
  const type = file.type === "image/png" ? "image/png" : file.type === "image/webp" ? "image/webp" : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  return blob ? new File([blob], file.name, { type }) : file;
}

const inputClass =
  "h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20";
const cardClass = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
const stepTitle = "font-display text-base font-bold text-slate-900";
const fieldLabel = "block text-[13px] font-semibold text-slate-700";
const hint = "text-xs text-slate-600";
const ghostButton =
  "inline-flex min-h-10 pointer-coarse:min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";

export default function AdminAnnouncementsManager({
  rows,
  serverNow,
  recipientsById = {},
  reachById = {},
  canPickPeople = false,
}: {
  rows: AnnouncementRow[];
  /** The server's clock when the list was read, so "live" here is the same
   *  "live" the dashboards were given. */
  serverNow: number;
  /** Who each notice sent to named people names. */
  recipientsById?: Record<string, Person[]>;
  /** How far each one has reached; null when it could not be counted. */
  reachById?: Record<string, Reach> | null;
  /** `people` scope: may send to named people. The save route checks too. */
  canPickPeople?: boolean;
}) {
  const router = useRouter();
  const { show } = useToast();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<AnnouncementImageSlot | null>(null);
  const [previewRole, setPreviewRole] = useState<AnnouncementAudience>("patient");
  const [previewOpen, setPreviewOpen] = useState(false);
  // The editor's document, once it has been touched; null means "as stored".
  const [bodyJson, setBodyJson] = useState<unknown>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useUnloadWarning(!!draft && dirty);

  const grouped = useMemo(() => {
    const by: Record<AnnouncementStatus, AnnouncementRow[]> = { live: [], scheduled: [], draft: [], ended: [] };
    for (const row of rows) by[announcementStatus(row, serverNow)].push(row);
    return by;
  }, [rows, serverNow]);

  function patch(next: Partial<Draft>) {
    setDraft((d) => (d ? { ...d, ...next } : d));
    setDirty(true);
    setError(null);
  }

  function openForm(next: Draft) {
    setBodyJson(null);
    setDraft(next);
    setFormKey((k) => k + 1);
    setDirty(false);
    setError(null);
    setPreviewRole(next.audiences[0] ?? "patient");
    window.scrollTo({ top: 0 });
  }

  async function leaveForm() {
    if (dirty && !(await confirm("Leave without saving this notification?", { confirmLabel: "Leave", cancelLabel: "Keep editing" }))) {
      return;
    }
    setDraft(null);
    setDirty(false);
    setError(null);
  }

  async function post(path: string, body: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        return { ok: false, error: typeof data.error === "string" ? data.error : "That didn't save. Please try again." };
      }
      return { ok: true, data };
    } catch {
      return { ok: false, error: "We couldn't reach the server. Check your connection and try again." };
    }
  }

  function fail(message: string) {
    setError(message);
    requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }

  async function save(publish: boolean) {
    if (!draft || pending) return;
    const stay =
      draft.stayMode === "until"
        ? null
        : draft.stayMode === "custom"
          ? durationToMinutes(Number(draft.customAmount), draft.customUnit)
          : DURATION_PRESETS.find((p) => p.key === draft.stayMode)?.minutes ?? null;
    if (draft.stayMode === "custom" && !(Number(draft.customAmount) > 0)) {
      fail("Say how many hours or days it stays.");
      return;
    }
    const startsAt = draft.startMode === "at" ? clinicInputToIso(draft.startsAt) : null;
    if (draft.startMode === "at" && !startsAt) {
      fail("Pick the date and time it starts.");
      return;
    }
    const endsAt = draft.stayMode === "until" ? clinicInputToIso(draft.endsAt) : null;
    if (draft.stayMode === "until" && !endsAt) {
      fail("Pick the date and time it ends.");
      return;
    }
    if (draft.recipientMode === "people" && draft.recipients.length === 0) {
      fail("Choose at least one person to send it to.");
      return;
    }
    const audiences = draft.recipientMode === "people" ? rolesOf(draft.recipients) : draft.audiences;
    const ctaTargets: Record<string, CtaTarget> = {};
    for (const audience of audiences) {
      const t = draft.targets[audience];
      ctaTargets[audience] = t.mode === "web" ? { kind: "web", url: t.url.trim() } : { kind: "screen", key: t.key };
    }

    setPending(publish ? "publish" : "draft");
    const result = await post("/api/admin/announcements", {
      id: draft.id ?? undefined,
      title: draft.title,
      body: bodyJson ?? toEditorJson(parseRichText(draft.bodyStored, { tables: true })),
      bannerImageUrl: draft.bannerUrl,
      popupImageUrl: draft.popupUrl,
      audiences,
      recipientMode: draft.recipientMode,
      recipientIds: draft.recipientMode === "people" ? draft.recipients.map((p) => p.id) : undefined,
      ctaLabel: draft.ctaLabel,
      ctaTargets,
      startsAt,
      endsAt,
      durationMinutes: stay,
      dismissible: draft.dismissible,
      autoOpen: draft.autoOpen,
      showBanner: draft.showBanner,
      publish,
    });
    setPending(null);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    show(
      publish
        ? draft.alreadyPublished
          ? "Notification updated."
          : draft.startMode === "at"
            ? "Notification scheduled."
            : "Notification sent. It is under the bell now."
        : "Draft saved.",
      "success"
    );
    setDraft(null);
    setDirty(false);
    router.refresh();
  }

  async function act(kind: "end" | "delete", row: AnnouncementRow) {
    if (pending) return;
    const sure = await confirm(
      kind === "end"
        ? `Take "${row.title}" out of everyone's notifications now?`
        : `Delete "${row.title}"? Its pictures are removed too.`,
      { confirmLabel: kind === "end" ? "End now" : "Delete", cancelLabel: "Cancel" }
    );
    if (!sure) return;
    setPending(`${kind}:${row.id}`);
    const result = await post(`/api/admin/announcements/${kind}`, { id: row.id });
    setPending(null);
    if (!result.ok) {
      show(result.error, "error");
      return;
    }
    show(kind === "end" ? "Notification ended." : "Notification deleted.", "success");
    router.refresh();
  }

  async function move(list: AnnouncementRow[], from: number, by: 1 | -1) {
    const to = from + by;
    if (pending || to < 0 || to >= list.length) return;
    const moved = [...list];
    [moved[from], moved[to]] = [moved[to], moved[from]];
    // Send every row, with this group's new order where the group sat, so
    // one group's change never reshuffles another.
    const movedIds = new Set(moved.map((r) => r.id));
    const queue = [...moved];
    const ids = rows.map((r) => (movedIds.has(r.id) ? (queue.shift() as AnnouncementRow).id : r.id));
    setPending("reorder");
    const result = await post("/api/admin/announcements/reorder", { ids });
    setPending(null);
    if (!result.ok) {
      show(result.error, "error");
      return;
    }
    show("Order saved.", "success");
    router.refresh();
  }

  async function upload(slot: AnnouncementImageSlot, file: File | undefined) {
    if (!draft || !file) return;
    if (!isAnnouncementImageType(file.type)) {
      fail(ANNOUNCEMENT_IMAGE_WRONG_TYPE);
      return;
    }
    setUploading(slot);
    try {
      const shaped =
        slot === "banner" ? await cropToShape(file, BANNER_ASPECT, 1800) : await cropToShape(file, POPUP_ASPECT, 1600);
      if (shaped.size > ANNOUNCEMENT_IMAGE_MAX_BYTES) {
        fail(ANNOUNCEMENT_IMAGE_TOO_LARGE);
        return;
      }
      const form = new FormData();
      form.set("draftKey", draft.draftKey);
      form.set("slot", slot);
      form.set("file", shaped);
      const res = await fetch("/api/admin/announcements/upload-image", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        fail(data.error ?? "That picture didn't upload. Please try again.");
        return;
      }
      patch(slot === "banner" ? { bannerUrl: data.url } : { popupUrl: data.url });
    } catch {
      fail("That picture couldn't be read. Please try a different file.");
    } finally {
      setUploading(null);
    }
  }

  // ---- the list ----------------------------------------------------------

  if (!draft) {
    const section = (status: AnnouncementStatus, heading: string, list: AnnouncementRow[], sortable: boolean) =>
      list.length === 0 ? null : (
        <div className="space-y-2.5" data-testid={`announcements-${status}`}>
          <h3 className="pt-2 text-xs font-bold uppercase tracking-wider text-slate-600">
            {heading} ({list.length})
          </h3>
          {list.map((row, i) => {
            const targets = readCtaTargets(row.cta_targets);
            const style = STATUS_STYLE[status];
            const minutesLeft = row.ends_at ? (Date.parse(row.ends_at) - serverNow) / 60_000 : 0;
            return (
              <div
                key={row.id}
                data-testid="announcement-row"
                className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4"
              >
                {sortable && list.length > 1 && (
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      onClick={() => move(list, i, -1)}
                      disabled={i === 0 || !!pending}
                      aria-label={`Show "${row.title}" earlier`}
                      className="flex h-7 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                    >
                      <i aria-hidden="true" className="fa-solid fa-chevron-up text-xs"></i>
                    </button>
                    <button
                      type="button"
                      onClick={() => move(list, i, 1)}
                      disabled={i === list.length - 1 || !!pending}
                      aria-label={`Show "${row.title}" later`}
                      className="flex h-7 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                    >
                      <i aria-hidden="true" className="fa-solid fa-chevron-down text-xs"></i>
                    </button>
                  </div>
                )}
                <div className="w-full max-w-[240px] shrink-0 overflow-hidden rounded-lg sm:w-60">
                  {safeImageUrl(row.banner_image_url) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={row.banner_image_url ?? undefined} alt="" className="block aspect-[6/1] w-full object-cover" />
                  ) : (
                    <span className="flex aspect-[6/1] w-full items-center gap-2 bg-teal-700 px-2.5 text-white">
                      <i aria-hidden="true" className="fa-solid fa-bullhorn text-[11px]"></i>
                      <span className="truncate text-xs font-bold">{row.title}</span>
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{row.title}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {recipientModeOf(row) === "people" ? (
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800" data-testid="announcement-row-people">
                        {(() => {
                          const people = recipientsById[row.id] ?? [];
                          const names = people.slice(0, 2).map((p) => p.name).join(", ");
                          return people.length === 0
                            ? "Named people (none left)"
                            : people.length > 2
                              ? `To ${names} and ${people.length - 2} more`
                              : `To ${names}`;
                        })()}
                      </span>
                    ) : (
                      ANNOUNCEMENT_AUDIENCES.filter((a) => row.audiences.includes(a)).map((a) => (
                        <span key={a} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          {AUDIENCE_LABEL[a]}
                        </span>
                      ))
                    )}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {row.auto_open ? "Pop-up, then the bell" : "Bell only"}
                    </span>
                    {showsBanner(row) && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        Banner on Home
                      </span>
                    )}
                    {row.cta_label && Object.keys(targets).length > 0 && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        Button: {row.cta_label}
                      </span>
                    )}
                    {!row.dismissible && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                        Pinned
                      </span>
                    )}
                  </div>
                  {status !== "draft" && status !== "scheduled" && (
                    <p className="mt-1.5 text-xs text-slate-600" data-testid="announcement-reach">
                      {reachById === null
                        ? "Reach couldn't be counted just now."
                        : (() => {
                            const r = reachById[row.id] ?? { seen: 0, read: 0, dismissed: 0 };
                            return `${row.auto_open ? `Pop-up seen by ${r.seen} · ` : ""}Read by ${r.read} · Dismissed by ${r.dismissed}`;
                          })()}
                    </p>
                  )}
                </div>
                <div className="shrink-0">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${style.className}`}>
                    {style.label}
                  </span>
                  <p className="mt-1 text-xs text-slate-600">
                    {status === "live" && `Ends ${formatClinicDateTime(row.ends_at)} (in ${describeMinutes(minutesLeft)})`}
                    {status === "scheduled" && `Starts ${formatClinicDateTime(row.starts_at)}`}
                    {status === "ended" && `Ended ${formatClinicDateTime(row.ends_at)}`}
                    {status === "draft" && "Not published"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {status === "ended" ? (
                    <button type="button" className={ghostButton} onClick={() => openForm(draftFromRow(row, serverNow, true, recipientsById[row.id]))}>
                      Use again
                    </button>
                  ) : (
                    <button type="button" className={ghostButton} onClick={() => openForm(draftFromRow(row, serverNow, false, recipientsById[row.id]))}>
                      Edit
                    </button>
                  )}
                  {(status === "live" || status === "scheduled") && (
                    <button
                      type="button"
                      className={`${ghostButton} text-red-700`}
                      disabled={!!pending}
                      onClick={() => act("end", row)}
                    >
                      {pending === `end:${row.id}` ? "Ending…" : "End now"}
                    </button>
                  )}
                  {status !== "live" && (
                    <button
                      type="button"
                      className={`${ghostButton} text-red-700`}
                      disabled={!!pending}
                      onClick={() => act("delete", row)}
                    >
                      {pending === `delete:${row.id}` ? "Deleting…" : "Delete"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      );

    return (
      <div className="space-y-3" data-testid="announcements-manager">
        <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="font-display text-lg font-bold text-slate-800">Notifications</h2>
            <p className="mt-1 text-sm text-slate-600">
              Messages under the bell on the patient, therapist and hospital dashboards -- to a whole group or to
              named people. Each can pop up once first, and can also be the banner on Home. They are listed under
              the bell in the order shown here, and each removes itself when it ends.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openForm(emptyDraft())}
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-teal-700 px-5 text-[15px] font-bold text-white transition hover:bg-teal-800"
          >
            <i aria-hidden="true" className="fa-solid fa-plus text-sm"></i>
            New notification
          </button>
        </div>
        {rows.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="font-semibold text-slate-800">No notifications yet</p>
            <p className="mt-1 text-sm text-slate-600">
              Send a holiday closure, a change in clinic timings, a festival greeting -- or ask one patient to
              finish their health profile.
            </p>
          </div>
        )}
        {section("live", "Live now", grouped.live, true)}
        {section("scheduled", "Coming up", grouped.scheduled, true)}
        {section("draft", "Drafts", grouped.draft, false)}
        {section("ended", "Ended", grouped.ended, false)}
        {confirmDialog}
      </div>
    );
  }

  // ---- the form ----------------------------------------------------------

  const stayMinutes =
    draft.stayMode === "custom"
      ? Number(draft.customAmount) > 0
        ? durationToMinutes(Number(draft.customAmount), draft.customUnit)
        : null
      : DURATION_PRESETS.find((p) => p.key === draft.stayMode)?.minutes ?? null;
  const startIso = draft.startMode === "at" ? clinicInputToIso(draft.startsAt) : null;
  const endIso =
    draft.stayMode === "until"
      ? clinicInputToIso(draft.endsAt)
      : stayMinutes
        ? draft.startMode === "at"
          ? startIso
            ? new Date(Date.parse(startIso) + stayMinutes * 60_000).toISOString()
            : null
          : new Date(serverNow + stayMinutes * 60_000).toISOString()
        : null;
  const windowLine =
    draft.startMode === "at" && !startIso
      ? "Pick when it starts."
      : !endIso
        ? "Say how long it stays, or when it ends."
        : `${draft.startMode === "at" ? `From ${formatClinicDateTime(startIso)}` : "From the moment you publish"} until ${
            draft.startMode === "now" && draft.stayMode !== "until"
              ? `${describeMinutes(stayMinutes ?? 0)} later (about ${formatClinicDateTime(endIso)})`
              : formatClinicDateTime(endIso)
          }, India time. After that it removes itself.`;

  const formAudiences = draft.recipientMode === "people" ? rolesOf(draft.recipients) : draft.audiences;
  const previewTargets: Record<string, CtaTarget> = {};
  for (const a of formAudiences) {
    const t = draft.targets[a];
    previewTargets[a] = t.mode === "web" ? { kind: "web", url: t.url.trim() } : { kind: "screen", key: t.key };
  }
  const role = formAudiences.includes(previewRole) ? previewRole : formAudiences[0] ?? "patient";
  const previewBody = bodyJson
    ? serializeRichText(sanitizeRichDoc(bodyJson, { tables: true }))
    : draft.bodyStored;
  const preview: DashboardAnnouncement = {
    id: draft.id ?? "preview",
    title: draft.title.trim() || "Your title",
    body: previewBody,
    bannerImageUrl: draft.bannerUrl,
    popupImageUrl: draft.popupUrl,
    cta: resolveCta(draft.ctaLabel, readCtaTargets(previewTargets), role),
    endsAt: endIso ?? new Date(serverNow + 7 * 24 * 3600_000).toISOString(),
    startsAt: startIso ?? new Date(serverNow).toISOString(),
    dismissible: draft.dismissible,
    autoOpen: false,
    showBanner: draft.showBanner,
    scopeLabel: scopeLabelFor({ audiences: formAudiences, recipient_mode: draft.recipientMode }, role),
    forYou: draft.recipientMode === "people",
    read: false,
  };

  const picture = (slot: AnnouncementImageSlot) => {
    const url = slot === "banner" ? draft.bannerUrl : draft.popupUrl;
    const inputId = `announcement-${slot}-file`;
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        <label
          htmlFor={inputId}
          className={`${ghostButton} cursor-pointer ${uploading ? "pointer-events-none opacity-50" : ""}`}
        >
          <i aria-hidden="true" className="fa-solid fa-arrow-up-from-bracket text-xs"></i>
          {uploading === slot ? "Uploading…" : url ? "Replace" : "Upload a picture"}
        </label>
        <input
          id={inputId}
          type="file"
          accept={ANNOUNCEMENT_IMAGE_TYPES.join(",")}
          className="sr-only"
          data-testid={`announcement-${slot}-input`}
          disabled={!!uploading}
          onChange={(e) => {
            void upload(slot, e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {url && (
          <button
            type="button"
            className={`${ghostButton} text-red-700`}
            onClick={() => patch(slot === "banner" ? { bannerUrl: null } : { popupUrl: null })}
          >
            Remove
          </button>
        )}
      </div>
    );
  };

  return (
    <div data-testid="announcement-form">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={leaveForm} className="mb-1 inline-flex min-h-10 pointer-coarse:min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 hover:text-teal-800">
            <i aria-hidden="true" className="fa-solid fa-arrow-left text-xs"></i>
            All notifications
          </button>
          <h2 className="font-display text-xl font-bold text-slate-900">
            {draft.id ? "Edit notification" : "New notification"}
          </h2>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[999_1_32rem] space-y-4">
          {/* 1 */}
          <div className={`${cardClass} space-y-4`}>
            <h3 className={stepTitle}>Title and who gets it</h3>
            <div className="space-y-1.5">
              <label htmlFor="announcement-title" className={fieldLabel}>
                Title
              </label>
              <input
                id="announcement-title"
                type="text"
                value={draft.title}
                maxLength={ANNOUNCEMENT_TITLE_MAX}
                onChange={(e) => patch({ title: e.target.value })}
                placeholder="Happy Diwali from all of us"
                className={inputClass}
              />
              <p className={hint}>
                What people read under the bell and at the top of the pop-up. It is also what the banner says when
                there is no banner picture.
              </p>
            </div>
            <fieldset>
              <legend className={`${fieldLabel} mb-2`}>Who gets it</legend>
              <div className="flex flex-wrap gap-2.5">
                {(
                  [
                    ["roles", "Whole groups"],
                    ...(canPickPeople || draft.recipientMode === "people" ? ([["people", "Specific people"]] as const) : []),
                  ] as readonly (readonly ["roles" | "people", string])[]
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm font-semibold ${
                      draft.recipientMode === value
                        ? "border-2 border-teal-700 bg-teal-50 text-slate-900"
                        : "border border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="announcement-recipient-mode"
                      checked={draft.recipientMode === value}
                      onChange={() => patch({ recipientMode: value })}
                      disabled={value === "people" && !canPickPeople}
                      className="accent-teal-700"
                    />
                    {label}
                  </label>
                ))}
              </div>
              {!canPickPeople && (
                <p className={`${hint} mt-1.5`}>Sending to named people needs access to People.</p>
              )}
            </fieldset>
            {draft.recipientMode === "roles" ? (
              <fieldset>
                <legend className={`${fieldLabel} mb-2`}>Show on these dashboards</legend>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {ANNOUNCEMENT_AUDIENCES.map((a) => {
                    const on = draft.audiences.includes(a);
                    return (
                      <label
                        key={a}
                        className={`flex min-h-14 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                          on ? "border-2 border-teal-700 bg-teal-50 text-slate-900" : "border border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            patch({
                              audiences: ANNOUNCEMENT_AUDIENCES.filter((x) => (x === a ? !on : draft.audiences.includes(x))),
                            })
                          }
                          className="h-[18px] w-[18px] accent-teal-700"
                        />
                        {AUDIENCE_LABEL[a]}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : (
              <PeoplePicker
                chosen={draft.recipients}
                onChange={(recipients) => patch({ recipients })}
                disabled={!canPickPeople}
              />
            )}
          </div>

          {/* How it arrives */}
          <div className={`${cardClass} space-y-3`}>
            <h3 className={stepTitle}>How it arrives</h3>
            <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="How it arrives">
              {(
                [
                  [true, "Pop-up, then the bell", "Opens once by itself when each person next opens their dashboard. Closed, it waits under the bell."],
                  [false, "The bell only", "No pop-up. It adds to the count on the bell."],
                ] as const
              ).map(([value, label, help]) => (
                <label
                  key={label}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl px-3.5 py-3 ${
                    draft.autoOpen === value
                      ? "border-2 border-teal-700 bg-teal-50"
                      : "border border-slate-300 bg-white"
                  }`}
                >
                  <input
                    type="radio"
                    name="announcement-delivery"
                    checked={draft.autoOpen === value}
                    onChange={() => patch({ autoOpen: value })}
                    className="mt-1 accent-teal-700"
                  />
                  <span>
                    <span className="block text-sm font-bold text-slate-900">{label}</span>
                    <span className={hint}>{help}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* 2 */}
          <div className={`${cardClass} space-y-4`}>
            <h3 className={stepTitle}>Pictures</h3>
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={draft.showBanner}
                onChange={(e) => patch({ showBanner: e.target.checked })}
                data-testid="announcement-show-banner"
                className="mt-0.5 h-[18px] w-[18px] accent-teal-700"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">Also show as a banner on Home</span>
                <span className={hint}>
                  A wide picture at the top of the dashboard&apos;s home, for campaigns. It is under the bell either way.
                </span>
              </span>
            </label>
            {draft.showBanner && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={fieldLabel}>
                  Banner picture <span className="font-medium text-slate-600">(wide, 6 : 1, optional)</span>
                </span>
                <span className={hint}>Best size 1800 x 300. JPG, PNG or WebP, up to 4 MB.</span>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200">
                {draft.bannerUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.bannerUrl} alt="Banner picture" className="block aspect-[6/1] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[6/1] w-full items-center justify-center bg-slate-50 px-4 text-center text-[13px] font-medium text-slate-600">
                    No banner picture. The banner will show the title on a teal strip.
                  </div>
                )}
              </div>
              {picture("banner")}
              <p className={hint}>A picture of another shape is cropped to the middle, so it always fits the dashboard.</p>
            </div>
            )}
            <div className="h-px bg-slate-100"></div>
            <div className="flex flex-wrap gap-4">
              <div className="w-48 shrink-0 overflow-hidden rounded-xl border border-slate-200">
                {draft.popupUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.popupUrl} alt="Pop-up picture" className="block aspect-[4/3] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[4/3] w-full items-center justify-center bg-slate-50 px-3 text-center text-[13px] font-medium text-slate-600">
                    No pop-up picture
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 basis-56 space-y-2">
                <span className={fieldLabel}>
                  Pop-up picture <span className="font-medium text-slate-600">(4 : 3, optional)</span>
                </span>
                <p className={hint}>
                  The big picture when it pops up or is opened from the bell. Best size 1600 x 1200. Leave it empty
                  and it shows only your text.
                </p>
                {picture("popup")}
              </div>
            </div>
          </div>

          {/* 3 */}
          <div className={`${cardClass} space-y-3`}>
            <h3 className={stepTitle}>The full message</h3>
            <RichTextEditor
              key={formKey}
              initialDoc={parseRichText(draft.bodyStored, { tables: true })}
              onChange={(json) => {
                setBodyJson(json);
                setDirty(true);
              }}
              label="Notification details"
              placeholder="Write the full message. Use Table for timings or a list of dates."
              testId="announcement-body-editor"
              tables
            />
          </div>

          {/* 4 */}
          <div className={`${cardClass} space-y-3.5`}>
            <h3 className={stepTitle}>
              Button <span className="font-sans text-[13px] font-medium text-slate-600">(optional)</span>
            </h3>
            <div className="space-y-1.5">
              <label htmlFor="announcement-cta" className={fieldLabel}>
                Words on the button
              </label>
              <input
                id="announcement-cta"
                type="text"
                value={draft.ctaLabel}
                maxLength={ANNOUNCEMENT_CTA_LABEL_MAX}
                onChange={(e) => patch({ ctaLabel: e.target.value })}
                placeholder="Leave empty for no button"
                className={`${inputClass} max-w-sm`}
              />
            </div>
            {draft.ctaLabel.trim() && (
              <div className="space-y-2.5">
                <p className={fieldLabel}>Where the button takes them</p>
                {formAudiences.map((a) => {
                  const t = draft.targets[a];
                  const setTarget = (next: Partial<TargetDraft>) =>
                    patch({ targets: { ...draft.targets, [a]: { ...t, ...next } } });
                  return (
                    <div key={a} className="flex flex-wrap items-center gap-2.5">
                      <label htmlFor={`announcement-target-${a}`} className="w-24 shrink-0 text-[13px] font-semibold text-slate-600">
                        {AUDIENCE_LABEL[a]}
                      </label>
                      <select
                        id={`announcement-target-${a}`}
                        value={t.mode === "web" ? "__web" : t.key}
                        onChange={(e) =>
                          e.target.value === "__web" ? setTarget({ mode: "web" }) : setTarget({ mode: "screen", key: e.target.value })
                        }
                        className={`${inputClass} min-w-0 flex-1 basis-56`}
                      >
                        {ANNOUNCEMENT_DESTINATIONS[a].map((d) => (
                          <option key={d.key} value={d.key}>
                            {d.label}
                          </option>
                        ))}
                        <option value="__web">A web link&hellip;</option>
                      </select>
                      {t.mode === "web" && (
                        <input
                          type="url"
                          inputMode="url"
                          aria-label={`Web link for ${AUDIENCE_LABEL[a]}`}
                          value={t.url}
                          onChange={(e) => setTarget({ url: e.target.value })}
                          placeholder="https://"
                          className={`${inputClass} min-w-0 flex-1 basis-56`}
                        />
                      )}
                    </div>
                  );
                })}
                <p className={hint}>
                  You choose from the real screens of each dashboard, so a button can never lead to a page that
                  person cannot open.
                </p>
              </div>
            )}
          </div>

          {/* 5 + 6 */}
          <div className={`${cardClass} space-y-4`}>
            <h3 className={stepTitle}>When it is live</h3>
            <fieldset>
              <legend className={`${fieldLabel} mb-2`}>Starts</legend>
              <div className="flex flex-wrap gap-2.5">
                {(
                  [
                    ["now", "As soon as I publish"],
                    ["at", "On a date and time"],
                  ] as const
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm font-semibold ${
                      draft.startMode === value
                        ? "border-2 border-teal-700 bg-teal-50 text-slate-900"
                        : "border border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="announcement-start"
                      checked={draft.startMode === value}
                      onChange={() => patch({ startMode: value })}
                      className="accent-teal-700"
                    />
                    {label}
                  </label>
                ))}
                {draft.startMode === "at" && (
                  <DateField
                    ariaLabel="Start date and time (India time)"
                    value={draft.startsAt}
                    onChange={(next) => patch({ startsAt: next })}
                    withTime
                    minDateKey={isoToClinicInput(new Date(serverNow).toISOString()).slice(0, 10)}
                    placeholder="Pick a date and time"
                    dialogTitle="When it starts"
                  />
                )}
              </div>
            </fieldset>
            <fieldset>
              <legend className={`${fieldLabel} mb-2`}>Stays for</legend>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ...DURATION_PRESETS.map((p) => [p.key, p.label] as const),
                    ["custom", "My own time"] as const,
                    ["until", "Until a date"] as const,
                  ] as readonly (readonly [StayMode, string])[]
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${
                      draft.stayMode === value
                        ? "border-2 border-teal-700 bg-teal-50 text-slate-900"
                        : "border border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="announcement-stay"
                      checked={draft.stayMode === value}
                      onChange={() => patch({ stayMode: value })}
                      className="accent-teal-700"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            {draft.stayMode === "custom" && (
              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="announcement-stay-amount" className={fieldLabel}>
                  Keep it for
                </label>
                <input
                  id="announcement-stay-amount"
                  type="text"
                  inputMode="numeric"
                  value={draft.customAmount}
                  onChange={(e) => patch({ customAmount: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })}
                  className={`${inputClass} w-20`}
                />
                <select
                  aria-label="Hours or days"
                  value={draft.customUnit}
                  onChange={(e) => patch({ customUnit: e.target.value as DurationUnit })}
                  className={`${inputClass} w-auto`}
                >
                  <option value="hours">hours</option>
                  <option value="days">days</option>
                </select>
              </div>
            )}
            {draft.stayMode === "until" && (
              <div className="flex flex-wrap items-center gap-2.5">
                <span className={fieldLabel}>Ends at (India time)</span>
                <DateField
                  ariaLabel="End date and time (India time)"
                  value={draft.endsAt}
                  onChange={(next) => patch({ endsAt: next })}
                  withTime
                  minDateKey={isoToClinicInput(new Date(serverNow).toISOString()).slice(0, 10)}
                  placeholder="Pick a date and time"
                  dialogTitle="When it ends"
                />
              </div>
            )}
            <p className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-3 text-sm font-semibold text-teal-900" data-testid="announcement-window">
              <i aria-hidden="true" className="fa-solid fa-clock mt-0.5 text-sm"></i>
              <span>{windowLine}</span>
            </p>

            <div className="h-px bg-slate-100"></div>
            <h3 className={stepTitle}>Dismissing</h3>
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={draft.dismissible}
                onChange={(e) => patch({ dismissible: e.target.checked })}
                className="mt-0.5 h-[18px] w-[18px] accent-teal-700"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">People can dismiss it</span>
                <span className={hint}>
                  Untick to pin it: it stays under the bell, with a lock, until it ends. For something they must act
                  on, like finishing a health profile.
                </span>
              </span>
            </label>
          </div>

          {error && (
            <p ref={errorRef} role="alert" data-form-error className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-3 pb-4">
            <button type="button" onClick={leaveForm} className={`${ghostButton} min-h-12 px-5 text-[15px]`}>
              Cancel
            </button>
            {!draft.alreadyPublished && (
              <button
                type="button"
                onClick={() => save(false)}
                disabled={!!pending || !!uploading}
                className={`${ghostButton} min-h-12 px-5 text-[15px] font-bold`}
              >
                {pending === "draft" ? "Saving…" : "Save as draft"}
              </button>
            )}
            <button
              type="button"
              onClick={() => save(true)}
              disabled={!!pending || !!uploading}
              data-testid="announcement-publish"
              className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-teal-700 px-6 text-[15px] font-bold text-white transition hover:bg-teal-800 disabled:opacity-60"
            >
              {pending === "publish"
                ? "Saving…"
                : draft.alreadyPublished
                  ? "Save changes"
                  : draft.startMode === "at"
                    ? "Schedule"
                    : "Send now"}
            </button>
          </div>
        </div>

        {/* LIVE PREVIEW */}
        <div className={`${cardClass} min-w-0 flex-[1_1_20rem] space-y-3.5 lg:sticky lg:top-4 lg:max-w-sm`} data-testid="announcement-preview">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={stepTitle}>Live preview</h3>
            {formAudiences.length > 1 && (
              <div className="flex rounded-xl bg-slate-100 p-0.5">
                {formAudiences.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setPreviewRole(a)}
                    aria-pressed={role === a}
                    className={`min-h-9 pointer-coarse:min-h-11 rounded-lg px-2.5 text-xs font-bold ${
                      role === a ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                    }`}
                  >
                    {AUDIENCE_LABEL[a]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Under the bell</p>
          <div className="flex gap-3 rounded-xl border border-slate-200 p-3" data-testid="announcement-preview-bell">
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <i className={`fa-solid ${preview.forYou ? "fa-user" : preview.scopeLabel === "Everyone" ? "fa-bullhorn" : "fa-users"} text-sm`}></i>
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">{preview.scopeLabel}</span>
                {!draft.dismissible && (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">Pinned by the clinic</span>
                )}
                <span className="ml-auto h-2 w-2 rounded-full bg-orange-700"></span>
              </span>
              <span className="mt-1 block text-sm font-bold text-slate-900">{preview.title}</span>
              {preview.cta && <span className="mt-0.5 block text-[13px] font-bold text-teal-700">{preview.cta.label} →</span>}
            </span>
            {draft.dismissible ? (
              <i aria-hidden="true" className="fa-solid fa-xmark mt-1 text-xs text-slate-500"></i>
            ) : (
              <i aria-hidden="true" className="fa-solid fa-lock mt-1 text-xs text-amber-700"></i>
            )}
          </div>
          {draft.showBanner && (
            <>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Banner on Home</p>
              <div className="overflow-hidden rounded-xl">
                {draft.bannerUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.bannerUrl} alt="" className="block aspect-[6/1] w-full object-cover" />
                ) : (
                  <span className="flex aspect-[6/1] w-full items-center gap-2.5 bg-teal-700 px-3 text-white">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15">
                      <i aria-hidden="true" className="fa-solid fa-bullhorn text-[10px]"></i>
                    </span>
                    <span className="line-clamp-2 text-[13px] font-bold leading-tight">{preview.title}</span>
                  </span>
                )}
              </div>
            </>
          )}
          <button type="button" onClick={() => setPreviewOpen(true)} className={`${ghostButton} min-h-11 w-full font-bold text-teal-700`}>
            Open it as {AUDIENCE_LABEL[role].toLowerCase()} will see it
          </button>
        </div>
      </div>

      {previewOpen && <AnnouncementDialog announcement={preview} onClose={() => setPreviewOpen(false)} />}
      {confirmDialog}
    </div>
  );
}

/**
 * Named people for a notification: search by name or ID, pick, remove.
 * Names and IDs only (the route returns no contact details). The roles of
 * the people chosen decide which dashboards it reaches; the save route works
 * that out again from their profiles.
 */
function PeoplePicker({
  chosen,
  onChange,
  disabled,
}: {
  chosen: Person[];
  onChange: (next: Person[]) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [state, setState] = useState<"idle" | "searching" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    // Too short to search: nothing to ask, and the render hides the last
    // results rather than this clearing them.
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setState("searching");
      try {
        const res = await fetch(`/api/admin/announcements/people?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const data = (await res.json().catch(() => ({}))) as { people?: Person[]; error?: string };
        if (!res.ok) {
          setState("error");
          setMessage(data.error ?? "We couldn't search just now. Please try again.");
          return;
        }
        setResults(data.people ?? []);
        setMessage((data.people ?? []).length === 0 ? "Nobody found by that name or ID." : null);
        setState("idle");
      } catch {
        if (controller.signal.aborted) return;
        setState("error");
        setMessage("We couldn't reach the server. Check your connection and try again.");
      }
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const searching = query.trim().length >= 2;
  const shownResults = searching ? results : [];
  const chosenIds = new Set(chosen.map((p) => p.id));
  const roleLabel = (role: string) => (isAnnouncementAudience(role) ? AUDIENCE_LABEL[role].replace(/s$/, "") : role);

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="announcement-people">
      <label htmlFor="announcement-people-search" className={fieldLabel}>
        Add people by name or ID
      </label>
      <input
        id="announcement-people-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={disabled || chosen.length >= ANNOUNCEMENT_MAX_RECIPIENTS}
        placeholder="Search patients, therapists and hospitals"
        className={inputClass}
        autoComplete="off"
      />
      <p aria-live="polite" className={hint}>
        {!searching ? null : state === "searching" ? "Searching…" : message}
      </p>
      {shownResults.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {shownResults
            .filter((p) => !chosenIds.has(p.id))
            .map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onChange([...chosen, p])}
                  className="min-h-9 pointer-coarse:min-h-11 rounded-full border border-dashed border-slate-400 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-teal-700 hover:text-teal-800"
                >
                  + {p.name} · {roleLabel(p.role)}
                  {p.code ? ` · ${p.code}` : ""}
                </button>
              </li>
            ))}
        </ul>
      )}
      <div>
        <p className={`${fieldLabel} mb-1.5`}>
          {chosen.length === 0 ? "Nobody chosen yet" : `Sending to ${chosen.length} ${chosen.length === 1 ? "person" : "people"}`}
        </p>
        <ul className="flex flex-wrap gap-1.5" data-testid="announcement-people-chosen">
          {chosen.map((p) => (
            <li key={p.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-teal-700 pl-3 pr-1 text-xs font-bold text-white">
              {p.name} · {roleLabel(p.role)}
              {p.code ? ` · ${p.code}` : ""}
              <button
                type="button"
                onClick={() => onChange(chosen.filter((x) => x.id !== p.id))}
                aria-label={`Remove ${p.name}`}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/20"
              >
                <i aria-hidden="true" className="fa-solid fa-xmark text-[11px]"></i>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
