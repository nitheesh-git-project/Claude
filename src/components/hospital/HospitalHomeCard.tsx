import ProgressLink from "@/components/system/ProgressLink";

/**
 * The one main card on a partner's Home: where their referrals stand, and the
 * button they came for. It replaced Quick actions, which were the menu's own
 * entries again. A partner who has sent nobody reads how it works instead of
 * four zeros.
 */
export default function HospitalHomeCard({ total, withClinic, unread, hasSessions = false }: {
  total: number;
  withClinic: number;
  /** The list could not be read: say nothing about how many there are. */
  unread: boolean;
  /** A patient who joined by their QR code has no referral row, and still came
   *  from them. */
  hasSessions?: boolean;
}) {
  const first = !unread && total === 0 && !hasSessions;
  const headline = unread
    ? "Send a patient across"
    : first
      ? "Refer your first patient"
      : withClinic > 0
        ? `${withClinic} ${withClinic === 1 ? "referral is" : "referrals are"} with the clinic`
        : "Nothing is waiting on the clinic";
  return (
    <section
      aria-labelledby="partner-home-title"
      data-testid="partner-home"
      className="rounded-2xl border-2 border-teal-600 bg-gradient-to-br from-teal-50/80 via-white to-white p-5 shadow-sm sm:p-6"
    >
      <h2 id="partner-home-title" className="font-display text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
        {headline}
      </h2>
      {first && (
        <p className="mt-1 max-w-xl text-base text-slate-700">
          It takes about a minute. The clinic calls the patient and takes it from there, and you follow it here.
        </p>
      )}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <ProgressLink
          href="/hospital/dashboard/refer"
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-6 text-base font-bold text-white transition hover:bg-teal-800"
        >
          <i aria-hidden className="fa-solid fa-user-plus text-sm" />
          Refer a patient
        </ProgressLink>
        {first ? (
          <ProgressLink href="/hospital/dashboard/refer#qr" className={SECOND}>
            Get your QR poster
          </ProgressLink>
        ) : (
          withClinic > 0 && (
            <ProgressLink href="/hospital/dashboard/referrals?show=with_clinic" className={SECOND}>
              See where they stand
            </ProgressLink>
          )
        )}
      </div>
    </section>
  );
}

const SECOND =
  "inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 text-base font-semibold text-slate-800 transition hover:border-teal-500";
