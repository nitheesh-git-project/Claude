"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import CatalogImageField from "@/components/admin/CatalogImageField";
import { FOCAL_DEFAULT } from "@/lib/catalogImage";
import {
  conditionCodeProblem,
  normaliseConditionCode,
  suggestConditionCode,
} from "@/lib/programmeId";
import { forgetDraft } from "@/lib/textDrafts";

type Category = {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  /** Where the subject of the cover sits. Migration-dependent like
   *  `specialty`, so optional: a database one apply behind hands through
   *  undefined and the picture centres, exactly as it did before. */
  image_focal_x?: number | null;
  image_focal_y?: number | null;
  points: string[];
  price_paise: number;
  duration_minutes: number;
  cta_label: string;
  display_order: number;
  active: boolean;
  featured?: boolean | null;
  /** Which of the three condition types this belongs to. Migration-dependent
   *  and optional on the type, so a caller reading it from a database
   *  without the column hands through undefined rather than failing. */
  specialty?: string | null;
  /** The programme code (PED). Migration-dependent like the rest. */
  short_code?: string | null;
};

type NewCategoryValues = Omit<Category, "id">;

export default function TreatmentCategoryForm({
  category,
  initialValues,
  nextDisplayOrder,
  takenCodes,
  onCancel,
}: {
  category?: Category;
  /** Prefills a new (non-edit) form, e.g. when duplicating an existing category. */
  initialValues?: NewCategoryValues;
  /**
   * Where a brand-new category lands: one past the last existing one, so it
   * appends. It defaulted to 0, which put every new condition at the top of
   * the list AND gave every one of them the same order -- and equal orders
   * are what made the old pairwise reorder a silent no-op. The list save
   * renumbers 1..n, so this only has to be right at the moment of creation.
   */
  nextDisplayOrder?: number;
  /** Every other condition's programme code. Undefined when the database has
   *  no codes yet, which hides the field rather than offering one it cannot
   *  save. */
  takenCodes?: string[];
  onCancel?: () => void;
}) {
  const isEdit = !!category;
  const defaults = category ?? initialValues;
  const [title, setTitle] = useState(defaults?.title ?? "");
  const [description, setDescription] = useState(defaults?.description ?? "");
  const [imageUrl, setImageUrl] = useState(defaults?.image_url ?? "");
  const [focalX, setFocalX] = useState(defaults?.image_focal_x ?? FOCAL_DEFAULT);
  const [focalY, setFocalY] = useState(defaults?.image_focal_y ?? FOCAL_DEFAULT);
  // A row being created has no id yet, so the upload is keyed on a draft one.
  // It only ever names a storage path, and the row stores the URL the upload
  // returns -- so a draft that is never saved leaves one orphaned object and
  // no bad data.
  const [draftId] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `draft-${Date.now()}`
  );
  const [pointsText, setPointsText] = useState((defaults?.points ?? []).join("\n"));
  const [priceInr, setPriceInr] = useState(
    defaults ? String(defaults.price_paise / 100) : ""
  );
  const [durationMinutes, setDurationMinutes] = useState(
    defaults ? String(defaults.duration_minutes) : "60"
  );
  const [ctaLabel, setCtaLabel] = useState(defaults?.cta_label ?? "Book Assessment");
  const [specialty, setSpecialty] = useState(defaults?.specialty ?? "");
  // A new condition (or a duplicate) starts blank: the code is suggested
  // from the name as it is typed, and blank means "make one from the name".
  const [shortCode, setShortCode] = useState(isEdit ? category?.short_code ?? "" : "");
  const codesEnabled = takenCodes !== undefined;
  const suggestedCode = codesEnabled ? suggestConditionCode(title, takenCodes ?? []) : null;
  const codeProblem = codesEnabled ? conditionCodeProblem(shortCode, takenCodes ?? []) : null;
  const codeChanged =
    isEdit && normaliseConditionCode(shortCode) !== (category?.short_code ?? "");
  const newOrderDefault = String(nextDisplayOrder ?? 0);
  const [displayOrder, setDisplayOrder] = useState(
    defaults ? String(defaults.display_order) : newOrderDefault
  );
  const [active, setActive] = useState(defaults?.active ?? true);
  const [featured, setFeatured] = useState(defaults?.featured === true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (codeProblem) {
      setError(codeProblem);
      return;
    }
    setLoading(true);
    setError(null);

    const points = pointsText
      .split("\n")
      .map((p) => p.trim())
      .filter(Boolean);

    const body = {
      ...(isEdit ? { id: category!.id } : {}),
      title,
      description,
      imageUrl,
      imageFocalX: focalX,
      imageFocalY: focalY,
      points,
      priceInr,
      durationMinutes,
      ctaLabel,
      specialty: specialty || null,
      // Sent only when the field is on screen and, on an edit, only when it
      // changed -- a blank on a new condition means "make one from the name".
      ...(codesEnabled && (!isEdit || codeChanged) ? { shortCode: normaliseConditionCode(shortCode) } : {}),
      displayOrder,
      active,
      featured,
    };

    const res = await fetch(
      isEdit
        ? "/api/admin/update-treatment-category"
        : "/api/admin/create-treatment-category",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Could not save. Please try again.");
      return;
    }
    if (!isEdit) {
      setTitle("");
      setDescription("");
      setImageUrl("");
      setPointsText("");
      setPriceInr("");
      setDurationMinutes("60");
      setCtaLabel("Book Assessment");
      setDisplayOrder(newOrderDefault);
      setShortCode("");
    }
    forgetDraft(`admin-category:${category?.id ?? draftId}:description`);
    forgetDraft(`admin-category:${category?.id ?? draftId}:points`);
    onCancel?.();
    router.refresh();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
    >
      {error && <p className="text-red-600">{error}</p>}
      <label className="block">
        <span className="block font-semibold mb-1">Category Name</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          className="w-full p-2 rounded-lg border border-slate-300"
        />
      </label>
      <label className="block">
        <span className="block font-semibold mb-1">
          Description <span className="font-normal text-slate-500">(optional)</span>
        </span>
        <textarea data-draft={`admin-category:${category?.id ?? draftId}:description`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className="w-full p-2 rounded-lg border border-slate-300"
        />
      </label>
      <div>
        <CatalogImageField
          kind="category"
          rowId={category?.id ?? draftId}
          value={imageUrl || null}
          focalX={focalX}
          focalY={focalY}
          onChange={(next) => {
            setImageUrl(next.url ?? "");
            setFocalX(next.focalX);
            setFocalY(next.focalY);
          }}
        />
        <p className="mt-1.5 text-xs text-slate-500">
          Shown at the top of this condition&apos;s detail dialog, and on its
          card. The eight launch conditions show a built-in close-up on their
          cards instead, so for those this photo shows in the dialog only.
          Landscape works best. Left blank, the picture falls back to an
          illustration.
        </p>
      </div>
      <label className="block">
        <span className="block font-semibold mb-1">
          Tick Points{" "}
          <span className="font-normal text-slate-500">(one per line)</span>
        </span>
        <textarea data-draft={`admin-category:${category?.id ?? draftId}:points`}
          value={pointsText}
          onChange={(e) => setPointsText(e.target.value)}
          rows={4}
          className="w-full p-2 rounded-lg border border-slate-300"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="block font-semibold mb-1">Price (₹)</span>
          <input
            type="number"
            min={1}
            step="0.01"
            value={priceInr}
            onChange={(e) => setPriceInr(e.target.value)}
            required
            className="w-full p-2 rounded-lg border border-slate-300"
          />
        </label>
        <label className="block">
          <span className="block font-semibold mb-1">Session Length (min)</span>
          <input
            type="number"
            min={1}
            step="1"
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(e.target.value)}
            required
            className="w-full p-2 rounded-lg border border-slate-300"
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="block font-semibold mb-1">Order</span>
          <input
            type="number"
            step="1"
            min={0}
            inputMode="numeric"
            value={displayOrder}
            onChange={(e) => setDisplayOrder(e.target.value)}
            required
            className="w-full p-2 rounded-lg border border-slate-300"
          />
          {/* "Order" on its own names a category rather than an action --
              the same failure the Settings screens' blurbs fix. A number
              box beside a price and a session length reads as another
              measurement until it says what it decides. */}
          <span className="mt-1 block text-[11px] text-slate-500">
            Where this condition sits in the list, on the home page and on
            Conditions. Lowest first. The arrows above reorder the whole list
            for you, which is usually easier than typing a number here.
          </span>
        </label>
        <label className="block">
          <span className="block font-semibold mb-1">Button Text</span>
          <input
            value={ctaLabel}
            onChange={(e) => setCtaLabel(e.target.value)}
            placeholder="Book Assessment"
            className="w-full p-2 rounded-lg border border-slate-300"
          />
        </label>
      </div>
      {/* Nothing a patient sees. It groups this condition in the picker a
          therapist uses to recommend treatment, so a clinician chooses a
          condition type and a number of sessions rather than reading a list
          of programme names. Leaving it unset is allowed and costs only the
          grouping. */}
      <div>
        <label htmlFor="category-specialty" className="block font-semibold mb-1">
          Condition type
        </label>
        <select
          id="category-specialty"
          value={specialty}
          onChange={(e) => setSpecialty(e.target.value)}
          className="w-full p-2 rounded-lg border border-slate-300"
        >
          <option value="">Not set</option>
          <option value="ortho">Orthopaedic</option>
          <option value="neuro">Neurological</option>
          <option value="pediatrics">Paediatric</option>
          <option value="geriatric">Geriatric</option>
          <option value="cardiopulmonary">Cardiopulmonary</option>
        </select>
        <p className="text-[11px] text-slate-500 mt-1">
          Groups this condition in the therapist&apos;s recommendation picker. Patients never
          see it.
        </p>
      </div>
      {codesEnabled && (
        <div>
          <label htmlFor={`category-code-${category?.id ?? draftId}`} className="block font-semibold mb-1">
            Programme code
          </label>
          <input
            id={`category-code-${category?.id ?? draftId}`}
            value={shortCode}
            onChange={(e) => setShortCode(normaliseConditionCode(e.target.value).slice(0, 4))}
            placeholder={suggestedCode ?? "PED"}
            maxLength={4}
            autoCapitalize="characters"
            aria-describedby={`category-code-help-${category?.id ?? draftId}`}
            className="w-28 p-2 rounded-lg border border-slate-300 font-mono uppercase"
          />
          {codeProblem && <p className="mt-1 text-[11px] font-semibold text-red-600">{codeProblem}</p>}
          <p id={`category-code-help-${category?.id ?? draftId}`} className="text-[11px] text-slate-500 mt-1">
            {"2 to 4 letters that start every programme ID for this condition: "}
            <span className="font-mono">{(normaliseConditionCode(shortCode) || suggestedCode || "PED") + "_PKG001"}</span>
            {" for video sessions, "}
            <span className="font-mono">{(normaliseConditionCode(shortCode) || suggestedCode || "PED") + "_HV001"}</span>
            {" for home visits. Leave it blank to make one from the name"}
            {suggestedCode && !shortCode ? ` (${suggestedCode})` : ""}
            {". Changing it later keeps the IDs programmes already have; new ones use the new code."}
          </p>
        </div>
      )}
      <label className="flex items-center gap-2 font-semibold">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          className="w-4 h-4 accent-teal-600"
        />
        Active (visible to patients)
      </label>
      <label className="flex items-start gap-2 font-semibold">
        <input
          type="checkbox"
          checked={featured}
          onChange={(e) => setFeatured(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-teal-600"
        />
        <span>
          Feature on the home page
          <span className="block text-[11px] font-normal text-slate-500">
            The home page leads with four conditions and links to the full list. Tick
            the ones you sell most. With none ticked it shows the first four in this
            order, so the page is never empty.
          </span>
        </span>
      </label>
      <div className="flex gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold px-3 py-2 rounded-lg transition"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold px-3 py-2 rounded-lg transition"
        >
          {loading ? "Saving..." : isEdit ? "Save Changes" : "Add Category"}
        </button>
      </div>
    </form>
  );
}
