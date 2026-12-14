"use client";

import { useState, useTransition } from "react";
import { useConfirm } from "@/lib/useConfirm";
import { useRouter } from "@/lib/useRouter";
import { useSaveSetting } from "@/lib/useSaveSetting";
import { canMakeLive, HOME_VARIANT_LABEL, MIX_HOME_NOT_READY_MESSAGE, type HomeVariant } from "@/lib/homeVariant";

/**
 * Settings -> Your website -> Public site -> "Home page": which home page
 * every visitor sees, and a preview of the new one for this browser only.
 *
 * Two controls, on purpose:
 *  - "Preview on this browser" sets a cookie (POST /api/admin/home-preview)
 *    so `/` shows the new home page to this admin while signed in. Nobody
 *    else sees a thing change, and nothing is written to the database.
 *  - "Make live" saves site_settings.home_variant for every visitor, and
 *    asks first in both directions -- a stray tap here changes the front
 *    door of the site. The dialog is awaited before the transition starts.
 *
 * Only the home page changes; every other page is the same either way.
 */
const OPTIONS: { variant: HomeVariant; line: string }[] = [
  {
    variant: "classic",
    line: "The home page the site has today: the photo hero, the treatments, the team and the stories.",
  },
  {
    variant: "mix",
    line: "Starts with “What hurts?”: pick a condition, see the price and book. Moves as you scroll.",
  },
];

export default function HomeVariantForm({
  live,
  previewOn,
}: {
  live: HomeVariant;
  previewOn: boolean;
}) {
  const router = useRouter();
  const saveSetting = useSaveSetting();
  const { confirm, dialog } = useConfirm();
  const [current, setCurrent] = useState<HomeVariant>(live);
  const [preview, setPreview] = useState(previewOn);
  const [error, setError] = useState<string | null>(null);
  const [savingLive, startLive] = useTransition();
  const [savingPreview, startPreview] = useTransition();

  async function makeLive(next: HomeVariant) {
    if (next === current || savingLive) return;
    const ok = await confirm(
      next === "mix"
        ? "Make the new home page live? Every visitor sees it from now on. Every other page stays the same, and you can switch back any time."
        : "Go back to the current home page? Every visitor sees it again from now on. The new one stays here, ready to preview.",
      next === "mix"
        ? { confirmLabel: "Make it live", cancelLabel: "Not yet" }
        : { confirmLabel: "Switch back", cancelLabel: "Keep the new one" }
    );
    if (!ok) return;
    const previous = current;
    setError(null);
    setCurrent(next);
    startLive(async () => {
      try {
        await saveSetting("home_variant", next);
        router.refresh();
      } catch (e) {
        setCurrent(previous);
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function togglePreview() {
    if (savingPreview) return;
    const next = !preview;
    setError(null);
    setPreview(next);
    startPreview(async () => {
      const res = await fetch("/api/admin/home-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on: next }),
      }).catch(() => null);
      if (!res?.ok) {
        const data = res ? await res.json().catch(() => ({})) : {};
        setPreview(!next);
        setError(data.error ?? "Could not change the preview. Please try again.");
      }
    });
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6" data-testid="home-variant">
      <h2 className="font-bold text-lg text-slate-800 mb-1">Home page</h2>
      <p className="max-w-2xl text-xs text-slate-500">
        Which home page visitors see. Only the home page changes - every other page stays the same.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((o) => {
          const isLive = current === o.variant;
          return (
            <div
              key={o.variant}
              data-testid={`home-variant-${o.variant}`}
              className={`flex flex-col rounded-2xl border p-3 transition ${
                isLive ? "border-teal-700 ring-2 ring-teal-700/30" : "border-slate-200"
              }`}
            >
              {o.variant === "mix" ? <MixPreview /> : <ClassicPreview />}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-800">{HOME_VARIANT_LABEL[o.variant]}</span>
                {isLive && (
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                    Live for every visitor
                  </span>
                )}
              </div>
              <p className="mt-1 flex-1 text-[11px] leading-relaxed text-slate-500">{o.line}</p>
              {!isLive && !canMakeLive(o.variant) && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  <i className="fa-solid fa-film mr-1.5" aria-hidden="true" />
                  {MIX_HOME_NOT_READY_MESSAGE}
                </p>
              )}
              {!isLive && canMakeLive(o.variant) && (
                <button
                  type="button"
                  onClick={() => void makeLive(o.variant)}
                  disabled={savingLive}
                  className="mt-3 self-start rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
                >
                  {savingLive ? "Saving…" : o.variant === "mix" ? "Make it live" : "Switch back to this one"}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        <div className="min-w-0 text-xs">
          <p className="font-semibold text-slate-800">Preview the new home page on this browser</p>
          <p className="mt-0.5 text-slate-500">
            {preview
              ? "On: while you are signed in, the home page shows you the new one. Nobody else sees a change."
              : "Off: you see the same home page as every visitor."}
          </p>
          {!canMakeLive("mix") && (
            <p className="mt-0.5 text-slate-500">
              In the preview, the three video spots show as plain teal blocks until the videos are added. Visitors never
              see them empty.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={preview}
            aria-label="Preview the new home page on this browser"
            onClick={togglePreview}
            disabled={savingPreview}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
              preview ? "bg-teal-700 text-white hover:bg-teal-800" : "bg-slate-200 text-slate-800 hover:bg-slate-300"
            }`}
          >
            {savingPreview ? "Saving…" : preview ? "Preview on" : "Preview off"}
          </button>
          <a
            href="/"
            target="_blank"
            rel="noopener"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-400"
          >
            Open home page
            <span className="sr-only"> (opens in a new tab)</span>
            <i className="fa-solid fa-arrow-up-right-from-square ml-1.5 text-[10px]" aria-hidden="true" />
          </a>
        </div>
      </div>

      <p className="mt-3 text-xs font-semibold text-slate-700" role="status">
        {error ? (
          <span className="text-red-700">{error}</span>
        ) : (
          <>Live now: {HOME_VARIANT_LABEL[current]}.</>
        )}
      </p>
      {dialog}
    </div>
  );
}

/** The current home in miniature: a photo hero with a heading over it, then
 *  a row of three treatment cards. Literal colours, like AppearanceForm. */
function ClassicPreview() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200">
      <MiniNav />
      <div className="relative h-16 bg-gradient-to-br from-teal-800 to-teal-600">
        <div className="absolute left-3 top-4 h-1.5 w-20 rounded-full bg-white" />
        <div className="absolute left-3 top-7 h-1 w-14 rounded-full bg-white/70" />
        <div className="absolute left-3 top-10 h-3 w-12 rounded-md bg-amber-400" />
      </div>
      <div className="grid grid-cols-3 gap-1.5 p-2.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-md bg-white p-1.5 ring-1 ring-inset ring-slate-200">
            <div className="h-4 rounded bg-slate-200" />
            <div className="mt-1 h-1 w-8 rounded-full bg-slate-700" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The new home in miniature: "What hurts?" with a grid of condition tiles
 *  and the booking card beside it, then the dark progress card. */
function MixPreview() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200">
      <MiniNav />
      <div className="flex gap-2 p-2.5">
        <div className="flex-1">
          <div className="h-1.5 w-14 rounded-full bg-slate-800" />
          <div className="mt-2 grid grid-cols-4 gap-1">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} className={`h-3.5 rounded ${i === 1 ? "bg-teal-600" : "bg-slate-200"}`} />
            ))}
          </div>
        </div>
        <div className="w-12 rounded-md bg-white p-1.5 ring-1 ring-inset ring-slate-200">
          <div className="h-1 w-8 rounded-full bg-slate-700" />
          <div className="mt-1 h-1 w-6 rounded-full bg-slate-300" />
          <div className="mt-2 h-2.5 rounded bg-teal-700" />
        </div>
      </div>
      <div className="mx-2.5 mb-2.5 flex items-end gap-1 rounded-md bg-slate-900 p-2">
        {[3, 5, 4, 7, 8, 10].map((h, i) => (
          <div key={i} className="w-2 rounded-sm bg-teal-400" style={{ height: `${h * 2}px` }} />
        ))}
      </div>
    </div>
  );
}

function MiniNav() {
  return (
    <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-2.5 py-1.5">
      <span className="h-2 w-2 rounded-full bg-teal-700" />
      <span className="h-1 w-8 rounded-full bg-slate-800" />
      <span className="ml-auto h-1 w-4 rounded-full bg-slate-400" />
      <span className="h-1 w-4 rounded-full bg-slate-400" />
    </div>
  );
}
