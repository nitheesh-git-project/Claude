"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { quotesDriftingFigure } from "@/lib/faqLiveFacts";
import { forgetDraft } from "@/lib/textDrafts";
import { FAQ_TOPICS, faqTopicLabel, guessFaqTopic, isFaqTopic } from "@/lib/faqTopics";

type Faq = {
  id: string;
  question: string;
  answer: string;
  display_order: number;
  active: boolean;
  topic?: string | null;
};

export default function FaqForm({
  faq,
  onCancel,
  topicsReadable = true,
}: {
  faq?: Faq;
  onCancel?: () => void;
  // False when the topic column could not be read (a database without it):
  // the picker is not drawn, and nothing is sent for it.
  topicsReadable?: boolean;
}) {
  const isEdit = !!faq;
  const [question, setQuestion] = useState(faq?.question ?? "");
  const [answer, setAnswer] = useState(faq?.answer ?? "");
  const [displayOrder, setDisplayOrder] = useState(faq ? String(faq.display_order) : "0");
  const [active, setActive] = useState(faq?.active ?? true);
  // "" is Automatic: /faq places the question by its own words.
  const [topic, setTopic] = useState<string>(isFaqTopic(faq?.topic) ? faq!.topic! : "");
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setWarning(null);

    const body = {
      ...(isEdit ? { id: faq!.id } : {}),
      question,
      answer,
      displayOrder,
      active,
      ...(topicsReadable ? { topic } : {}),
    };

    const res = await fetch(isEdit ? "/api/admin/update-faq" : "/api/admin/create-faq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Could not save. Please try again.");
      return;
    }
    if (!isEdit) {
      setQuestion("");
      setAnswer("");
      forgetDraft("admin-faq:new:answer");
      setDisplayOrder("0");
      setTopic("");
    }
    router.refresh();
    // Saved, but not all of it: keep the form open so the note is read.
    if (data.warning) {
      setWarning(data.warning);
      return;
    }
    onCancel?.();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
    >
      {error && <p className="text-red-600">{error}</p>}
      {warning && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-800">
          {warning}
        </p>
      )}
      <label className="block">
        <span className="block font-semibold mb-1">Question</span>
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          required
          className="w-full p-2 rounded-lg border border-slate-300"
        />
      </label>
      <label className="block">
        <span className="block font-semibold mb-1">Answer</span>
        <textarea data-draft={`admin-faq:${faq?.id ?? "new"}:answer`}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={4}
          required
          className="w-full p-2 rounded-lg border border-slate-300"
        />
        {/* Said, not refused: an answer may have a real reason to quote a
            figure. But a pincode or a price here does not follow Catalog,
            and a stale one is what a visitor reads as the clinic's word. */}
        {quotesDriftingFigure(answer) && (
          <span role="status" className="mt-1.5 block rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-800">
            This answer quotes a pincode or a price. Those change in Catalog (service areas and home-visit prices) and this answer will not change with them. The FAQ page already adds a live answer on where home visits go; point visitors to the Home Visit page or the booking page instead of a figure.
          </span>
        )}
      </label>
      {topicsReadable && (
        <label className="block">
          <span className="block font-semibold mb-1">Topic</span>
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            data-testid="faq-topic-select"
            className="w-full max-w-xs p-2 rounded-lg border border-slate-300 bg-white"
          >
            <option value="">
              Automatic{question.trim() ? ` (${faqTopicLabel(guessFaqTopic(question))})` : ""}
            </option>
            {FAQ_TOPICS.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-slate-500">
            The heading this question sits under on the FAQ page. Automatic reads the question&apos;s own words.
          </span>
        </label>
      )}
      <label className="block">
        <span className="block font-semibold mb-1">Order</span>
        <input
          type="number"
          step={1}
          value={displayOrder}
          onChange={(e) => setDisplayOrder(e.target.value)}
          required
          className="w-24 p-2 rounded-lg border border-slate-300"
        />
      </label>
      <label className="flex items-center gap-2 font-semibold">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          className="w-4 h-4 accent-teal-600"
        />
        Active (visible on the site)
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
          {loading ? "Saving..." : isEdit ? "Save Changes" : "Add FAQ"}
        </button>
      </div>
    </form>
  );
}
