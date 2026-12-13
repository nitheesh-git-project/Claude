import { createPublicClient } from "@/lib/supabase/public";
import { readHomeVisitBookable, readOnlineBookingRules } from "@/lib/homeVisitFlag";
import { defaultFaqs } from "@/lib/faqDefaults";
import { homeVisitCoverageFaq, withoutUnbookableHomeVisitFaqs } from "@/lib/faqLiveFacts";

export type PublicFaq = { id: string; question: string; answer: string };

/**
 * The questions /faq shows, in its order -- and the first few of them on the
 * new home page, so the two never disagree about an answer.
 *
 * Published rows first. Nothing published (a new clinic, a truncated table)
 * or a failed read is "could not check", not "no questions": both fall back
 * to the shipped answers built from the live booking rules. Where home visits
 * go comes from the live service areas, only while a visit can be booked,
 * and every home-visit answer is dropped while it cannot (faqLiveFacts.ts).
 */
export async function readPublicFaqs(): Promise<{ rows: PublicFaq[]; homeVisitEnabled: boolean }> {
  const supabase = createPublicClient();
  const { data: faqs } = await supabase
    .from("faqs")
    .select("id, question, answer")
    .eq("active", true)
    .order("display_order", { ascending: true })
    .order("id", { ascending: true });

  const homeVisitEnabled = await readHomeVisitBookable();

  // Its own read, so a database without the table loses this answer and
  // nothing else. A pincode or price typed into an FAQ row goes stale as
  // Catalog moves; the live areas do not.
  let coverageFaq: PublicFaq | null = null;
  if (homeVisitEnabled) {
    const { data: areas } = await supabase
      .from("home_visit_areas")
      .select("city")
      .eq("active", true);
    coverageFaq = homeVisitCoverageFaq((areas ?? []).map((a) => a.city as string | null));
  }
  const published = (faqs ?? []) as PublicFaq[];
  const fallback = published.length === 0 ? defaultFaqs(await readOnlineBookingRules()) : [];
  const rows = withoutUnbookableHomeVisitFaqs(
    [...published, ...fallback, ...(coverageFaq ? [coverageFaq] : [])],
    homeVisitEnabled
  );
  return { rows, homeVisitEnabled };
}
