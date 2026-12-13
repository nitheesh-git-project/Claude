/**
 * Where a short muted clip will play on the new home page, once the owner's
 * videos are added (see docs/rules/public-site.md, "The new home page").
 *
 * Until then it is drawn only in the admin preview, as a plain teal block
 * naming the clip that belongs there; visitors never see an empty frame --
 * the caller leaves the slot out of the live page altogether.
 */
export default function VideoSlot({ code, label }: { code: string; label: string }) {
  return (
    <div
      className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-teal-900"
      data-video-slot={code}
      role="img"
      aria-label={`Video to come: ${label}`}
    >
      <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-dashed border-teal-200/70 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-teal-50">
        <i aria-hidden="true" className="fa-solid fa-film" />
        {code} · {label}
      </span>
    </div>
  );
}
