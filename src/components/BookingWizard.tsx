"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStepScroll } from "@/lib/useStepScroll";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { signInErrorMessage } from "@/lib/networkError";
import { createClient } from "@/lib/supabase/client";
import { PROGRAMME_NEEDS_RECOMMENDATION } from "@/lib/consultationFirst";
import { payForAppointment, preloadRazorpayScript } from "@/lib/razorpay";
import { revealField } from "@/lib/revealField";
import { startCheckoutTimer, type CheckoutOutcome, type CheckoutTimer } from "@/lib/checkoutTiming";
import { NO_INVITE_DELIVERY, patientInviteLine, type InviteDelivery } from "@/lib/calendarInviteOutcome";
import CheckoutProgress, { type CheckoutProgressStage } from "@/components/booking/CheckoutProgress";
import {
  publishBookingPaymentTrouble,
} from "@/lib/bookingPaymentTrouble";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { escapeOffered, type PaymentTryAnswer, type PaymentTryOutcome } from "@/lib/paymentTries";
import PromoCodeField from "@/components/booking/PromoCodeField";
import InviteCodeField from "@/components/booking/InviteCodeField";
import { isWellFormedInviteCode, normalizeInviteCode } from "@/lib/inviteRewards";
import { checkReferralCode, type ReferralCodeCheck } from "@/lib/checkReferralCode";
import { CANCELLATION_FULL_REFUND_HOURS } from "@/lib/pricing";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import PhoneNumberField from "@/components/PhoneNumberField";
import WrongAccountForBooking, {
  type NonPatientRole,
} from "@/components/booking/WrongAccountForBooking";
import AddToCalendarLink from "@/components/booking/AddToCalendarLink";
import PaidSessionsNotice, { usePaidSessions } from "@/components/booking/PaidSessionsNotice";
import WhoIsThisFor, {
  EMPTY_WHO_IS_THIS_FOR,
  type WhoIsThisForState,
} from "@/components/booking/WhoIsThisFor";
import { validateBookingFor, splitBookingNotes } from "@/lib/bookingFor";
import { initialLanguage } from "@/lib/bookingStepOne";
import { DEFAULT_BOOKING_CONFIRMATION_HOURS } from "@/lib/clinicPromises";
import { formatSessionWhen } from "@/lib/sessionWhenLabel";
import { describeSlotForVisitor, slotInZones } from "@/lib/slotZones";
import BookingStepOne from "@/components/booking/BookingStepOne";
import {
  BOOKING_LEAD_TIME_HOURS,
  bookableHoursForDate,
  leadTimeMsFromHours,
  earliestBookableDateKey,
  isDateBookable,
  sameAgainSlot,
  type SlotOpenCheck,
} from "@/lib/bookingSlots";
import { useOpenSlots } from "@/lib/useOpenSlots";
import { DEFAULT_BOOKING_HORIZON_DAYS } from "@/lib/bookingHorizon";
import { debugNow } from "@/lib/debugNow";
import { describeCancellationWindow } from "@/lib/cancellationWindow";
import SpecialtyChip from "@/components/SpecialtyChip";
import ServicePicker from "@/components/booking/ServicePicker";
import ChosenServiceSummary from "@/components/booking/ChosenServiceSummary";
import ConsentTermsDialog from "@/components/booking/ConsentTermsDialog";
import HoldCountdown from "@/components/booking/HoldCountdown";
import AddPhoneAfterBooking from "@/components/booking/AddPhoneAfterBooking";
import BookingLanguageSwitch from "@/components/booking/BookingLanguageSwitch";
import { bookingCopy, effectiveBookingLocale, hindiOffered } from "@/lib/bookingCopy";
import { useBookingLocale } from "@/lib/useBookingLocale";
import { consentCheckboxText } from "@/lib/consentTerms";
import TermsCheckbox, { TERMS_REQUIRED_MESSAGE } from "@/components/legal/TermsCheckbox";
import { signupTermsMetadata } from "@/lib/policyAcceptance";
import { categoryServiceOption, defaultCategoryId, canonicalCategorySearch } from "@/lib/serviceOptions";
import { specialtyLabel } from "@/lib/therapistSpecialties";
import { formatRupees } from "@/lib/formatMoney";
import { usePricing } from "@/components/pricing/PricingProvider";
import { formatPaiseForCountry, type CountryPricing } from "@/lib/countryPricing";
import { wizardSlotParts } from "@/lib/resumeCheckout";
import PasswordInput from "@/components/auth/PasswordInput";
import {
  daysAheadBucket,
  priceBand,
  timeOfDay,
  track,
  trackPurchase,
} from "@/lib/analytics";
import { MAX_NAME_LENGTH } from "@/lib/profileChangeValidation";
import { forgetDraft } from "@/lib/textDrafts";
import { useConfirm } from "@/lib/useConfirm";
import { useRouter } from "@/lib/useRouter";
import {
  forgetBookingDetails,
  readBookingDetails,
  rememberBookingDetails,
} from "@/lib/bookingDetailsMemory";

// The four fields this wizard has always read, plus what the service picker
// shows. Everything after `duration_minutes` is optional because it arrives
// from the page's own isolated, migration-tolerant queries: a database
// without the cover columns must still be bookable, it just looks plainer.
type Category = {
  id: string;
  slug?: string | null;
  title: string;
  price_paise: number;
  duration_minutes: number;
  description?: string | null;
  points?: unknown;
  image_url?: string | null;
  image_focal_x?: number | null;
  image_focal_y?: number | null;
};


function formatInr(paise: number) {
  return `₹${formatRupees(paise)}`;
}

type CheckoutQuoteResponse = {
  listPricePaise: number;
  discountPaise: number;
  payablePaise: number;
  travelFeePaise: number;
  totalPaise: number;
  discountLabel: string | null;
  /** What happens when the patient confirms. Named for the decision rather
   *  than the number, so this component never re-implements the gateway
   *  threshold -- and a named three-way rather than two booleans, which
   *  could contradict each other. */
  settlement: "gateway" | "free" | "pay_later";
  /** Whether paying now is possible at all. A different question: a patient
   *  on terms may still prefer to pay and not owe. */
  canPayNow: boolean;
  /** The country the server priced this for, or null for rupees. Every
   *  figure above is the rupee amount Razorpay takes; this is how they are
   *  printed, so the screen shows what the server charged. */
  pricing?: CountryPricing | null;
  /** Whether this patient is offered the code field: false for a new
   *  patient while an admin keeps promo codes to returning patients. */
  promoCodesEnabled?: boolean;
  /** Whether to offer a friend's invite code (a signed-in new patient while
   *  invites run). */
  inviteCodeOpen?: boolean;
};

type SignupOutcome =
  | { ok: true }
  | { ok: false; message: string; fieldId: string | null };

export default function BookingWizard({
  initialCategories,
  bookingLanguages,
  promoCodesEnabled = false,
  hindiEnabled = false,
  cancellationRefundHours = CANCELLATION_FULL_REFUND_HOURS,
  bookingLeadTimeHours = BOOKING_LEAD_TIME_HOURS,
  bookingHorizonDays = DEFAULT_BOOKING_HORIZON_DAYS,
  paymentTriesBeforeAccess = DEFAULT_ADMIN_SETTINGS.paymentTriesBeforeAccess,
  defaultServiceId,
  inviteDelivery = NO_INVITE_DELIVERY,
  confirmationHours = DEFAULT_BOOKING_CONFIRMATION_HOURS,
  joinWindowMinutes = DEFAULT_ADMIN_SETTINGS.joinWindowMinutes,
}: {
  /** Hours the clinic says it takes to confirm a requested time (see
   *  src/lib/clinicPromises.ts). Quoted on Step 1, Step 3 and the
   *  confirmation, so it is one number from one place. */
  confirmationHours?: number;
  /** `site_settings.join_window_minutes`: how long before the session the
   *  Join button opens on the patient's Home. Quoted on the confirmation. */
  joinWindowMinutes?: number;
  /** Whether a video session here gets a calendar invite (Google configured
   *  and Meet links on), read server-side by readInviteDelivery. The
   *  confirmation promises one only when it is true; absent, it promises
   *  nothing it cannot keep. */
  inviteDelivery?: InviteDelivery;
  initialCategories: Category[];
  // Admin-configured (Feature Control → Booking Languages), never a
  // hardcoded list here -- see lib/adminSettings.ts for the "English"
  // fallback that applies when admin hasn't configured any yet.
  bookingLanguages: string[];
  /** Whether the clinic is running any campaign at all. Off means the field
   *  is not on screen: a code box with nothing behind it teaches every
   *  patient that there is a discount they are missing. */
  promoCodesEnabled?: boolean;
  /** The admin switch for the Hindi wizard (Settings -> Booking rules).
   *  Even when on, Hindi is offered only to a visitor in India
   *  (bookingCopy.ts hindiOffered). Off when unreadable: English only. */
  hindiEnabled?: boolean;
  /** How long before the slot a cancellation still earns a full refund.
   *  An admin setting (Settings -> Booking Rules), and this screen used to
   *  print the constant instead -- so a clinic that changed the window had
   *  the old number quoted back at every patient on the one screen that
   *  reads as a promise. The constant is the default, never the answer. */
  cancellationRefundHours?: number;
  /** How far ahead a session must be booked. An admin setting (Settings ->
   *  Booking Rules) that this screen used to ignore in favour of the
   *  constant, while `/api/appointments/create` read the setting -- so
   *  widening the window offered the patient a slot the route would then
   *  refuse, at the last step of checkout. Same correction, and the same
   *  shape, as `cancellationRefundHours` above. */
  bookingLeadTimeHours?: number;
  /** booking_horizon_days: days after this are greyed out (bookingHorizon.ts). */
  bookingHorizonDays?: number;
  /** `site_settings.payment_tries_before_access`: unsuccessful payment tries
   *  before a new patient's locked account opens (see paymentTries.ts). */
  paymentTriesBeforeAccess?: number;
  /** The service switched on as "Default on booking" (Catalog -> Conditions):
   *  its id, `null` when none is, `undefined` when it could not be read. */
  defaultServiceId?: string | null;
}) {
  const refundWindowHours = cancellationRefundHours;
  const leadTimeMs = leadTimeMsFromHours(bookingLeadTimeHours);
  const searchParams = useSearchParams();
  // A friend's invite link (/book?invite=CODE, from their dashboard's
  // "Copy invite link"). Offered, already filled in, on the pay step; never
  // applied without the patient's tap. Only a well-formed code is carried.
  const [inviteFromLink] = useState(() => {
    const raw = normalizeInviteCode(searchParams.get("invite"));
    return isWellFormedInviteCode(raw) ? raw : "";
  });
  const [step, setStep] = useState(1);
  // Step 1's Continue is asking the server whether the time clashes.
  const [slotChecking, setSlotChecking] = useState(false);
  // Each step starts at its top, not where the last one's button was.
  const wizardRootRef = useRef<HTMLDivElement>(null);
  useStepScroll(step, wizardRootRef);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [signedInRole, setSignedInRole] = useState<NonPatientRole | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  // Asked before they pay again: sessions already paid for and not booked.
  const paidSessions = usePaidSessions(isLoggedIn && !signedInRole);
  const [loading, setLoading] = useState(false);
  // Which stage of the Pay tap is running, for the progress overlay. Only
  // drawn while `loading`, so every path that clears loading clears it too.
  const [payStage, setPayStage] = useState<CheckoutProgressStage | null>(null);
  const [payIncludesAccount, setPayIncludesAccount] = useState(false);
  // The account a self-signup patient is making, started when they leave
  // Step 2 rather than when they tap Pay -- see beginSignup.
  const signupRef = useRef<Promise<SignupOutcome> | null>(null);
  // An account this wizard made for a booking nobody has paid for yet. Its
  // details stay editable on Step 2 until payment (owner's decision, Dec
  // 2026): before, a typo made in Step 2 was fixed the moment the account was
  // created, and Back or a refresh showed "Booking as ..." with nothing to
  // change. The server re-checks all of this (/api/patient/booking-account).
  const [bookingAccountEditable, setBookingAccountEditable] = useState(false);
  // What the account holds now, so Continue only saves when something changed.
  const savedDetailsRef = useRef<{ fullName: string; email: string; phone: string } | null>(null);
  const [startingOver, setStartingOver] = useState(false);
  const { confirm: confirmStartOver, dialog: startOverDialog } = useConfirm();
  const [signupPending, setSignupPending] = useState(false);
  // True while a Pay tap is being handled, so a background signup that fails
  // does not also bounce the screen: the tap reports it itself.
  const payingRef = useRef(false);
  const timerRef = useRef<CheckoutTimer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  // When this visit's Pay made the booking: its time is held for
  // BOOKING_HOLD_MINUTES from then (openHours.ts), and the screen says so.
  const [heldAtMs, setHeldAtMs] = useState<number | null>(null);
  // The patient's own waiting draft, which must not close its own hour on
  // the picker (open-hours `exclude`).
  const [ownDraftId, setOwnDraftId] = useState<string | null>(() => searchParams.get("replaces") ?? searchParams.get("resume"));
  // Unsuccessful payment tries in this visit. The account's own count -- the
  // one that unlocks it -- is kept by /api/patient/payment-try.
  const [failedAttempts, setFailedAttempts] = useState(0);
  // Whether this account can open its dashboard. A new patient's cannot
  // until a payment lands or their tries run out; `justUnlocked` is the try
  // that opened it, which is when the wizard sends them there to pay.
  const [accountUnlocked, setAccountUnlocked] = useState(false);
  const [justUnlocked, setJustUnlocked] = useState(false);
  const escapeOpen = escapeOffered({
    unlocked: accountUnlocked,
    justUnlocked,
    failuresThisVisit: failedAttempts,
    limit: paymentTriesBeforeAccess,
  });
  // The unpaid draft a Back from the payment step left behind, so the next
  // booking replaces it rather than leaving a second unpaid session behind.
  // Seeded from `?replaces=` when the finish-booking screen sends a locked
  // patient here to pick another time for the draft they left unpaid.
  const replacedDraftRef = useRef<string | null>(searchParams.get("replaces"));
  // `?resume=<id>`: Pay on an unpaid session sends the patient here, to this
  // same Step 3, rather than opening Razorpay from the dashboard card with no
  // code field and no breakdown (src/lib/resumeCheckout.ts). Loaded once the
  // sign-in check has finished; until then the wizard shows its loading
  // state rather than flashing Step 1.
  const resumeIdParam = searchParams.get("resume");
  const [resuming, setResuming] = useState(Boolean(resumeIdParam));
  // The booking's own slot, shown on Step 3 instead of the picker's: the
  // picker only holds whole hours in this browser's zone, and the summary
  // must describe the session being paid for exactly.
  const [resumedSlotIso, setResumedSlotIso] = useState<string | null>(null);
  // The code the failed attempt had applied, handed to the code field so it
  // is re-checked and shown -- applied again, or the reason it no longer is.
  const [resumedPromoCode, setResumedPromoCode] = useState<string | null>(null);
  // Said above Step 1 when the resumed booking's time has gone, or instead of
  // the wizard when it cannot be finished here at all.
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [resumeBlocked, setResumeBlocked] = useState<{ message: string; signIn: boolean } | null>(
    null
  );
  // The code the patient applied, if any. Held as a string and sent to
  // checkout as one -- the amount it is worth is never in this component.
  const [promoCode, setPromoCode] = useState<string | null>(null);
  // What the server says this booking costs, including every discount the
  // browser cannot see -- a first-session offer, an invite half. The button
  // reads from this rather than from the category price, because printing
  // one figure and opening Razorpay at another is the bug this replaced.
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null);
  // Prices in the visitor's currency. Before a quote, the catalog price is
  // formatted on this device; once the server has quoted, its own country
  // row formats every figure -- the screen never prints a price the server
  // did not charge.
  const { formatList, country: visitorCountry, ready: visitorCountryKnown } = usePricing();
  const quotePricing = quote?.pricing ?? null;
  const quoteMoney = (paise: number) =>
    quotePricing ? formatPaiseForCountry(paise, quotePricing) : `${formatInr(paise)} INR`;
  const quoteMoneyShort = (paise: number) =>
    quotePricing ? formatPaiseForCountry(paise, quotePricing) : formatInr(paise);
  const listMoney = (paise: number) => {
    const shown = formatList(paise);
    return shown.startsWith("₹") ? `${shown} INR` : shown;
  };
  // Which ending the confirmation screen describes. A booking settled later
  // is not a completed payment, and a screen that reads as one would be
  // telling somebody they did something they did not do.
  const [paidLater, setPaidLater] = useState(false);
  // Confirmed with nothing to pay: a discount covered it in full. The
  // confirmation must not say a payment went through when none was taken.
  const [coveredInFull, setCoveredInFull] = useState(false);
  // The browser's Back button walks the wizard's steps instead of leaving the
  // page: Back from step 2 used to leave /book and lose the chosen slot and the
  // typed details. Moving forward adds a history entry; Back (or Forward)
  // shows that entry's step with the answers still in memory. Not while a
  // payment is being taken, and not once the booking is done.
  const stepSeenRef = useRef(1);
  const popBlockedRef = useRef(false);
  const poppedRef = useRef(false);
  useEffect(() => {
    if (stepSeenRef.current !== step) {
      if (step > stepSeenRef.current && !poppedRef.current) {
        try {
          window.history.pushState({ bookingStep: step }, "");
        } catch {
          // History unavailable: Back simply leaves, as it always did.
        }
      }
      stepSeenRef.current = step;
      poppedRef.current = false;
    }
  }, [step]);
  useEffect(() => {
    popBlockedRef.current = done || loading;
  }, [done, loading]);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (popBlockedRef.current) return;
      const target = typeof e.state?.bookingStep === "number" ? e.state.bookingStep : 1;
      if (target === stepSeenRef.current) return;
      poppedRef.current = true;
      setStep(target);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // The clinic approves each pay-later booking before confirming it.
  const [awaitingPayLaterApproval, setAwaitingPayLaterApproval] = useState(false);
  // What the pay-later confirmation actually wrote. Kept because this is the
  // one checkout ending in the app that never showed the patient a figure:
  // the session is booked, a discount may have come off, and the amount
  // frozen onto the row is the thing they will be asked for later. It comes
  // from the route's own response rather than from `quote`, which is a read
  // that could have moved between the tap and the write.
  const [owedLater, setOwedLater] = useState<{
    amountDuePaise: number;
    discountPaise: number;
    discountLabel: string | null;
  } | null>(null);
  const [quoting, setQuoting] = useState(false);
  // The quote request currently in flight, if any. It exists so a tap on the
  // pay button can *wait* for the figure instead of being refused while it
  // loads: this screen used to disable its own primary control for the length
  // of a round trip, which reads as a dead button rather than as a wait --
  // the patient taps, nothing happens, and they tap again. Nothing here is
  // authoritative (create-order re-resolves every figure under a row lock),
  // so the only thing the wait buys is that the branch taken -- pay, confirm
  // free, confirm on terms -- is decided on the answer that is about to
  // arrive rather than on the one it replaces.
  const quoteInFlight = useRef<Promise<CheckoutQuoteResponse | null> | null>(null);
  // Bumped by every quote request (refreshQuote) and whenever a newer answer
  // lands from somewhere else (the quote that rides back on the create
  // response). A quote request started before the latest bump must not paint
  // over it when it finishes late -- the first tap no longer waits for it.
  const quoteGeneration = useRef(0);

  /** The quote to act on: whatever is in flight, else what is on screen.
   *
   *  A loop rather than a single await, because applying a promo code starts
   *  a second quote while the first is still open -- awaiting only the first
   *  would act on the figure that is about to be replaced, which is the exact
   *  thing blocking the button was for. A failed quote leaves the previous
   *  answer standing, same rule as `refreshQuote` itself. */
  async function settledQuote(): Promise<CheckoutQuoteResponse | null> {
    let latest = quote;
    while (quoteInFlight.current) {
      const result = await quoteInFlight.current;
      if (result) latest = result;
    }
    return latest;
  }

  // Lazy initializer, not a bare Date.now() in the render body -- same
  // one-time-"now" pattern already used elsewhere in this codebase (see
  // ProfileSessionList) for grey-out logic that only needs to be roughly
  // fresh, not tick-perfect. Reads the QA debug tool's simulated clock
  // (Feature 44) when set, real time otherwise.
  const [nowMs] = useState(() => debugNow());

  // Step 1's automatic preselection. Computed in lazy initializers rather
  // than an effect, which is safe *specifically* because Step 1's markup
  // never appears in the server HTML: the `checkingAuth` branch below
  // renders "Loading..." on both server and first client render, so
  // hydration compares two identical trees and these clock-derived values
  // only reach the DOM afterwards, from the client's own clock. That
  // matters more than usual here -- /book is ISR-cached (revalidate = 300),
  // so a server-rendered date could be up to five minutes stale and would
  // mismatch on hydration if it were ever emitted.
  const [timezone, setTimezone] = useState("");
  // ?again=<last slot> (Home's "Same day and time"): the same weekday and
  // hour as last time, next time it clears the lead time, already chosen.
  // The roster check below clears the hour if nobody can take it, and the
  // patient picks another -- never a silent booking at a closed hour.
  // Home's "Same day and time" asks for the pay screen (`go=pay`).
  const goPay = searchParams.get("go") === "pay" && searchParams.get("again") !== null;
  const [sameAgain] = useState(() => {
    const again = searchParams.get("again");
    return again ? sameAgainSlot(Date.parse(again), nowMs, leadTimeMsFromHours(bookingLeadTimeHours)) : null;
  });
  const [bookDate, setBookDate] = useState(
    () => sameAgain?.dateKey ?? earliestBookableDateKey(nowMs, leadTimeMsFromHours(bookingLeadTimeHours)) ?? ""
  );
  // The date opens preselected (a starting point on a calendar the patient
  // can see); the hour does not. A lit Continue before a time has been chosen
  // let patients move on without ever reading it, so the hour waits to be
  // tapped. Likewise the language, unless there is only one to choose.
  const [bookHour, setBookHour] = useState<number | "">(() => sameAgain?.hour ?? "");
  // Which hours a therapist can actually take (openHours.ts). Declared after
  // the category below; see `useOpenSlots` further down.
  // "Same day and time" also carries the language of the last session
  // (`lang=`), kept only while the clinic still offers it.
  const [language, setLanguage] = useState(() => {
    const carried = sameAgain ? searchParams.get("lang") : null;
    return carried && bookingLanguages.includes(carried) ? carried : initialLanguage(bookingLanguages);
  });

  // Tracks which of the three are still our automatic pick. Each flips
  // false the moment the patient chooses for themselves, so the "we picked
  // this for you" animation plays once and never re-fires on their input.
  const [autoPicked, setAutoPicked] = useState(() => ({
    date: !sameAgain,
    language: bookingLanguages.length === 1,
  }));

  const slotDateTime =
    bookDate && bookHour !== "" ? `${bookDate}T${String(bookHour).padStart(2, "0")}:00` : "";
  // What cancelling this slot will cost, judged against the same `nowMs` the
  // picker used. Sharing that clock is not tidiness: the lead time and the
  // refund window are measured from the same instant, so reading Date.now()
  // here would let the screen offer a slot as bookable and describe its
  // cancellation terms against a different "now" -- and it is what keeps the
  // debug bar's simulate-time box working on this line as well as on the
  // calendar.
  const cancellationWindow = describeCancellationWindow({
    slotMs: resumedSlotIso
      ? new Date(resumedSlotIso).getTime()
      : slotDateTime
        ? new Date(slotDateTime).getTime()
        : null,
    refundWindowHours,
    nowMs,
  });
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  // Who the session is for, and the family member's details when it is not
  // the patient. Sent as a small object the server validates and writes into
  // the booking's notes (src/lib/bookingFor.ts).
  const [whoFor, setWhoFor] = useState<WhoIsThisForState>(EMPTY_WHO_IS_THIS_FOR);
  // A new patient who left the phone for later is asked once more on the
  // confirmation (AddPhoneAfterBooking).
  const [askPhoneAfter, setAskPhoneAfter] = useState(false);
  // The wizard's own words in English or Hindi (bookingCopy.ts). Legal text,
  // service names and server messages stay English.
  const [chosenLocale, setLocale] = useBookingLocale();
  const offerHindi = hindiOffered({
    enabled: hindiEnabled,
    country: visitorCountry,
    countryKnown: visitorCountryKnown,
  });
  const locale = effectiveBookingLocale(chosenLocale, offerHindi);
  const t = bookingCopy(locale);
  const [referralCode, setReferralCode] = useState("");
  const [referralCheck, setReferralCheck] = useState<ReferralCodeCheck>({
    status: "idle",
  });
  const [categories] = useState<Category[]>(initialCategories);
  // A "Book X" link from the Conditions page is a choice somebody already
  // made, so it wins. Otherwise this opens on the service the admin switched
  // on as "Default on booking", so a visitor who tapped a plain "Book"
  // button meets a bookable session rather than an unanswered control.
  //
  // Never the first category in the list: since each one carries its own
  // price, picking whichever happens to sort first would book and charge
  // somebody for a concern nobody chose. `defaultCategoryId` holds the rule,
  // with its own tests.
  const [categoryId, setCategoryId] = useState(() =>
    defaultCategoryId(initialCategories, searchParams.get("category"), defaultServiceId)
  );

  // An old id link (`?category=<uuid>`) shows its readable slug in the
  // address bar, so the link a patient copies from here is the readable one.
  // Display only: the id form keeps working (serviceOptions.ts).
  useEffect(() => {
    const next = canonicalCategorySearch(window.location.search, initialCategories);
    if (next) window.history.replaceState(window.history.state, "", `${window.location.pathname}${next}${window.location.hash}`);
    // Once, on arrival: the rows do not change under an open wizard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [notes, setNotes] = useState("");
  const [consent, setConsent] = useState(false);
  // The telehealth consent already on file for this service at today's
  // terms (policyAcceptance.ts consentOnFile): asked once per service, not
  // on every booking. Keyed by the service it was read for, so a change of
  // service asks again until its own answer arrives.
  const [consentOnFileFor, setConsentOnFileFor] = useState<string | null>(null);
  const consentOnFile = consentOnFileFor !== null && consentOnFileFor === categoryId;
  useEffect(() => {
    if (!isLoggedIn || !categoryId) return;
    let cancelled = false;
    fetch(`/api/appointments/consent-on-file?categoryId=${encodeURIComponent(categoryId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { onFile?: boolean } | null) => {
        if (!cancelled && body?.onFile === true) setConsentOnFileFor(categoryId);
      })
      // Could not check: the box is asked, as it always was.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, categoryId]);
  // A new patient's agreement to the Terms and Privacy policy, sent with the
  // signup (signupTermsMetadata) so the database records it.
  const [termsAgreed, setTermsAgreed] = useState(false);
  // The terms behind the consent checkbox, readable before it is ticked.
  const [consentTermsOpen, setConsentTermsOpen] = useState(false);

  // Funnel analytics. Every call is fire-and-forget (see src/lib/analytics.ts)
  // and carries buckets and opaque ids only -- no name, contact, address,
  // condition, exact time or promo code.
  const stepRef = useRef(1);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => {
    track("booking_start", { visit_mode: "video", 
      entry_source: document.referrer ? "referral" : "direct",
      service_preselected: Boolean(searchParams.get("category")),
    });
    // The last step reached, for the funnel's drop-off, when the tab is left.
    const onHide = () => track("booking_exit", { visit_mode: "video", last_step: stepRef.current });
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    track("booking_step_view", { visit_mode: "video", step_name: ["service", "details", "payment"][step - 1], step_index: step });
  }, [step]);
  useEffect(() => {
    if (categoryId) track("service_selected", {
        visit_mode: "video",
        service_id: String(categoryId),
        service_name: initialCategories.find((c) => c.id === categoryId)?.title,
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryId]);
  useEffect(() => {
    if (!bookDate || bookHour === "") return;
    const days = Math.round((Date.parse(`${bookDate}T00:00:00Z`) - Date.now()) / 86_400_000);
    track("slot_picked", { visit_mode: "video", days_ahead_bucket: daysAheadBucket(days), time_of_day: timeOfDay(bookHour) });
  }, [bookDate, bookHour]);
  useEffect(() => {
    if (error) track("booking_error", { visit_mode: "video", step });
    // Only a new message is an event; a step change is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  const [previousTherapists, setPreviousTherapists] = useState<
    { id: string; full_name: string; specialization?: string | null }[]
  >([]);
  const [preferredTherapistId, setPreferredTherapistId] = useState("");

  // ?therapist= carries a specialist across from their profile on /team, so
  // "Book with Dr. X" books with Dr. X rather than dropping the visitor into
  // a generic wizard that has forgotten who they were reading about. It is a
  // *request*, not an assignment: it lands in preferred_therapist_id, which
  // preselects that therapist in the admin's assign form and marks them
  // "(requested)" -- the admin still decides, because only they can see
  // whether that therapist is actually free for the chosen slot.
  //
  // Resolved client-side against public_therapist_profiles, on the same
  // query-param-is-client-only basis as ?category= and ?package= above: the
  // page is ISR-cached, so nothing therapist-specific can be resolved
  // server-side. That view already hides suspended, unapproved and
  // team-hidden therapists, so a stale or hand-typed link simply resolves to
  // nothing and the booking carries on with no request attached.
  const therapistIdParam = searchParams.get("therapist");
  const [requestedTherapist, setRequestedTherapist] = useState<{
    id: string;
    full_name: string | null;
    credentials: string | null;
    specialization: string | null;
  } | null>(null);

  // /book sells one session. It used to sell multi-session programmes too,
  // via ?package=<id>, which meant the amount of treatment someone bought
  // was decided by a price list before any clinician had seen them.
  //
  // The parameter is still read, and still recognised, because links to it
  // outlive the feature -- an old email, a bookmark, a printed card. A
  // wizard that silently ignored it would quietly sell a single session to
  // someone who came here to buy six, which is a worse outcome than saying
  // what changed.
  const packageIdParam = searchParams.get("package");

  const supabase = createClient();
  // The roster's open hours for this service. Until they arrive -- or when
  // they could not be read -- every hour is offered, as before, and the
  // booking route re-checks the one the patient picks.
  const { isOpen: isSlotOpen, checked: openHoursChecked, loading: openHoursLoading } = useOpenSlots(
    nowMs,
    categoryId || null,
    { horizonDays: bookingHorizonDays, excludeAppointmentId: ownDraftId ?? undefined }
  );
  // Once the open hours are known, an automatically chosen date nobody can
  // take moves to the first one somebody can, and a chosen hour that is no
  // longer open is cleared rather than kept. A date the patient picked
  // themselves is left alone: the calendar now shows it greyed out.
  const [appliedOpenHours, setAppliedOpenHours] = useState<SlotOpenCheck>(null);
  if (isSlotOpen !== appliedOpenHours) {
    // Wrapped: the value is itself a function, and a bare function passed
    // to a state setter is run as an updater -- React would store its
    // boolean result, the comparison above would never match, and the
    // component would re-render until React gave up.
    setAppliedOpenHours(() => isSlotOpen);
    if (isSlotOpen) {
      const lead = leadTimeMsFromHours(bookingLeadTimeHours);
      if (autoPicked.date && bookDate && !isDateBookable(bookDate, nowMs, lead, isSlotOpen)) {
        setBookDate(earliestBookableDateKey(nowMs, lead, isSlotOpen) ?? "");
        setBookHour("");
      } else if (bookHour !== "" && bookDate && !bookableHoursForDate(bookDate, nowMs, lead, isSlotOpen).includes(bookHour)) {
        setBookHour("");
      }
    }
  }
  const selectedCategory = categories.find((c) => c.id === categoryId);
  // Mapped once rather than per render of the picker: the rows never change
  // after mount (`categories` is set from props and never refetched), and
  // the dialog re-renders on every tap inside it.
  const serviceOptions = useMemo(
    () => categories.map((c) => categoryServiceOption(c)),
    [categories]
  );
  // The same row the picker is showing, so Step 2's statement of it cannot
  // describe the choice differently from the control that made it.
  const selectedOption = serviceOptions.find((o) => o.id === categoryId) ?? null;

  // The payment screen's slowest tap used to be the first one: checkout.js was
  // only fetched once Pay was pressed. Fetching it while the patient is still
  // choosing a slot and typing their details makes that tap just the order
  // call.
  useEffect(() => {
    preloadRazorpayScript();
  }, []);

  // Tells the page-level exit link whether to show. See bookingPaymentTrouble.
  useEffect(() => {
    publishBookingPaymentTrouble({
      onPaymentStep: step === 3 && !done,
      escapeOpen,
      done,
    });
    return () => publishBookingPaymentTrouble({ onPaymentStep: false, escapeOpen: false });
  }, [step, done, escapeOpen]);

  useEffect(() => {
    // Reads the browser's detected timezone, which is only known once
    // mounted on the client - there's no way to get this during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);

    supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (data.user) {
          setIsLoggedIn(true);
          const { data: profile } = await supabase
            .from("profiles")
            .select("full_name, email, phone, role, approved")
            .eq("id", data.user.id)
            .single();
          if (profile) {
            setAccountUnlocked(profile.approved === true);
            setFullName(profile.full_name);
            setEmail(profile.email);
            if (profile.phone) setPhone(profile.phone);
            const editable =
              profile.approved !== true &&
              (profile.role ?? "patient") === "patient" &&
              data.user.user_metadata?.signup_source === "booking";
            setBookingAccountEditable(editable);
            savedDetailsRef.current = {
              fullName: profile.full_name ?? "",
              email: profile.email ?? "",
              phone: profile.phone ?? "",
            };
            // A session belongs to exactly one role (profiles.id is the auth
            // user's id and role is a single column), so a therapist,
            // hospital or admin signed in here cannot also be the patient
            // this booking is for. Recorded so the wizard can say so rather
            // than book them as their own patient -- see the gate below.
            if (profile.role && profile.role !== "patient") {
              setSignedInRole(profile.role as NonPatientRole);
            }
          }
          // Best-effort "book with the same therapist again" - a fresh
          // account or a fetch failure just means the option doesn't show.
          fetch("/api/patient/previous-therapists")
            .then((res) => (res.ok ? res.json() : { therapists: [] }))
            .then((data) => setPreviousTherapists(data.therapists ?? []))
            .catch(() => {});
        }
      })
      .catch(() => {
        // Not logged in / session check failed - proceed as a guest booking.
      })
      .finally(() => {
        // Signed out: what this visitor typed before a refresh comes back
        // (never the password -- bookingDetailsMemory.ts).
        const remembered = readBookingDetails();
        if (remembered) {
          setFullName((v) => v || remembered.fullName);
          setEmail((v) => v || remembered.email);
          setPhone((v) => v || remembered.phone);
          setReferralCode((v) => v || remembered.referralCode);
        }
        setCheckingAuth(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A confirmed booking makes every dashboard screen the browser already
  // holds out of date. The dashboards' nav links are prefetched in full and
  // kept for minutes (DashboardShell, `inApp`), and booking goes through API
  // routes that never touch that cache -- so "Go to Dashboard" opened Home as
  // it was before the booking, and the patient had to find Refresh to see
  // the session they had just paid for. A refresh clears the cache, so the
  // next screen they open is fetched as it is now.
  const router = useRouter();
  useEffect(() => {
    if (done) router.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  // Signed out: keep what is typed on Step 2 for this tab, so a refresh
  // brings it back (bookingDetailsMemory.ts). Signed in, the account holds it.
  useEffect(() => {
    if (checkingAuth || isLoggedIn || done) return;
    rememberBookingDetails({ fullName, email, phone, referralCode });
  }, [checkingAuth, isLoggedIn, done, fullName, email, phone, referralCode]);

  useEffect(() => {
    if (!therapistIdParam) return;
    let cancelled = false;
    supabase
      .from("public_therapist_profiles")
      .select("id, full_name, credentials, specialization")
      .eq("id", therapistIdParam)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setRequestedTherapist(data);
        setPreferredTherapistId(data.id);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [therapistIdParam]);

  function handleDateChange(nextDate: string) {
    setBookDate(nextDate);
    setError(null);
    // The previously-picked hour is kept only if the new date still offers
    // it; otherwise it is cleared and the patient picks again. Never
    // replaced by the day's earliest slot - a time the patient did not choose
    // is not one they read.
    setBookHour((current) =>
      current !== "" && bookableHoursForDate(nextDate, nowMs, leadTimeMs, isSlotOpen).includes(current)
        ? current
        : ""
    );
    setAutoPicked((prev) => ({ ...prev, date: false }));
  }

  function handleHourChange(nextHour: number) {
    setBookHour(nextHour);
    setError(null);
  }

  function handleLanguageChange(nextLanguage: string) {
    setLanguage(nextLanguage);
    setError(null);
    setAutoPicked((prev) => ({ ...prev, language: false }));
  }

  function handleCategoryChange(nextCategoryId: string) {
    setCategoryId(nextCategoryId);
    setError(null);
  }

  function goToStep2() {
    setError(null);
    // Checked first because it is the first thing on the screen now. The
    // Continue button is only offered once everything here is answered, so
    // this is the belt to that braces -- the same shape the date and hour
    // checks below have always had.
    if (!categoryId) {
      setError("Please choose what you'd like help with.");
      return;
    }
    if (!bookDate || bookHour === "") {
      setError("Please pick a date and a time.");
      return;
    }
    // Unchanged rule, now sourced from the same constant the picker filters
    // on, so the calendar can't offer a slot this check would reject.
    if (new Date(slotDateTime).getTime() < nowMs + leadTimeMs) {
      setError(
        `Please choose a time at least ${bookingLeadTimeHours} hour${
          bookingLeadTimeHours === 1 ? "" : "s"
        } from now.`
      );
      return;
    }
    if (!language) {
      setError("Please pick a language for your session.");
      return;
    }
    // A signed-in patient is told now, on the step where the time is chosen,
    // if it clashes with a session they already have -- not on the last step
    // after filling in every detail. Create checks again; so does the
    // database.
    void (async () => {
      if (isLoggedIn) {
        const clash = await checkOwnSlot();
        if (clash) {
          setError(clash);
          return;
        }
        // From Home's "Same day and time" (`go=pay`) nothing on Step 2
        // needs an answer from a signed-in patient whose consent is on file
        // for this service: straight to the pay screen, whose Back opens
        // Step 2 for a note or a booking for someone else. A plain "Continue
        // to your details" still shows the details, as its label says.
        if (goPay && consentOnFile && whoFor.who === "me") {
          enterStep3();
          return;
        }
      }
      setStep(2);
    })();
  }

  /** The clash message when this time overlaps one of the signed-in
   *  patient's own sessions; null when it does not, or when the check could
   *  not be made (create checks again before anything is booked). */
  async function checkOwnSlot(): Promise<string | null> {
    if (!slotDateTime) return null;
    setSlotChecking(true);
    try {
      const res = await fetch("/api/appointments/check-slot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slotTime: new Date(slotDateTime).toISOString(),
          categoryId,
          replacesAppointmentId: replacedDraftRef.current,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as { conflict?: boolean; error?: string };
      return data.conflict ? data.error ?? "You already have a session scheduled around this time." : null;
    } catch {
      return null;
    } finally {
      setSlotChecking(false);
    }
  }

  /** A failed rule, said once and shown where it is: the message at the top
   *  of the card, and the page taken to the field that needs attention. */
  function failField(message: string, fieldId: string) {
    setError(message);
    requestAnimationFrame(() => revealField(fieldId));
  }

  /**
   * Creates the self-signup patient's account in the background, the moment
   * they leave Step 2 -- not when they tap Pay.
   *
   * Signing up was the first and slowest thing the Pay tap did for a new
   * patient, and it needs nothing Step 3 adds: every field it sends was just
   * validated on Step 2. Started here, it runs while the patient reads the
   * price, so by the time they tap it is usually finished. The tap awaits the
   * same promise, so a slow one is still waited for rather than raced.
   *
   * While it runs the Step 2 fields are locked (a Back-and-edit would
   * otherwise make a second account); once it succeeds the wizard is simply
   * signed in, and Step 2 shows "Booking as ..." like any returning patient.
   * A failure -- an email already registered -- sends the patient back to
   * Step 2 with the field that caused it, unless a Pay tap is handling it.
   */
  function beginSignup(): Promise<SignupOutcome> {
    if (signupRef.current) return signupRef.current;
    setSignupPending(true);
    const run = (async (): Promise<SignupOutcome> => {
      try {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              role: "patient",
              full_name: fullName,
              phone,
              referral_code: referralCode.trim() || undefined,
              // Marks the account as made by a booking wizard: locked until
              // it pays or runs out of tries, and deleted if it does
              // neither (see purge_abandoned_booking_accounts).
              signup_source: "booking",
              ...signupTermsMetadata(),
            },
          },
        });
        if (signUpError && /already registered|already exists/i.test(signUpError.message)) {
          // Somebody coming back to finish a booking they started: the
          // email and password they just typed are their own, so sign them
          // in with them rather than refusing the address. A wrong password
          // still reads as the address being taken.
          const { data: signedIn, error: signInError } = await supabase.auth.signInWithPassword({
            email,
            password,
          });
          if (!signInError && signedIn.session) return { ok: true };
          // No answer is not a wrong password.
          if (signInError && (!signInError.status || signInError.status >= 500)) {
            return { ok: false, message: signInErrorMessage(signInError), fieldId: null };
          }
          return {
            ok: false,
            message:
              "This email already has an account. Sign in with it to book, or use a different email.",
            fieldId: "bw-email",
          };
        }
        if (signUpError) {
          const message = signInErrorMessage(signUpError);
          return {
            ok: false,
            message,
            fieldId: /email|registered|already/i.test(message)
              ? "bw-email"
              : /password/i.test(message)
                ? "bw-password"
                : null,
          };
        }
        // A signup with no session means the Supabase project has email
        // confirmation on, which this app does not use -- booking is gated
        // by payment and the admin's approval, never by an inbox round trip.
        // It is a misconfiguration rather than a step, so it reads as a
        // failure here instead of sending the patient away mid-booking.
        if (!data.session || !data.user) {
          console.error(
            "Booking signup returned no session -- turn OFF Confirm email in Supabase Auth settings."
          );
          return {
            ok: false,
            message:
              "Your account was created but we couldn't sign you in to finish this booking. Please sign in and try again.",
            fieldId: null,
          };
        }
        return { ok: true };
      } catch {
        return {
          ok: false,
          message: "Could not reach the server. Please check your connection and try again.",
          fieldId: null,
        };
      }
    })();
    signupRef.current = run;
    void run.then((outcome) => {
      setSignupPending(false);
      if (outcome.ok) {
        setIsLoggedIn(true);
        // Made by this wizard and not paid for: still correctable on Step 2.
        setBookingAccountEditable(true);
        savedDetailsRef.current = { fullName: fullName.trim(), email: email.trim().toLowerCase(), phone: phone.trim() };
        forgetBookingDetails();
        // The price on screen was the anonymous one ("a new patient"); now
        // there is an account, quote for it, so the Pay button already reads
        // the figure the order will charge.
        void refreshQuote(null, promoCode);
        return;
      }
      // Cleared so a corrected form can try again.
      signupRef.current = null;
      if (!payingRef.current) showSignupFailure(outcome);
    });
    return run;
  }

  function showSignupFailure(outcome: Extract<SignupOutcome, { ok: false }>) {
    setStep(2);
    if (outcome.fieldId) failField(outcome.message, outcome.fieldId);
    else setError(outcome.message);
  }

  function goToStep3() {
    setError(null);
    if (!isLoggedIn || bookingAccountEditable) {
      if (!fullName.trim()) {
        failField("Please enter your full name.", "bw-fullname");
        return;
      }
      if (!email) {
        failField("Please enter your email address.", "bw-email");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        failField("Please enter a valid email address.", "bw-email");
        return;
      }
      // Optional before paying (owner's decision, Dec 2026): asked again on
      // the confirmation. A number that is typed must still be valid.
      if (phone.trim() && !isValidStoredPhone(phone)) {
        failField("Please enter a valid phone number, or leave it for later.", "bw-phone");
        return;
      }
    }
    if (!isLoggedIn) {
      if (password.length < 6) {
        failField("Please choose a password of at least 6 characters.", "bw-password");
        return;
      }
      if (referralCheck.status === "invalid") {
        failField(
          "That referral code isn't recognized. Please double-check it or clear the field to continue without one.",
          "bw-referral"
        );
        return;
      }
    }
    if (!categoryId) {
      setError("Please select what you'd like help with.");
      return;
    }
    if (whoFor.who === "family") {
      const checked = validateBookingFor(whoFor);
      if (!checked.ok) {
        failField(checked.error, /guardian/.test(checked.error) ? "bw-for-guardian" : "bw-for-name");
        return;
      }
    }
    if (!consent && !consentOnFile) {
      failField("Please agree to the telehealth consent terms to continue.", "bw-consent");
      return;
    }
    if (!isLoggedIn && !termsAgreed) {
      failField(TERMS_REQUIRED_MESSAGE, "bw-terms");
      return;
    }
    if (isLoggedIn) {
      void (async () => {
        if (bookingAccountEditable && !(await saveBookingDetails())) return;
        const clash = await checkOwnSlot();
        if (clash) {
          setStep(1);
          setError(clash);
          return;
        }
        enterStep3();
      })();
      return;
    }
    enterStep3();
  }

  /**
   * Saves a correction to the account this wizard made, when there is one.
   * True when there was nothing to save or it saved; false after saying why.
   */
  async function saveBookingDetails(): Promise<boolean> {
    const next = { fullName: fullName.trim(), email: email.trim().toLowerCase(), phone: phone.trim() };
    const saved = savedDetailsRef.current;
    if (saved && saved.fullName === next.fullName && saved.email.toLowerCase() === next.email && saved.phone === next.phone) {
      return true;
    }
    setSlotChecking(true);
    try {
      const res = await fetch("/api/patient/booking-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update", ...next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; field?: string };
      if (res.status === 403) {
        // Paid in the meantime (another tab): the details are the Profile's now.
        setBookingAccountEditable(false);
        setError(data.error ?? "Your details now change from your Profile.");
        return false;
      }
      if (!res.ok) {
        const fieldId =
          data.field === "email" ? "bw-email" : data.field === "phone" ? "bw-phone" : data.field === "fullName" ? "bw-fullname" : null;
        const message = data.error ?? "We couldn't save your details. Please try again.";
        if (fieldId) failField(message, fieldId);
        else setError(message);
        return false;
      }
      savedDetailsRef.current = next;
      setEmail(next.email);
      return true;
    } catch {
      setError("Could not reach the server. Please check your connection and try again.");
      return false;
    } finally {
      setSlotChecking(false);
    }
  }

  /**
   * "Start over": everything typed is cleared, and an account this wizard
   * made for an unpaid booking is removed, so its email can be used again.
   * The chosen service and time stay -- they were not the mistake.
   */
  async function startOver() {
    const ok = await confirmStartOver(
      bookingAccountEditable
        ? "Clear your details and start again? The account made for this unpaid booking is removed, so you can use the same email again."
        : "Clear your details and start again?",
      { confirmLabel: "Start over", cancelLabel: "Keep my details" }
    );
    if (!ok) return;
    setError(null);
    if (bookingAccountEditable) {
      setStartingOver(true);
      try {
        const res = await fetch("/api/patient/booking-account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "discard" }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setError(data.error ?? "We couldn't clear that booking just now. Please try again.");
          return;
        }
        // Local only: the account is already gone, so there is no server
        // session left to revoke (a global sign-out answers 403).
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      } catch {
        setError("Could not reach the server. Please check your connection and try again.");
        return;
      } finally {
        setStartingOver(false);
      }
      setIsLoggedIn(false);
      setBookingAccountEditable(false);
      setAccountUnlocked(false);
      savedDetailsRef.current = null;
      signupRef.current = null;
      setAppointmentId(null);
      setQuote(null);
    }
    forgetBookingDetails();
    setFullName("");
    setEmail("");
    setPhone("");
    setPassword("");
    setReferralCode("");
    setReferralCheck({ status: "idle" });
    setWhoFor(EMPTY_WHO_IS_THIS_FOR);
    requestAnimationFrame(() => revealField("bw-fullname"));
  }

  function enterStep3() {
    setStep(3);
    if (!isLoggedIn) setAskPhoneAfter(!phone.trim());
    // The figures on the payment screen come from the server, not from the
    // category price this component happens to hold -- see refreshQuote.
    void refreshQuote(appointmentId, promoCode);
    if (!isLoggedIn) void beginSignup();
  }

  /**
   * Create the booking, then do whatever the re-quote says it needs.
   *
   * `intent` exists for one case: a patient on terms who would rather pay
   * and not owe. Paying now is never taken away from them -- but on the
   * first pass through this screen there is no appointment yet, so the
   * secondary link cannot simply call `startPayment`. It comes through here
   * instead and says, once the booking exists, to take the gateway rather
   * than the terms. `free` still wins over both: a discount that reached
   * zero leaves nothing for a gateway to charge, and Razorpay refuses an
   * order of nothing.
   */
  async function handleSubmit(intent: "default" | "pay_now" = "default") {
    setLoading(true);
    setError(null);

    if (isLoggedIn) {
      // getSession reads the stored session instead of asking the auth server
      // (getUser is a network round trip on the way to the payment sheet).
      // Nothing here trusts it: /api/appointments/create authenticates the
      // request itself and re-derives the patient from the cookie.
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setLoading(false);
        setError("Your session expired. Please refresh the page and try again.");
        return;
      }
    } else {
      // Usually already finished: it started when the patient left Step 2.
      setPayStage("account");
      const outcome = await beginSignup();
      timerRef.current?.mark("signup");
      if (!outcome.ok) {
        setLoading(false);
        showSignupFailure(outcome);
        return;
      }
    }

    // No client-side overlap query here any more: it was a whole round trip
    // on the path to Razorpay, and it only ever duplicated what
    // /api/appointments/create already checks (and the database trigger
    // `trg_appointments_patient_no_overlap` binds) -- the route answers a
    // clash with the same words, in the same call that creates the booking.

    // Deliberately a server route rather than the direct insert this used
    // to be. That insert was validated only by the appointments_insert_own
    // RLS policy, so a live database whose copy of that policy was even one
    // schema.sql change behind failed the booking outright -- and what the
    // patient saw, at the last step of checkout, was the raw Postgres text
    // "new row violates row-level security policy for table appointments".
    // The route re-derives concern, duration, lead time and the therapist
    // preference server-side (see its own header comment); the browser no
    // longer writes to appointments at all.
    let newAppointmentId: string;
    let createdQuote: CheckoutQuoteResponse | null = null;
    let createdOrder: ({ status: number } & Record<string, unknown>) | null = null;
    setPayStage("slot");
    try {
      const res = await fetch("/api/appointments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId: categoryId || null,
          slotTime: new Date(slotDateTime).toISOString(),
          timezone,
          notes,
          // Who it is for travels as a small object, never as the finished
          // line: the server validates it and writes the line itself.
          bookingFor:
            whoFor.who === "family"
              ? {
                  who: "family",
                  name: whoFor.name,
                  age: whoFor.age,
                  relationship: whoFor.relationship,
                  someoneWithThem: whoFor.someoneWithThem,
                  guardianConfirmed: whoFor.guardianConfirmed,
                }
              : { who: "me" },
          // The telehealth consent ticked on Step 2; the server records it
          // against this booking (policy_acceptances).
          telehealthConsent: consent,
          preferredTherapistId: preferredTherapistId || null,
          preferredLanguage: language || null,
          // Ask for the new booking's quote in the same response, so the
          // wizard need not make a second round trip to re-quote before it
          // can open Razorpay. A code, never an amount.
          withQuote: true,
          quotePromoCode: promoCode,
          // ...and the Razorpay order too, when the quote says the gateway
          // is how it settles: one round trip from this tap to the sheet.
          startPayment: intent,
          replacesAppointmentId: replacedDraftRef.current,
        }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok || !result?.appointmentId) {
        setLoading(false);
        setError(result?.error ?? "Could not save your booking. Please try again.");
        // Our failure is a try; a refusal the patient can fix (a slot, a
        // lead time) is not.
        if (res.status >= 500) void noteFailedTry("server_error", null);
        return;
      }
      newAppointmentId = result.appointmentId as string;
      if (result.quote) createdQuote = result.quote as CheckoutQuoteResponse;
      if (result.order && typeof result.order.status === "number") {
        createdOrder = result.order as { status: number } & Record<string, unknown>;
      }
      timerRef.current?.mark("create");
    } catch {
      setLoading(false);
      setError("Could not reach the server. Please check your connection and try again.");
      void noteFailedTry("server_error", null);
      return;
    }

    replacedDraftRef.current = null;
    setAppointmentId(newAppointmentId);
    setOwnDraftId(newAppointmentId);
    setHeldAtMs(debugNow());

    // Re-quoted against the real account and the real booking before
    // anything is charged. The quote on screen a moment ago may have been
    // the anonymous one -- a self-signup patient reads a price before their
    // account exists, so that quote answers for "a new patient" and knows
    // nothing of a goodwill adjustment or an invite half. This one knows
    // both, and create-order resolves it all again under a row lock anyway.
    //
    // It normally arrives with the create response (same builder as the
    // quote route, see checkoutQuoteServer); only if that was left out does
    // this make the separate round trip.
    let identified: CheckoutQuoteResponse | null;
    if (createdQuote) {
      quoteGeneration.current += 1;
      setQuote(createdQuote);
      // Supersedes any quote still in flight, which will no longer end the
      // wait itself (refreshQuote clears it only for the newest request).
      setQuoting(false);
      identified = createdQuote;
    } else {
      identified = await refreshQuote(newAppointmentId, promoCode);
    }
    if (identified?.settlement === "free") {
      await confirmFree(newAppointmentId);
      return;
    }
    if (identified?.settlement === "pay_later" && intent !== "pay_now") {
      await confirmPayLater(newAppointmentId);
      return;
    }
    await startPayment(newAppointmentId, createdOrder);
  }

  /**
   * What a booking the discounts took to nothing does instead of paying.
   *
   * The server re-resolves the price and every discount under the same row
   * lock the order route uses and refuses if anything is still owed -- so
   * this is a request to confirm, never a claim that it is free.
   */
  async function confirmFree(id: string) {
    endTiming("free");
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/appointments/confirm-free", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: id, promoCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoading(false);
        setError(data.error ?? "Could not confirm your booking. Please try again.");
        if (res.status >= 500) void noteFailedTry("server_error", id);
        // The price moved between the quote and this tap -- a cap filled, a
        // code was paused. Re-quote so the screen stops saying "free".
        await refreshQuote(id, promoCode);
        return;
      }
      setLoading(false);
      track("booking_confirmed", { visit_mode: "video", settlement: "free" });
      setCoveredInFull(true);
      setDone(true);
      forgetBookingDetails();
      forgetDraft("booking:notes");
    } catch {
      setLoading(false);
      setError("Could not reach the server. Please check your connection and try again.");
      void noteFailedTry("server_error", id);
    }
  }

  /**
   * What a trusted patient does instead of paying.
   *
   * The same shape as confirmFree above, and for the same reason: the server
   * re-derives whether this patient may settle afterwards, re-resolves the
   * price, and freezes it -- so this is a request to confirm, never a claim
   * to be allowed. The browser sends an appointment id and nothing about
   * terms.
   */
  async function confirmPayLater(id: string) {
    endTiming("pay_later");
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/appointments/confirm-pay-later", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: id, promoCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoading(false);
        setError(data.error ?? "Could not confirm your booking. Please try again.");
        if (res.status >= 500) void noteFailedTry("server_error", id);
        // The answer moved between the quote and this tap -- terms stopped,
        // a code was paused. Re-quote so the screen stops offering it.
        await refreshQuote(id, promoCode);
        return;
      }
      setLoading(false);
      setPaidLater(true);
      setAwaitingPayLaterApproval(data.awaitingApproval === true);
      // The figure the route wrote, never a re-read of it -- and never the
      // quote's, which is what this screen used to show nothing of at all.
      if (typeof data.amountDuePaise === "number") {
        setOwedLater({
          amountDuePaise: data.amountDuePaise,
          discountPaise: typeof data.discountPaise === "number" ? data.discountPaise : 0,
          discountLabel: quote?.discountLabel ?? null,
        });
      }
      track("booking_confirmed", { visit_mode: "video", settlement: "pay_later" });
      setDone(true);
      forgetDraft("booking:notes");
    } catch {
      setLoading(false);
      setError("Could not reach the server. Please check your connection and try again.");
      void noteFailedTry("server_error", id);
    }
  }

  /** The one place the payment screen's figures come from. Returns what it
   *  fetched as well as storing it, because the moment after signup needs
   *  the answer before a re-render can deliver it. */
  function refreshQuote(
    id: string | null,
    code: string | null
  ): Promise<CheckoutQuoteResponse | null> {
    if (!categoryId && !id) return Promise.resolve(null);
    setQuoting(true);
    // Each request claims the next generation, so only the newest one may
    // paint. Applying and then removing a code (or the resume path's own
    // quote racing the code field's) starts overlapping requests, and an
    // older one landing last used to put a removed discount back on screen.
    const generation = ++quoteGeneration.current;
    const run = (async (): Promise<CheckoutQuoteResponse | null> => {
      try {
        const res = await fetch("/api/appointments/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(id ? { appointmentId: id } : { categoryId }),
            promoCode: code,
          }),
        });
        const data = await res.json().catch(() => null);
        // A failed quote leaves the previous figures alone rather than
        // blanking the screen: the order route re-resolves and refuses
        // anything it cannot honour, so a stale quote can only ever be
        // corrected, never charged.
        if (res.ok && data) {
          if (generation === quoteGeneration.current) {
            setQuote(data as CheckoutQuoteResponse);
          }
          return data as CheckoutQuoteResponse;
        }
        return null;
      } catch {
        // Same reasoning.
        return null;
      } finally {
        // Only the newest request ends the wait: an older one finishing
        // first used to clear "Checking the latest price" while the figure
        // it was about to replace was still on screen.
        if (generation === quoteGeneration.current) setQuoting(false);
      }
    })();
    // Published so a tap can await it. The inner function swallows every
    // failure, so this promise never rejects and a waiting tap can never be
    // left hanging on one. Cleared only if it is still the current one -- a
    // second quote started meanwhile owns the slot.
    quoteInFlight.current = run;
    void run.finally(() => {
      if (quoteInFlight.current === run) quoteInFlight.current = null;
    });
    return run;
  }

  // Loads the booking `?resume=` names, once the sign-in check has finished.
  useEffect(() => {
    if (!resumeIdParam || checkingAuth || !resuming) return;
    if (!isLoggedIn) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResumeBlocked({
        message: "Sign in to finish paying for your booking.",
        signIn: true,
      });
      setResuming(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/appointments/resume", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appointmentId: resumeIdParam }),
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !data) {
          setResumeBlocked({
            message: data?.error ?? "We couldn't load that booking. Please try again from your dashboard.",
            signIn: false,
          });
          return;
        }
        if (data.state === "paid" || data.state === "not_resumable") {
          setResumeBlocked({ message: data.message, signIn: false });
          return;
        }
        const booking = data.appointment as {
          id: string;
          categoryId: string | null;
          slotTime: string;
          notes: string | null;
          preferredLanguage: string | null;
          preferredTherapistId: string | null;
        };
        if (booking.categoryId && categories.some((c) => c.id === booking.categoryId)) {
          setCategoryId(booking.categoryId);
        }
        if (booking.notes) {
          // The "booked for a family member" line was written by this wizard;
          // put the answer back in its control and the patient's own words
          // back in the notes box, so a second save does not stack a second
          // line on top of the first.
          const split = splitBookingNotes(booking.notes);
          setNotes(split.notes);
          if (split.bookingFor) {
            setWhoFor({
              who: "family",
              name: split.bookingFor.name,
              age: String(split.bookingFor.age),
              relationship: split.bookingFor.relationship,
              someoneWithThem: split.bookingFor.someoneWithThem,
              guardianConfirmed: false,
            });
          }
        }
        if (booking.preferredLanguage && bookingLanguages.includes(booking.preferredLanguage)) {
          setLanguage(booking.preferredLanguage);
          setAutoPicked((prev) => ({ ...prev, language: false }));
        }
        if (booking.preferredTherapistId) setPreferredTherapistId(booking.preferredTherapistId);
        // They agreed to the consent terms when they made this booking.
        setConsent(true);
        if (data.state === "pick_new_time") {
          // Booking again replaces this draft (create's replacesAppointmentId).
          replacedDraftRef.current = booking.id;
          setResumeNotice(
            `The time you picked${
              booking.slotTime ? ` (${describeSlotForVisitor(booking.slotTime, timezone)})` : ""
            } isn't available any more. Pick a new time - everything else is kept.`
          );
          setStep(1);
          return;
        }
        const parts = wizardSlotParts(booking.slotTime);
        if (parts) {
          setBookDate(parts.dateKey);
          setBookHour(parts.hour);
          setAutoPicked((prev) => ({ ...prev, date: false }));
        }
        const code = typeof data.promoCode === "string" ? data.promoCode : null;
        setResumedSlotIso(booking.slotTime);
        setResumedPromoCode(code);
        setPromoCode(code);
        setAppointmentId(booking.id);
        setStep(3);
        void refreshQuote(booking.id, code);
      } catch {
        if (!cancelled) {
          setResumeBlocked({
            message: "Could not reach the server. Please check your connection and try again.",
            signIn: false,
          });
        }
      } finally {
        if (!cancelled) setResuming(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeIdParam, checkingAuth, isLoggedIn]);

  /**
   * What the payment screen's primary button does.
   *
   * It exists so the button is never disabled while a quote loads. The tap
   * is acknowledged immediately (the button reads "Please wait..."), the
   * in-flight quote is awaited, and the branch is decided on the figure that
   * lands rather than on the one it replaced. Refusing the tap instead left
   * the one control this screen exists for dead for a round trip, which is
   * indistinguishable from a broken button -- and a patient who taps a dead
   * pay button taps it again.
   *
   * `free` wins over `pay_now` for the same reason it does in `handleSubmit`:
   * a discount that reached zero leaves nothing for a gateway to charge.
   */
  async function submitFromPaymentStep(intent: "default" | "pay_now" = "default") {
    setError(null);
    setLoading(true);
    track("begin_checkout", { visit_mode: "video", price_band: priceBand(quote?.totalPaise ?? 0), currency: "inr" });
    const needsAccount = !isLoggedIn;
    setPayIncludesAccount(needsAccount);
    setPayStage(appointmentId ? "opening" : needsAccount ? "account" : "slot");
    timerRef.current = startCheckoutTimer({ flow: "online", newAccount: needsAccount });
    payingRef.current = true;
    try {
      await submitFromPaymentStepInner(intent);
    } finally {
      payingRef.current = false;
      // Every path that reached the sheet, or confirmed without one, has
      // already reported; anything still open here stopped short of both.
      endTiming("error");
    }
  }

  useEffect(() => {
    if (payStage) track("checkout_stage", { visit_mode: "video", stage: payStage });
  }, [payStage]);

  function endTiming(outcome: CheckoutOutcome) {
    timerRef.current?.finish(outcome);
  }

  async function submitFromPaymentStepInner(intent: "default" | "pay_now") {
    // No booking yet: `handleSubmit` creates one and gets the quote for the
    // real account back with it, so it needs nothing from here -- and it no
    // longer waits for the anonymous quote still in flight, which was a whole
    // round trip of dead time on the first tap.
    if (!appointmentId) {
      await handleSubmit(intent);
      return;
    }
    const settled = await settledQuote();
    if (settled?.settlement === "free") {
      await confirmFree(appointmentId);
      return;
    }
    if (settled?.settlement === "pay_later" && intent !== "pay_now") {
      await confirmPayLater(appointmentId);
      return;
    }
    await startPayment(appointmentId);
  }

  /**
   * One try that did not end in a payment. Counted here for this visit, and
   * reported so the server can count it for the account -- the count that
   * unlocks a new patient's dashboard. A report that fails changes nothing
   * on screen: the account simply stays as it was.
   */
  async function noteFailedTry(outcome: PaymentTryOutcome, id: string | null) {
    setFailedAttempts((n) => n + 1);
    try {
      const res = await fetch("/api/patient/payment-try", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flow: "online", outcome, appointmentId: id }),
      });
      if (!res.ok) return;
      const answer = (await res.json()) as PaymentTryAnswer;
      if (answer.unlocked) setAccountUnlocked(true);
      if (answer.justUnlocked) setJustUnlocked(true);
    } catch {
      // Nothing to say: the try still counts here, and the next one reports.
    }
  }

  async function startPayment(
    id: string,
    preMintedOrder: ({ status: number } & Record<string, unknown>) | null = null
  ) {
    setError(null);
    setLoading(true);
    setPayStage("opening");
    await payForAppointment({
      appointmentId: id,
      promoCode,
      preMintedOrder: preMintedOrder ?? undefined,
      onOpen: () => {
        timerRef.current?.mark("order");
        endTiming("opened");
        setPayStage("paying");
      },
      onFree: () => {
        void confirmFree(id);
      },
      name: fullName,
      email,
      description: selectedCategory?.title ?? "Video physiotherapy session",
      onSuccess: () => {
        void trackPurchase(id, quote?.totalPaise ?? 0, "video");
        setLoading(false);
        setDone(true);
        forgetDraft("booking:notes");
      },
      onError: (message) => {
        track("payment_failed", { visit_mode: "video", price_band: priceBand(quote?.totalPaise ?? 0) });
        setLoading(false);
        setError(message);
        void noteFailedTry("failed", id);
      },
      onDismiss: () => {
        track("payment_dismissed", { visit_mode: "video", price_band: priceBand(quote?.totalPaise ?? 0) });
        setLoading(false);
        setError("Payment was not completed. You can try again below.");
        void noteFailedTry("dismissed", id);
      },
    });
  }

  const header = (
    <div className="bg-slate-900 text-white p-6" lang={locale}>
      <span data-step-heading className="text-[13px] font-bold uppercase tracking-wider text-teal-300 block mb-1 outline-none">
        {done ? t.booking : t.stepOf(step)}
      </span>
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="text-sm text-slate-200 mt-1">
        {selectedCategory
          ? `${listMoney(selectedCategory.price_paise)} • ${selectedCategory.duration_minutes}-minute video call with a physiotherapist`
          : "A video call with a physiotherapist - the price is shown once you choose what you need help with"}
      </p>
      {offerHindi && <BookingLanguageSwitch copy={t} onSwitch={setLocale} />}
    </div>
  );

  // "Same day and time" from Home (`go=pay`): once the patient is known,
  // their consent is on file for this service and the roster still has
  // someone at that hour, go straight to the pay screen -- the Home card was
  // the choice, so Step 1 is not asked again. Anything missing leaves them on
  // Step 1 with it filled in, as a plain Same again would.
  const [autoAdvanced, setAutoAdvanced] = useState(false);
  useEffect(() => {
    if (!goPay || autoAdvanced || step !== 1 || checkingAuth || !isLoggedIn || !consentOnFile) return;
    if (openHoursLoading || bookHour === "" || !language || !categoryId) return;
    const t = window.setTimeout(() => {
      setAutoAdvanced(true);
      goToStep2();
    }, 0);
    return () => window.clearTimeout(t);
    // goToStep2 reads the same state listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goPay, autoAdvanced, step, checkingAuth, isLoggedIn, consentOnFile, openHoursLoading, bookHour, language, categoryId]);

  if (checkingAuth || resuming) {
    return (
      <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-200">
        {header}
        <div className="p-8 text-center text-base text-slate-600">Loading...</div>
      </div>
    );
  }

  // Checked before every other branch: a therapist/hospital/admin session
  // booking here would write an appointment whose patient is them, which
  // none of their dashboards can show them (each filters by its own role's
  // column, and /patient/dashboard bounces a non-patient to /get-started).
  // They would pay for a session they could never find again.
  if (signedInRole) {
    return (
      <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-200">
        {header}
        <WrongAccountForBooking role={signedInRole} name={fullName} email={email} />
      </div>
    );
  }

  // A `?resume=` link this checkout cannot finish: paid already, cancelled,
  // paid a different way, or a signed-out visitor. Said in words, with the
  // way forward, rather than dropping them into a fresh booking.
  if (resumeBlocked) {
    return (
      <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-200">
        {header}
        <div className="p-8 text-center" data-testid="resume-blocked">
          <i className="fa-solid fa-circle-info text-teal-600 text-4xl mb-4"></i>
          <p className="text-base leading-relaxed text-slate-700">{resumeBlocked.message}</p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link
              href={resumeBlocked.signIn ? "/patient/login" : "/patient/dashboard/sessions"}
              className="inline-block rounded-xl bg-teal-700 px-6 py-3 text-base font-bold text-white transition hover:bg-teal-800"
            >
              {resumeBlocked.signIn ? "Sign in" : "Your sessions"}
            </Link>
            {!resumeBlocked.signIn && (
              <Link
                href="/book"
                className="inline-block rounded-xl bg-slate-100 px-6 py-3 text-base font-bold text-slate-800 transition hover:bg-slate-200"
              >
                Book a new session
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  // A link to the old programme checkout, which no longer exists.
  //
  // Ordered after the wrong-account branch on purpose: a therapist who
  // followed this link needs to be told they cannot book on their own
  // account at all, which is true of every link they might follow, before
  // being told about a product change that does not apply to them.
  //
  // Answered rather than ignored: the wizard behind this would sell one
  // session to somebody who followed a link expecting to buy six, and
  // taking a different amount of money than a person came for is the one
  // outcome a removed checkout must not produce.
  if (packageIdParam) {
    return (
      <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-200">
        {header}
        <div className="p-8 text-center">
          <i className="fa-solid fa-user-doctor text-teal-600 text-4xl mb-4"></i>
          <h2 className="text-xl font-bold text-slate-900">
            Programmes come from your physiotherapist now
          </h2>
          <p className="mt-2 text-base leading-relaxed text-slate-600">
            {PROGRAMME_NEEDS_RECOMMENDATION}
          </p>
          <Link
            href="/book"
            className="mt-6 inline-block rounded-xl bg-teal-700 px-6 py-3 text-base font-bold text-white transition hover:bg-teal-800"
          >
            Book a first session
          </Link>
        </div>
      </div>
    );
  }

  if (done) {
    // The time being restated is the one the patient chose, in the clinic's
    // zone and in a sentence a person says aloud. It is still a request until
    // the clinic confirms it, and the screen says so.
    const bookedStartIso = resumedSlotIso ?? (slotDateTime ? new Date(slotDateTime).toISOString() : null);
    const bookedMinutes = selectedCategory?.duration_minutes ?? 60;
    // "Wed 28 Oct, 6-7 pm IST, with a physiotherapist": the zone sits right after the
    // time. Appending it to the whole line read "...with a physiotherapist IST".
    const bookedWhen = bookedStartIso ? `${formatSessionWhen(bookedStartIso, bookedMinutes, "")} IST, with a physiotherapist` : null;
    const bookedYours = bookedStartIso ? slotInZones(bookedStartIso, timezone).yours : null;
    return (
      <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-200">
        {header}
        <div className="p-6 sm:p-8 text-center" lang={locale}>
          <i className="fa-solid fa-circle-check text-teal-600 text-4xl mb-4" aria-hidden="true"></i>
          {/* A session to be settled afterwards is not a completed payment,
              and a screen reading "Payment Confirmed" would be telling
              somebody they did something they did not do. It says what is
              true -- booked, nothing taken -- and when the money appears,
              which is after the session rather than now. */}
          {/* And not "Booking Confirmed" either: the clinic still has to
              confirm the time (step 1 below), and a tester read the old
              heading as a promise the clinic had not made yet. */}
          <h2 className="text-2xl font-bold text-slate-900">
            {paidLater || coveredInFull ? t.requestReceived : t.paymentConfirmed}
          </h2>
          {bookedWhen && (
            <p data-testid="booked-when" className="mt-3 text-lg font-bold text-teal-800">
              {bookedWhen}
            </p>
          )}
          {/* The picker was on the visitor's own clock; the line above is the
              clinic's. Same instant -- said, when they differ. */}
          {bookedYours && (
            <p data-testid="booked-when-yours" className="mt-1 text-base font-semibold text-slate-700">
              {`That's ${bookedYours} where you are.`}
            </p>
          )}
          <p className="text-base text-slate-700 mt-2 leading-relaxed">
            {paidLater ? (
              <>
                Your request is in and there&apos;s nothing to pay now.
                {awaitingPayLaterApproval
                  ? " The clinic approves each pay-later booking first, then confirms your time. "
                  : " "}
                The session is added to what you owe once it has happened, and you can settle
                whenever suits you.
              </>
            ) : coveredInFull ? (
              <span data-testid="booked-covered-in-full">{t.coveredInFull}</span>
            ) : (
              <>Your payment has gone through and your request is in.</>
            )}
          </p>

          <div className="mt-6 text-left">
            <p className="text-base font-bold text-slate-900">{t.whatNext}</p>
            <ol data-testid="booking-next-steps" className="mt-3 space-y-3">
              {t.nextSteps(confirmationHours, joinWindowMinutes).map((text, i) => (
                <li key={text} className="flex items-start gap-3 text-base leading-snug text-slate-800">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white"
                  >
                    {i + 1}
                  </span>
                  <span>{text}</span>
                </li>
              ))}
            </ol>
            {inviteDelivery.online && (
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {patientInviteLine("online_booked", inviteDelivery)}
              </p>
            )}
          </div>

          {/* The price was frozen at this moment and any discount was
              applied at it, so this is the one place either can be queried.
              Left unsaid, a patient met the figure for the first time on a
              screen asking them to settle it. */}
          {paidLater && owedLater && (
            <div className="mt-5 mx-auto max-w-xs rounded-2xl bg-teal-50 border border-teal-100 p-4 text-left">
              <p className="text-sm text-slate-700">After your session you&apos;ll owe</p>
              <p className="text-2xl font-bold text-teal-800 mt-0.5">
                {formatInr(owedLater.amountDuePaise)}
              </p>
              {owedLater.discountPaise > 0 && (
                <p className="text-[13px] text-teal-800 mt-1">
                  {owedLater.discountLabel ?? "Discount"} - this price is held for this
                  session whatever changes later.
                </p>
              )}
              <p className="text-[13px] text-slate-600 mt-2">
                Nothing is owed until the session has happened. You can see it on your
                dashboard afterwards.
              </p>
            </div>
          )}
          {askPhoneAfter && <AddPhoneAfterBooking />}
          <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-start sm:justify-center">
            {bookedStartIso && (
              <AddToCalendarLink
                uid={`${appointmentId ?? bookedStartIso}@moverestore`}
                startIso={bookedStartIso}
                durationMinutes={bookedMinutes}
                confirmHours={confirmationHours}
                joinMinutes={joinWindowMinutes}
              />
            )}
            <Link
              href="/patient/dashboard"
              className="inline-flex min-h-12 items-center justify-center bg-teal-700 hover:bg-teal-800 text-white font-bold py-3 px-6 rounded-xl text-base transition"
            >
              {t.goToDashboard}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    // overflow-clip, not overflow-hidden: it still rounds the corners, but
    // it is not a scroll container, so the phone's pinned action row below
    // can stick to the bottom of the screen rather than to this card.
    <div ref={wizardRootRef} className="relative bg-white rounded-3xl shadow-xl overflow-clip border border-slate-200">
      {loading && payStage && step === 3 && (
        <CheckoutProgress stage={payStage} includeAccount={payIncludesAccount} takesPayment={quote?.settlement !== "free" && quote?.settlement !== "pay_later"} />
      )}
      {header}
      {/* p-5 on phones rather than a flat p-8: Step 1's calendar is a
          7-column grid whose cells are squeezed directly by this padding.
          Restores p-8 from sm: up, where there's room to spare. */}
      <div className="p-5 sm:p-8 space-y-5 text-base" lang={locale}>
      {error && (
        <div data-form-error role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
          {error}
        </div>
      )}
      {resumeNotice && step === 1 && (
        <div role="status" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
          {resumeNotice}
        </div>
      )}

      {/* On the first screen, and again where the money is taken. Not over a
          booking they came back to pay for: that one is already made. */}
      {step !== 2 && !resumedSlotIso && <PaidSessionsNotice paid={paidSessions} />}

      {step === 1 && (
        <BookingStepOne
          copy={t}
          serviceSlot={
            <ServicePicker
              options={serviceOptions}
              value={categoryId}
              onChange={handleCategoryChange}
              label="What would you like help with?"
              browseHeading="What would you like help with?"
              browseBlurb={(count) =>
                `${count} consultation${count === 1 ? "" : "s"} to choose from, with prices and what each covers.`
              }
              chooseLabel="Choose this session"
              aboutTitle="About this session"
              emptyMessage="No condition categories are available right now - please contact us directly to book."
            />
          }
          timezone={timezone}
          nowMs={nowMs}
          leadTimeHours={bookingLeadTimeHours}
          dateKey={bookDate}
          onDateChange={handleDateChange}
          hour={bookHour}
          onHourChange={handleHourChange}
          language={language}
          onLanguageChange={handleLanguageChange}
          languages={bookingLanguages}
          autoPicked={autoPicked}
          confirmationHours={confirmationHours}
          serviceChosen={Boolean(categoryId)}
          onContinue={goToStep2}
          continuePending={slotChecking}
          isSlotOpen={isSlotOpen}
          openHoursChecked={openHoursChecked}
          openHoursLoading={openHoursLoading}
        />
      )}

      {step === 2 && (
        <>
          {isLoggedIn && !bookingAccountEditable ? (
            <div className="bg-teal-50 border border-teal-100 rounded-xl p-3 text-base text-teal-900">
              Booking as <strong>{fullName}</strong> ({email})
            </div>
          ) : (
            <>
              {/* An account made for this booking and not yet paid for: the
                  details are still the patient's to correct (see
                  saveBookingDetails). */}
              {isLoggedIn && (
                <p data-testid="bw-details-editable" className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm text-teal-900">
                  Your details are saved. Anything wrong? Change it here - it stays editable until you pay.
                </p>
              )}
              {/* At the top, where a returning patient looks first: below a
                  long form it was a 11px sentence nobody reached. A real
                  button at the 44px tap size. */}
              {!isLoggedIn && <Link
                href="/patient/login"
                data-testid="bw-sign-in"
                className="flex min-h-11 w-full items-center justify-center rounded-xl border border-teal-600 bg-white px-4 py-2.5 text-base font-bold text-teal-800 transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                {t.signIn}
              </Link>}
              {/* Locked while the account is being made in the background --
                  editing an email that is already being signed up would make
                  a second account. A disabled fieldset disables every control
                  in it, including the phone component.

                  Name, phone, email, password: the order a person says them.
                  There is no retype box -- the password field has a show
                  button, which is what actually prevents a mistyped
                  password, and a second box only doubles the typing on a
                  phone keyboard. */}
              <fieldset disabled={signupPending || startingOver} className="m-0 min-w-0 space-y-5 border-0 p-0">
                <label className="block">
                  <span className="block font-semibold mb-1.5 text-slate-900">{t.yourName}</span>
                  <input
                    id="bw-fullname"
                    type="text"
                    value={fullName}
                    autoComplete="name"
                    onChange={(e) => setFullName(e.target.value)}
                    maxLength={MAX_NAME_LENGTH}
                    placeholder="Priya Sharma"
                    className="w-full min-h-12 p-3 text-base rounded-xl border border-slate-300"
                  />
                </label>
                <label className="block">
                  <span className="block font-semibold mb-1.5 text-slate-900">{t.email}</span>
                  <input
                    id="bw-email"
                    type="email"
                    value={email}
                    autoComplete="email"
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="priya@example.com"
                    className="w-full min-h-12 p-3 text-base rounded-xl border border-slate-300"
                  />
                </label>
                {!isLoggedIn && <label className="block">
                  <span className="block font-semibold mb-1.5 text-slate-900">
                    {t.createPassword}{" "}
                    <span className="font-normal text-slate-600 text-sm">
                      {t.atLeastSix}
                    </span>
                  </span>
                  <PasswordInput
                    id="bw-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    autoComplete="new-password"
                    className="w-full min-h-12 p-3 text-base rounded-xl border border-slate-300"
                  />
                </label>}
                <div id="bw-phone">
                  <PhoneNumberField
                    value={phone}
                    onChange={setPhone}
                    label={t.phoneOptional}
                    labelClassName="block font-semibold mb-1.5 text-slate-900"
                  />
                </div>
                {!isLoggedIn && <label className="block">
                  <span className="block font-semibold mb-1.5 text-slate-900">
                    Referral code{" "}
                    <span className="font-normal text-slate-600 text-sm">
                      (optional)
                    </span>
                  </span>
                  <input
                    id="bw-referral"
                    type="text"
                    value={referralCode}
                    onChange={(e) => {
                      setReferralCode(e.target.value);
                      setReferralCheck({ status: "idle" });
                    }}
                    onBlur={async (e) => {
                      if (!e.target.value.trim()) {
                        setReferralCheck({ status: "idle" });
                        return;
                      }
                      setReferralCheck({ status: "checking" });
                      setReferralCheck(await checkReferralCode(e.target.value));
                    }}
                    placeholder="e.g. from your hospital/clinic"
                    className="w-full min-h-12 p-3 text-base rounded-xl border border-slate-300"
                  />
                  {referralCheck.status === "checking" && (
                    <p className="text-slate-600 text-sm mt-1">Checking code...</p>
                  )}
                  {referralCheck.status === "valid" && (
                    <p className="text-teal-800 font-semibold text-sm mt-1">
                      <i className="fa-solid fa-circle-check mr-1"></i>
                      Valid - referred by {referralCheck.hospitalName ?? "your partner hospital"}
                    </p>
                  )}
                  {referralCheck.status === "invalid" && (
                    <p className="text-red-700 font-semibold text-sm mt-1">
                      <i className="fa-solid fa-circle-exclamation mr-1"></i>
                      Code not recognized - double-check it or leave blank
                    </p>
                  )}
                </label>}
              </fieldset>
              {/* Quiet on purpose: a way out for someone whose details went
                  wrong, not an action anyone else should be drawn to. */}
              {(fullName || email || phone || isLoggedIn) && (
                <button
                  type="button"
                  data-testid="bw-start-over"
                  onClick={() => void startOver()}
                  disabled={startingOver || signupPending}
                  className="min-h-11 text-sm font-semibold text-slate-600 underline underline-offset-2 hover:text-slate-900 disabled:opacity-60"
                >
                  {startingOver ? "Clearing..." : "Start over"}
                </button>
              )}
              {startOverDialog}
            </>
          )}

          {/* Asked of everyone, signed in or not: it is about the session,
              not the account. */}
          <WhoIsThisFor value={whoFor} onChange={setWhoFor} />

          {/* The service was chosen on Step 1, where the price and the
              session length could be read before a slot was picked. Here it
              is a statement rather than a control: one line saying what is
              being booked, and a way back to the screen that decides it.
              Repeating the picker would be a second place to change the same
              thing, and the wizard's own header already carries the price. */}
          {selectedOption && (
            <div className="mt-4">
            <ChosenServiceSummary
              option={selectedOption}
              compact
              actions={
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="min-h-11 rounded-lg border border-teal-200 bg-white px-4 text-sm font-bold text-teal-800 transition hover:border-teal-400 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  Change
                </button>
              }
            />
            </div>
          )}

          {/* The request carried over from a specialist's profile. Stated as
              a request rather than a booked fact, because the admin assigns
              against real availability and can land on someone else -- a
              patient who was told "booked with Dr. X" and then met someone
              else would rightly feel misled. */}
          {requestedTherapist && (
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white">
                  <i aria-hidden="true" className="fa-solid fa-user-doctor text-xs" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-teal-900">
                    Requested: {requestedTherapist.full_name}
                  </p>
                  {requestedTherapist.credentials && (
                    <p className="text-sm font-semibold text-teal-700">
                      {requestedTherapist.credentials}
                    </p>
                  )}
                  {/* The same chip /team showed them a tap ago. Carrying it
                      through is what makes this card read as the person
                      they chose rather than as a name the URL happened to
                      carry. */}
                  <span className="mt-1 block">
                    <SpecialtyChip specialization={requestedTherapist.specialization} />
                  </span>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-teal-800">
                    We&apos;ll book you with them if they&apos;re free at your chosen time.
                    If not, another specialist takes the session and you&apos;ll see who
                    before it starts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRequestedTherapist(null);
                    setPreferredTherapistId("");
                  }}
                  className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-semibold text-teal-700 transition hover:bg-teal-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  Remove
                </button>
              </div>
            </div>
          )}

          {!requestedTherapist && previousTherapists.length > 0 && (
            <label className="block">
              <span className="block font-semibold mb-1.5 text-slate-900">
                Continue with the same physiotherapist?{" "}
                <span className="font-normal text-slate-600 text-sm">
                  (optional)
                </span>
              </span>
              <select
                value={preferredTherapistId}
                onChange={(e) => setPreferredTherapistId(e.target.value)}
                className="w-full min-h-12 p-3 text-base rounded-xl border border-slate-300 bg-white"
              >
                <option value="">No preference (anyone available)</option>
                {previousTherapists.map((t) => (
                  <option key={t.id} value={t.id}>
                    {specialtyLabel(t.specialization)
                      ? `${t.full_name} - ${specialtyLabel(t.specialization)}`
                      : t.full_name}
                  </option>
                ))}
              </select>
              <p className="text-[13px] text-slate-600 mt-1">
                We&apos;ll try to book you with them, subject to availability
                for your requested time.
              </p>
            </label>
          )}

          <label className="block">
            <span className="block font-semibold mb-1.5 text-slate-900">
              Anything else we should know?{" "}
              <span className="font-normal text-slate-600 text-sm">
                (optional)
              </span>
            </span>
            <textarea data-draft={"booking:notes"}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything for the physiotherapist that your Health Profile does not cover"
              className="w-full p-3 text-base rounded-xl border border-slate-300"
            />
          </label>

          {/* Legal text has no reviewed Hindi version yet: said, so the
              English below is not a surprise. */}
          {t.legalInEnglish && (
            <p data-testid="bw-legal-in-english" className="text-sm text-slate-600">
              {t.legalInEnglish}
            </p>
          )}
          {consentOnFile ? (
            // Agreed on an earlier booking of this service, at today's terms:
            // said, with the terms one tap away, not asked again.
            <p data-testid="bw-consent-on-file" className="flex items-start gap-2 rounded-xl border border-teal-100 bg-teal-50 p-4 text-base text-teal-900">
              <i aria-hidden className="fa-solid fa-circle-check mt-1 text-sm text-teal-700" />
              <span>
                You agreed to the{" "}
                <button
                  type="button"
                  onClick={() => setConsentTermsOpen(true)}
                  aria-haspopup="dialog"
                  className="font-semibold text-teal-800 underline underline-offset-2"
                >
                  {consentCheckboxText(selectedCategory?.title).linkText}
                </button>{" "}
                for this service on an earlier booking. Nothing has changed since.
              </span>
            </p>
          ) : (
          <div className="flex items-start gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <input
              id="bw-consent"
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-5 w-5 flex-none accent-teal-700"
            />
            {/* The way to read the terms is its own line under the sentence: a
                button in the middle of it is one unbreakable box, so on a
                phone it split the sentence into three centred pieces. It
                sits outside the label, so reading never ticks the box. The
                words come from src/lib/consentTerms.ts and name the service chosen
                on Step 1 -- this said "musculoskeletal care" to somebody
                booking a neurological or paediatric session. */}
            <div className="min-w-0">
              <label htmlFor="bw-consent" className="block text-sm leading-relaxed text-slate-700">
                {consentCheckboxText(selectedCategory?.title).before}
                {consentCheckboxText(selectedCategory?.title).linkText}
                {consentCheckboxText(selectedCategory?.title).after}
              </label>
              <button
                type="button"
                onClick={() => setConsentTermsOpen(true)}
                aria-haspopup="dialog"
                className="-mb-2 inline-flex min-h-11 items-center rounded-sm text-left text-sm font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
              >
                Read the {consentCheckboxText(selectedCategory?.title).linkText}
              </button>
            </div>
          </div>
          )}
          {!isLoggedIn && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <TermsCheckbox id="bw-terms" checked={termsAgreed} onChange={setTermsAgreed} />
            </div>
          )}
          <ConsentTermsDialog
            open={consentTermsOpen}
            onClose={() => setConsentTermsOpen(false)}
            serviceTitle={selectedCategory?.title ?? null}
          />

          {/* Pinned to the bottom of a phone screen: step 2 is a long form,
              and the way forward should not be below it. */}
          <div data-notebook-avoid="" className="sticky bottom-0 z-10 -mx-5 flex gap-3 border-t border-slate-100 bg-white/95 px-5 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:pt-1 sm:backdrop-blur-none">
            <button
              onClick={() => setStep(1)}
              className="w-1/3 min-h-12 bg-slate-200 hover:bg-slate-300 text-slate-800 text-base font-bold py-3.5 rounded-xl transition"
            >
              {t.back}
            </button>
            <button
              onClick={goToStep3}
              className="w-2/3 min-h-12 bg-teal-700 hover:bg-teal-800 text-white text-base font-bold py-3.5 rounded-xl transition shadow-lg"
            >
              {t.reviewBooking} →
            </button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <div className="bg-teal-50 p-5 rounded-2xl border border-teal-100 space-y-3">
            <div className="flex justify-between gap-3 text-sm">
              <span className="shrink-0 text-slate-600">{t.summaryName}</span>
              <span className="font-bold text-slate-900 text-right text-base min-w-0 [overflow-wrap:anywhere]">{fullName}</span>
            </div>
            {/* The same row as every other line here, at every width: label
                left, value right. An email is the one value long enough to
                run out of the box, so it breaks only at the "@" (the <wbr>)
                and, failing that, anywhere -- and stays right-aligned, so on
                a phone it no longer drops under its label flush left while
                every other value sits on the right. */}
            <div className="flex items-baseline justify-between gap-3 text-sm" data-testid="summary-email-row">
              <span className="shrink-0 text-slate-600">{t.email}</span>
              <span className="min-w-0 text-right text-base font-bold text-slate-900 [overflow-wrap:anywhere]" data-testid="summary-email">
                {email.includes("@") ? (
                  <>
                    {email.slice(0, email.indexOf("@"))}
                    <wbr />
                    {email.slice(email.indexOf("@"))}
                  </>
                ) : (
                  email
                )}
              </span>
            </div>
            <div className="flex justify-between gap-3 text-sm">
              <span className="shrink-0 text-slate-600">
                {t.summaryTime}
              </span>
              <span className="font-bold text-slate-900 text-right text-base min-w-0 [overflow-wrap:anywhere]">
                {describeSlotForVisitor(resumedSlotIso ?? slotDateTime ?? null, timezone)}
              </span>
            </div>
            <div className="flex justify-between gap-3 text-sm">
              <span className="shrink-0 text-slate-600">{t.summaryFor}</span>
              <span className="font-bold text-slate-900 text-right text-base min-w-0 [overflow-wrap:anywhere]" data-testid="summary-for">
                {whoFor.who === "family"
                  ? `${whoFor.name.trim()} (${whoFor.relationship.trim()})`
                  : t.summaryYou}
              </span>
            </div>
            <div className="flex justify-between gap-3 text-sm">
              <span className="shrink-0 text-slate-600">{t.summaryLanguage}</span>
              <span className="font-bold text-slate-900 text-right text-base min-w-0 [overflow-wrap:anywhere]">{language || "-"}</span>
            </div>
            <div className="flex justify-between gap-3 text-sm">
              <span className="shrink-0 text-slate-600">{t.summaryConcern}</span>
              <span className="font-bold text-slate-900 text-right text-base min-w-0 [overflow-wrap:anywhere]">{selectedCategory?.title}</span>
            </div>
            <div className="flex justify-between gap-3 text-sm pt-3 border-t border-teal-100">
              <span className="shrink-0 text-slate-600">{t.summaryFee}</span>
              <span className={`font-bold text-base text-slate-900 ${quote && quote.discountPaise > 0 ? "line-through opacity-60" : ""}`}>
                {quote
                  ? quoteMoney(quote.listPricePaise)
                  : selectedCategory
                    ? listMoney(selectedCategory.price_paise)
                    : "-"}
              </span>
            </div>
            {quote && quote.discountPaise > 0 && (
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-teal-800">{quote.discountLabel ?? "Discount"}</span>
                <span className="font-bold text-base text-teal-800">
                  −{quoteMoneyShort(quote.discountPaise)}
                </span>
              </div>
            )}
            {quote && quote.travelFeePaise > 0 && (
              <div className="flex justify-between gap-3 text-sm">
                {/* Never discounted: a pass-through paid to the therapist in
                    full, so it is added after the discount and shown as its
                    own line rather than folded into a price. */}
                <span className="text-slate-600">Travel</span>
                <span className="font-bold text-slate-900 text-right text-base min-w-0 [overflow-wrap:anywhere]">
                  {quoteMoneyShort(quote.travelFeePaise)}
                </span>
              </div>
            )}
            {quote && (
              <div className="flex justify-between gap-3 text-sm pt-3 border-t border-teal-100">
                <span className="font-semibold text-slate-700">Total</span>
                <span className="font-extrabold text-slate-900">
                  {quote.settlement === "free" ? "Free" : quoteMoney(quote.totalPaise)}
                </span>
              </div>
            )}
            {/* Razorpay takes rupees only, so a visitor priced abroad is told
                the exact rupee figure their card will show -- their bank
                converts it, and may round or add its own fee. */}
            {quote && quotePricing && quote.settlement !== "free" && (
              <p className="pt-1 text-[13px] leading-snug text-slate-600" data-testid="charged-in-inr">
                Charged as {formatInr(quote.totalPaise)} INR. Your bank converts it, so the amount on
                your statement may differ slightly.
              </p>
            )}
            {/* The wait is stated instead of being enforced. The button stays
                tappable throughout -- a tap simply waits for this answer --
                so this line is here to explain why the figure above may move,
                not to stop anybody acting on it. */}
            {quoting && (
              <p className="pt-2 text-[13px] text-slate-600" role="status">
                Checking the latest price for you...
              </p>
            )}
          </div>
          {/* The page's switch says whether the clinic runs codes at all;
              the quote says whether this patient may use one (a new patient
              only when an admin allows it). Until a quote lands, the page's
              answer stands -- the claim re-asks either way. */}
          {promoCodesEnabled && quote?.promoCodesEnabled !== false && (
            <div className="pt-1">
              <PromoCodeField
                categoryId={selectedCategory?.id ?? null}
                appointmentId={appointmentId}
                initialCode={resumedPromoCode}
                onApplied={(code) => {
                  setPromoCode(code);
                  // Re-quoted rather than adjusted here: the code may not be
                  // the largest discount this patient qualifies for, and the
                  // total has to be the one the order route will resolve.
                  void refreshQuote(appointmentId, code);
                }}
              />
            </div>
          )}
          {quote?.inviteCodeOpen && (
            <div className="pt-1">
              <InviteCodeField
                initialCode={inviteFromLink}
                onClaimed={() => void refreshQuote(appointmentId, promoCode)}
              />
            </div>
          )}
          <p
            data-testid="step3-request-notice"
            className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700"
          >
            <i className="fa-solid fa-circle-info mr-2 text-teal-700" aria-hidden="true"></i>
            {t.requestNotice(confirmationHours)}
          </p>
          <p className="text-sm text-slate-600">
            <i className="fa-solid fa-lock text-teal-600 mr-1"></i>
            {quote?.settlement === "free"
              ? "Nothing to pay - your discount covers this session in full. Your slot is held once you confirm."
              : quote?.settlement === "pay_later"
                ? "Nothing to pay now. Your slot is held once you confirm, and this session is added to what you owe after it has happened."
                : quote?.settlement === "gateway"
                  ? "Secure payment via Razorpay. Your slot is held once payment is confirmed."
                  : // Not yet quoted: say nothing about Razorpay. A patient on pay-later
                    // terms read it here for as long as the quote took.
                    "Your slot is held once your booking is confirmed."}
          </p>
          {/* What cancelling costs, and it is a different sentence for a
              patient on terms -- they are paying nothing now, so a refund
              window is not a fact about their booking. Nothing is owed until
              a session has actually happened, so cancelling before it simply
              never creates the debt; telling them instead that they would
              "not be eligible for a refund" describes money they never paid.

              A booking a discount took to zero is the same rule once more:
              a refund window is not a fact about a session nobody paid for,
              and the old sentence promised one a patient could never claim.

              For everyone else it names the deadline rather than the rule.
              The patient chose this slot two steps ago and the app knows it,
              so "up to 24 hours before your slot" asked them to do arithmetic
              against a time they would have to scroll back for -- and it was
              worse than merely unhelpful on the bookings that matter most.
              The lead time is 12 hours and the window defaults to 24, so
              every booking made between those two is non-refundable from the
              moment it is made, and that sentence told exactly those patients
              they had free cancellation. They now read that this slot is
              inside the window, at the point where they can still pick
              another one.

              Built as one string per branch rather than text around `{expr}`
              on its own line: JSX drops the newline and the indentation
              between an expression and the text after it, which is how this
              rendered as "within 24hours of the slot" on the one screen where
              a number and a unit have to read as a number and a unit. */}
          <p className="text-sm text-slate-600">
            <i className="fa-solid fa-circle-info text-teal-600 mr-1"></i>
            {quote?.settlement === "free"
              ? `Cancel any time before your slot. There is nothing to pay for this session and nothing to refund.`
              : quote?.settlement === "pay_later"
                ? `Cancel any time before your slot and you won't owe anything for it - a session is only added to what you owe once it has happened.`
                : cancellationWindow.kind === "deadline"
                  ? `Free cancellation until ${formatClinicDateTime(cancellationWindow.deadlineMs)}. After that, cancelling isn't refunded.`
                  : cancellationWindow.kind === "already_inside"
                    ? `This slot is less than ${cancellationWindow.hours} hours away, so cancelling it isn't refunded. Pick a later slot if you would rather keep that option.`
                    : `Free cancellation up to ${cancellationWindow.hours} hours before your slot. After that, cancelling isn't refunded.`}
          </p>
          {appointmentId && heldAtMs !== null && <HoldCountdown heldAtMs={heldAtMs} line={t.hold} />}
          {/* Pinned on a phone, so the amount and Pay are in view while the
              summary above is read. */}
          <div data-notebook-avoid="" className="sticky bottom-0 z-10 -mx-5 flex gap-3 border-t border-slate-100 bg-white/95 px-5 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:pt-1 sm:backdrop-blur-none">
            <button
              onClick={() => {
                // Going back to change details abandons the current unpaid
                // draft rather than silently retrying payment against the
                // old (possibly now-stale) booking. The next booking names
                // it, and /api/appointments/create replaces it while it is
                // still only a draft -- so the patient neither collides with
                // their own slot nor ends up with a second unpaid session.
                if (appointmentId) replacedDraftRef.current = appointmentId;
                setAppointmentId(null);
                setResumedSlotIso(null);
                setFailedAttempts(0);
                setError(null);
                setStep(2);
              }}
              disabled={loading}
              className="w-1/3 min-h-12 bg-slate-200 hover:bg-slate-300 text-slate-800 text-base font-bold py-3.5 rounded-xl transition disabled:opacity-60"
            >
              Back
            </button>
            <button
              // Wrapped rather than passed bare: this takes an intent, and
              // React would hand it the click event.
              onClick={() => void submitFromPaymentStep()}
              // Deliberately NOT disabled while a quote is in flight. A tap
              // waits for that figure inside the handler instead -- see
              // `submitFromPaymentStep`. Disabling here made the primary
              // control of the payment screen dead for a round trip.
              disabled={loading}
              className="w-2/3 min-h-12 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-base font-bold py-3.5 rounded-xl transition shadow-lg"
            >
              {loading
                ? "Please wait..."
                : quote?.settlement === "free"
                  ? "Confirm booking - free"
                  : quote?.settlement === "pay_later"
                    ? "Confirm booking - pay later"
                    : // The amount as soon as it is known that money is taken. Until
                      // the quote lands a patient on pay-later terms must not read
                      // "Pay", so the button names neither.
                      appointmentId || quote?.settlement === "gateway"
                      ? t.payNow(
                          quote
                            ? quoteMoneyShort(quote.totalPaise)
                            : formatList(selectedCategory?.price_paise ?? 0)
                        )
                      : t.requestBooking}
            </button>
          </div>
          {/* Paying now is never taken away from somebody who may settle
              later. Switching this arrangement on for a patient must not
              remove a choice they had -- some will simply rather pay and not
              owe, and it produces an ordinary prepaid session that touches
              none of this. Secondary weight, because settling later is why
              they were given terms.

              Deliberately NOT gated on `appointmentId`. It was, and that is
              the whole rule failing in practice: the appointment is created
              by the tap, so on the first pass through this screen there is
              never an id and the link never rendered at all. A patient on
              terms saw one button and no choice -- exactly what this is
              here to prevent -- and it only appeared after a *failed*
              payment had left an id behind. */}
          {quote?.settlement === "pay_later" && quote.canPayNow && (
            <button
              onClick={() => void submitFromPaymentStep("pay_now")}
              disabled={loading}
              className="w-full text-center text-sm font-semibold text-teal-700 underline underline-offset-2 disabled:opacity-60"
            >
              Or pay {quoteMoneyShort(quote.totalPaise)} now instead
            </button>
          )}
          {/* One failure is enough to want reassurance. A patient whose card
              was declined has no way of knowing their booking survived, and
              the most likely next action is to close the tab -- so the fact
              that nothing was lost is said immediately, and the escape
              hatch to the dashboard still waits until retrying here has
              plainly stopped working. */}
          {appointmentId && failedAttempts > 0 && !escapeOpen && (
            <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center text-sm text-slate-600">
              {accountUnlocked
                ? "Nothing was lost - your booking is saved and still held as unpaid. You can try again above, or pay later from your dashboard."
                : "Nothing was lost - your slot is still held for you. Try again whenever you're ready."}
            </p>
          )}
          {escapeOpen && (
            <div
              role="status"
              className="text-sm text-center bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-800 space-y-2"
            >
              {justUnlocked ? (
                <>
                  <p className="font-semibold">Your account is ready.</p>
                  <p>
                    We&apos;ve saved your booking as unpaid. You can finish paying from your
                    dashboard whenever you&apos;re ready.
                  </p>
                </>
              ) : (
                <p>
                  Having trouble paying? Your booking is saved as pending - you
                  can come back and pay any time from your dashboard.
                </p>
              )}
              <Link
                href="/patient/dashboard"
                className="inline-block font-bold text-teal-700 hover:underline"
              >
                Go to Dashboard →
              </Link>
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );
}
