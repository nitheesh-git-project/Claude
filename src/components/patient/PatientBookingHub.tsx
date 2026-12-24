import BookingModeSwitch from "@/components/patient/BookingModeSwitch";
import HomeVisitOnly, { HomeVisitUnavailable } from "@/components/pricing/HomeVisitOnly";
import ProgramCards from "@/components/catalog/ProgramCards";
import HomeVisitConditions from "@/components/home/HomeVisitConditions";
import { type HomeVisitConditionRow } from "@/lib/serviceOptions";

export type HubCategory = {
  id: string;
  slug?: string | null;
  title: string;
  description: string | null;
  points?: string[];
  image_url?: string | null;
  image_focal_x?: number | null;
  image_focal_y?: number | null;
  price_paise: number;
  duration_minutes: number;
  cta_label: string | null;
};

/** A condition offered as one home visit, at its home-visit price. */
export type HubHomeVisitCondition = HomeVisitConditionRow;

/**
 * Everything this patient can book: how they want to be seen, then that
 * kind's cards (BookingModeSwitch).
 *
 * The dashboard's history sections come and go with what the patient
 * actually has -- but booking never does. There is no such thing as an
 * "online patient" or a "home-visit patient": one patient can book either
 * kind any time, and hiding a product because they have not used it yet is
 * how a patient never discovers it.
 *
 * The cards are the public ones (ProgramCards, HomeVisitConditions): a tap
 * opens the same detail pop-up as on /conditions and /home-visit, and Book
 * deep-links into the existing wizard for its mode, so nothing about the
 * booking flows is duplicated here. A signed-in patient skips the
 * signup step in either wizard automatically.
 */
export default function PatientBookingHub({
  categories,
  homeVisitConditions,
}: {
  categories: HubCategory[];
  homeVisitConditions: HubHomeVisitCondition[];
}) {
  const hasAnything =
    categories.length > 0 || homeVisitConditions.length > 0;

  if (!hasAnything) {
    return (
      <p className="py-6 text-center text-sm text-slate-500">
        Nothing is available to book right now - please check back shortly.
      </p>
    );
  }

  // The public cards themselves (/conditions, /home-visit), so a tap on one
  // opens the same detail pop-up a visitor gets, with booking one button away.
  // Compact, as on the home page: photo, name, two lines, time and price,
  // Book. At phone width the full card (chips and four ticks) was ~800px, and
  // the list of services ran past 20,000px.
  const video = (
    <ProgramCards programs={categories.map((c) => ({ ...c, points: c.points ?? null }))} columns="three" compact />
  );
  const home = <HomeVisitConditions conditions={homeVisitConditions} />;

  // One kind on sale: its cards, and nothing to choose.
  if (homeVisitConditions.length === 0) return video;
  if (categories.length === 0) return <HomeVisitOnly fallback={<HomeVisitUnavailable />}>{home}</HomeVisitOnly>;
  return <BookingModeSwitch video={video} home={home} />;
}
