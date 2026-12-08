// The booking wizard's own words, in English and in plain everyday Hindi
// (owner's decision, Dec 2026: Hindi first). Dependency-free so both sets can
// be checked side by side in a test.
//
// What is NOT here, and stays in English until a reviewed version exists:
// the telehealth consent and the Terms (legal text: a lawyer-reviewed Hindi
// version first), service names and descriptions the admin types, and the
// server's error messages. The Hindi below is a first draft for a native
// speaker on the clinic's side to read before it is relied on.
import { hoursPhrase, requestedTimeNotice } from "./clinicPromises";
import { holdLine } from "./bookingHold";
import { stepOneBlocker, type StepOneAnswers } from "./bookingStepOne";

export type BookingLocale = "en" | "hi";
export const BOOKING_LOCALES: readonly BookingLocale[] = ["en", "hi"];

export type BookingCopy = {
  /** What the switch says, in the language it switches TO. */
  switchTo: string;
  switchToLang: BookingLocale;
  stepOf: (step: number) => string;
  booking: string;
  title: string;
  date: string;
  leadTime: (hours: number) => string;
  time: string;
  availableTimes: string;
  language: string;
  noTimes: string;
  continueToDetails: string;
  checkingTime: string;
  blocker: (a: StepOneAnswers) => string | null;
  requestNotice: (hours: number) => string;
  signIn: string;
  yourName: string;
  email: string;
  createPassword: string;
  atLeastSix: string;
  phoneOptional: string;
  legalInEnglish: string | null;
  back: string;
  reviewBooking: string;
  requestBooking: string;
  payNow: (amount: string) => string;
  summaryName: string;
  summaryTime: string;
  summaryFor: string;
  summaryYou: string;
  summaryLanguage: string;
  summaryConcern: string;
  summaryFee: string;
  hold: (secondsLeft: number) => string;
  paymentConfirmed: string;
  requestReceived: string;
  /** The confirmation's line for a booking a discount paid for in full. */
  coveredInFull: string;
  whatNext: string;
  nextSteps: (confirmHours: number, joinMinutes: number) => [string, string, string];
  goToDashboard: string;
};

const EN: BookingCopy = {
  switchTo: "हिन्दी में देखें",
  switchToLang: "hi",
  stepOf: (step) => `Step ${step} of 3`,
  booking: "Booking",
  title: "Book a video physiotherapy session",
  date: "Date",
  leadTime: (hours) => `(at least ${hours} hour${hours === 1 ? "" : "s"} from now)`,
  time: "Time",
  availableTimes: "Available times",
  language: "Language",
  noTimes: "No times left on this date - please pick another day.",
  continueToDetails: "Continue to your details",
  checkingTime: "Checking your time…",
  blocker: stepOneBlocker,
  requestNotice: requestedTimeNotice,
  signIn: "I already have an account - sign in",
  yourName: "Your name",
  email: "Email",
  createPassword: "Create a password",
  atLeastSix: "(at least 6 characters)",
  phoneOptional: "Phone number (optional)",
  legalInEnglish: null,
  back: "Back",
  reviewBooking: "Review Booking",
  requestBooking: "Request Booking",
  payNow: (amount) => `Pay ${amount} Now`,
  summaryName: "Name",
  summaryTime: "Time you asked for",
  summaryFor: "Session for",
  summaryYou: "You",
  summaryLanguage: "Language",
  summaryConcern: "Concern",
  summaryFee: "Session Fee",
  hold: holdLine,
  paymentConfirmed: "Payment Confirmed",
  requestReceived: "Request received",
  coveredInFull: "Your request is in. Your discount covers this session in full, so there was nothing to pay.",
  whatNext: "What happens next",
  nextSteps: (confirmHours, joinMinutes) => [
    `The clinic confirms your time. We confirm within ${hoursPhrase(confirmHours)}, or offer you another time or a full refund.`,
    `Your video link appears on your Home page ${joinMinutes} minutes before.`,
    "Tap “Join your video call”.",
  ],
  goToDashboard: "Go to Dashboard",
};

const HI: BookingCopy = {
  switchTo: "View in English",
  switchToLang: "en",
  stepOf: (step) => `चरण ${step} / 3`,
  booking: "बुकिंग",
  title: "वीडियो फ़िज़ियोथेरेपी सेशन बुक करें",
  date: "तारीख़",
  leadTime: (hours) => `(अभी से कम से कम ${hours} घंटे बाद)`,
  time: "समय",
  availableTimes: "खाली समय",
  language: "भाषा",
  noTimes: "इस तारीख़ पर कोई समय खाली नहीं है - कृपया कोई और दिन चुनें।",
  continueToDetails: "आगे बढ़ें - अपनी जानकारी दें",
  checkingTime: "आपका समय देख रहे हैं…",
  blocker: (a) => {
    const en = stepOneBlocker(a);
    if (en === null) return null;
    if (!a.serviceChosen) return "आगे बढ़ने के लिए चुनें कि किस तकलीफ़ में मदद चाहिए";
    if (!a.dateKey) return "आगे बढ़ने के लिए तारीख़ चुनें";
    if (a.hour === "") return "आगे बढ़ने के लिए समय चुनें";
    return "आगे बढ़ने के लिए भाषा चुनें";
  },
  requestNotice: (hours) =>
    `आप जो समय चुनते हैं, वह एक अनुरोध है। हम ${hours} घंटे के अंदर पक्का करते हैं। ` +
    `अगर वह समय नहीं हो पाया, तो हम आपको दूसरा समय देंगे या पूरे पैसे लौटा देंगे।`,
  signIn: "मेरा खाता पहले से है - साइन इन करें",
  yourName: "आपका नाम",
  email: "ईमेल",
  createPassword: "पासवर्ड बनाएँ",
  atLeastSix: "(कम से कम 6 अक्षर)",
  phoneOptional: "फ़ोन नंबर (ज़रूरी नहीं)",
  legalInEnglish: "सहमति और शर्तें अभी अंग्रेज़ी में ही हैं।",
  back: "पीछे",
  reviewBooking: "बुकिंग देखें",
  requestBooking: "बुकिंग का अनुरोध भेजें",
  payNow: (amount) => `${amount} अभी भरें`,
  summaryName: "नाम",
  summaryTime: "आपका चुना हुआ समय",
  summaryFor: "सेशन किसके लिए",
  summaryYou: "आप",
  summaryLanguage: "भाषा",
  summaryConcern: "तकलीफ़",
  summaryFee: "सेशन फ़ीस",
  hold: (secondsLeft) => {
    if (secondsLeft <= 0) {
      return "इस समय की रोक ख़त्म हो गई। आप अब भी पैसे भर सकते हैं - अगर यह समय किसी और ने ले लिया, तो हम आपसे दूसरा समय चुनने को कहेंगे।";
    }
    const m = Math.floor(secondsLeft / 60);
    const s = String(secondsLeft % 60).padStart(2, "0");
    return `यह समय हम ${m}:${s} तक आपके लिए रोक कर रख रहे हैं।`;
  },
  paymentConfirmed: "भुगतान हो गया",
  requestReceived: "अनुरोध मिल गया",
  coveredInFull: "आपका अनुरोध मिल गया है। आपकी छूट इस सेशन का पूरा खर्च उठाती है, इसलिए कुछ भी भुगतान नहीं करना था।",
  whatNext: "आगे क्या होगा",
  nextSteps: (confirmHours, joinMinutes) => [
    `क्लिनिक आपका समय पक्का करेगा। हम ${confirmHours} घंटे के अंदर पक्का करते हैं, या दूसरा समय देते हैं या पूरे पैसे लौटाते हैं।`,
    `आपका वीडियो लिंक सेशन से ${joinMinutes} मिनट पहले आपके होम पेज पर दिखेगा।`,
    "“Join your video call” पर टैप करें।",
  ],
  goToDashboard: "डैशबोर्ड पर जाएँ",
};

export function bookingCopy(locale: BookingLocale): BookingCopy {
  return locale === "hi" ? HI : EN;
}

export function isBookingLocale(value: unknown): value is BookingLocale {
  return value === "en" || value === "hi";
}

/**
 * Whether the wizard offers Hindi to this visitor (owner's decision, Dec
 * 2026): only while the admin switch is on (Settings -> Booking rules,
 * `site_settings.booking_hindi_enabled`) and only to a visitor in India --
 * the same country the site prices for, so the debug bar's country picker
 * tests it too. Nothing until that country is known, so the switch never
 * appears and then vanishes on a visitor abroad.
 */
export function hindiOffered({
  enabled,
  country,
  countryKnown,
}: {
  enabled: boolean;
  country: string | null | undefined;
  countryKnown: boolean;
}): boolean {
  return enabled && countryKnown && (country ?? "").toUpperCase() === "IN";
}

/** The language the wizard actually shows: a remembered Hindi choice is
 *  honoured only while Hindi is offered, so a device that switched in India
 *  reads English abroad, or once the clinic turns Hindi off. */
export function effectiveBookingLocale(chosen: BookingLocale, offered: boolean): BookingLocale {
  return offered ? chosen : "en";
}
