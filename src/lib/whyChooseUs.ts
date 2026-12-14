// "Why choose us" and "The real benefits": the two bands above the mission
// and vision, on the home page (short) and on /mission (in full).
//
// Every line is a claim the product itself keeps -- a health profile per
// specialty, the Pain Map and a summary after each session (the
// therapist's own session notes stay private), video or a home visit, the
// language picked at booking, the price quoted before paying -- so none of it
// can drift into a promise the platform does not make. The deliberate
// difference from "What we promise" (src/lib/mission.ts): those are rules
// the platform enforces; these are the reasons a person would pick it.
//
// No figure that an admin sets is written here (the refund window, the lead
// time): those live in site_settings, and a number in marketing copy is the
// first thing to go stale when one changes.

export type WhyItem = {
  key: string;
  icon: string;
  title: string;
  /** One line: what the home page shows. */
  line: string;
  /** How the platform actually does it: added on /mission. */
  detail: string;
};

export type BenefitItem = {
  key: string;
  icon: string;
  title: string;
  line: string;
  detail: string;
};

export const WHY_CHOOSE_US: WhyItem[] = [
  {
    key: "physios",
    icon: "fa-user-doctor",
    title: "Qualified physiotherapists",
    line: "A physiotherapist runs every session. Never a bot, never a video course.",
    detail:
      "Each therapist's credentials are checked before they can see a single patient, and you can read their profile before you book.",
  },
  {
    key: "profile",
    icon: "fa-notes-medical",
    title: "A profile for your kind of care",
    line: "Orthopaedic, neurological and paediatric care each ask what matters for them.",
    detail:
      "Your health profile is built for your specialty, so the questions about a sore knee are not the questions about a stroke or a growing child.",
  },
  {
    key: "plan",
    icon: "fa-clipboard-check",
    title: "A plan written for you",
    line: "Your exercises come from your assessment, not a template.",
    detail:
      "After watching you move, your physiotherapist writes a care plan with the sessions and exercises you need - and changes it as you change.",
  },
  {
    key: "progress",
    icon: "fa-chart-line",
    title: "Progress you can see",
    line: "Pain scores, the Pain Map and session summaries show how you are changing.",
    detail:
      "Mark where it hurts on the Pain Map, rate it, and get a short summary after each session and your exercise plan in one place.",
  },
  {
    key: "modes",
    icon: "fa-house-medical",
    title: "Screen or doorstep",
    line: "Video from anywhere, or the same team at your home.",
    detail:
      "Start on video, or book a home visit where we cover your pincode - confirmed before you pay, and paid online or, where offered, in cash at the door.",
  },
  {
    key: "language",
    icon: "fa-language",
    title: "In your language",
    line: "Choose the language you are most at ease in when you book.",
    detail:
      "Describing pain is hard enough. Pick your language at booking and it is used to match you with a physiotherapist who speaks it.",
  },
];

/** The "Screen or doorstep" card, said honestly: while home visits cannot be
 *  booked (switched off, or no area served yet) the card is about video only.
 *  It used to promise "the same team at your home" under a Home page that said
 *  "coming soon". */
export function whyChooseUsFor(homeVisitBookable: boolean): WhyItem[] {
  if (homeVisitBookable) return WHY_CHOOSE_US;
  return WHY_CHOOSE_US.map((item) =>
    item.key === "modes"
      ? {
          ...item,
          title: "Screen, wherever you are",
          line: "Video from your sofa, your office or a hotel room.",
          detail:
            "Every session is a live video call with your physiotherapist. Home visits will be added once we serve your area, and this page will say so when they are.",
        }
      : item
  );
}

/**
 * Which tiles span two of the bento's three columns, so every row is full.
 * All six: wide + narrow, narrow + wide, narrow + wide. Five (one omitted):
 * the first wide beside one narrow, then three narrow. Any other count is
 * laid out plainly, one column each.
 */
export function whyChooseUsWide(keys: string[]): Set<string> {
  if (keys.length === 6) return new Set([keys[0], keys[3], keys[5]]);
  if (keys.length === 5) return new Set([keys[0]]);
  return new Set();
}

export const REAL_BENEFITS: BenefitItem[] = [
  {
    key: "no-travel",
    icon: "fa-couch",
    title: "No travel, no waiting room",
    line: "Nothing to drive to on the days it hurts to move.",
    detail:
      "Join from your sofa, your office or a hotel room. The time you would spend getting to a clinic goes into your recovery instead.",
  },
  {
    key: "your-time",
    icon: "fa-clock",
    title: "Times that fit your day",
    line: "Book a slot that suits you, in your own timezone.",
    detail:
      "Early mornings, lunch breaks, evenings: pick the hour that works, and it is shown in your own timezone so nothing gets lost in translation.",
  },
  {
    key: "expert-eyes",
    icon: "fa-eye",
    title: "Expert eyes on your form",
    line: "A physiotherapist watches you move and corrects it as you go.",
    detail:
      "Most exercises fail on technique, not effort. Being watched live is what turns a sheet of exercises into ones that work.",
  },
  {
    key: "clear-price",
    icon: "fa-indian-rupee-sign",
    title: "Clear, upfront pricing",
    line: "You see the full price before you pay, with nothing added later.",
    detail:
      "Discounts are applied before checkout, and cancelling in good time gets your money back - the window is stated on the booking screen.",
  },
  {
    key: "adapts",
    icon: "fa-arrows-rotate",
    title: "A plan that keeps up with you",
    line: "Your plan changes as you do, session to session.",
    detail:
      "Your physiotherapist's notes from each session shape the next one, so the plan moves on when you are ready rather than when a template says so.",
  },
  {
    key: "keep-going",
    icon: "fa-fire",
    title: "Easier to keep going",
    line: "Sessions, plan and session summaries live in one dashboard.",
    detail:
      "Recovery is won by turning up. Everything you need for the next session is in one place, with the same physiotherapist each time.",
  },
];
