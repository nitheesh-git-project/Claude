import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isProfileActive, isPatientProfile, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { readAppointmentServicePrice } from "@/lib/appointmentPriceServer";
import { pricingForRequest } from "@/lib/countryPricingServer";
import { priceForCountry } from "@/lib/countryPricing";
import { previewPromoCode } from "@/lib/promoCodesServer";
import { readFirstTimerPromoRules, readPromoCodesEnabled } from "@/lib/acquisitionSettings";
import { countPriorCommittedSessions } from "@/lib/priorSessionsServer";
import { isFirstSessionEligible } from "@/lib/discounts";
import { FIRST_TIMER_PROMO_REFUSAL } from "@/lib/promoCodes";
import { isWellFormedPromoCode } from "@/lib/promoCodes";
import { enforceRateLimit } from "@/lib/rateLimitServer";

// What a code would do, before the patient commits to paying.
//
// A read, deliberately: nothing is claimed here and nothing is held. The
// authority is `claim_promo_code()`, called from /api/razorpay/create-order
// under a row lock, because a cap of 100 has to mean roughly 100 even when
// forty people are at checkout at once and a count taken a moment earlier
// does not do that.
//
// So this route can be a moment out of date and that is fine -- nothing has
// been promised yet. What it must not be is *differently* out of date from
// the order that follows, which is why both work from
// readAppointmentServicePrice rather than each deriving a price of their
// own.
/** A uuid no row can carry, for the "no booking yet" preview. */
const EXCLUDES_NOTHING = "00000000-0000-0000-0000-000000000000";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Keyed on the account, which is the one identifier the person being
  // limited cannot change -- an IP can be rotated, and this is the limit
  // standing in front of money. It falls back to the IP for an anonymous
  // caller, which `/api/appointments/quote` and the promo preview both
  // answer on purpose (a self-signup patient has no account at step 3).
  // Placed after the session is read rather than at the top of the handler
  // for that reason, and still before the body is parsed.
  const limited = await enforceRateLimit(request, "checkout", {
    identifier: user?.id ?? null,
  });
  if (limited) return limited;


  // Open to a signed-out visitor for a **category-only** preview, the same
  // reason /api/appointments/quote is: at step 3 of the wizard a self-signup
  // patient has no account yet, and a code they cannot check until after
  // they have paid is a code they will not use. Such a preview answers for a
  // new patient and skips the per-patient cap, which needs an account to
  // count against. The **claim** at checkout re-asks every rule against the
  // real account and refuses rather than charging a different figure.
  if (user) {
    const activeStanding = await isProfileActive(user.id);
    if (activeStanding === null) return profileCheckUnavailable();
    if (!activeStanding) {
      return NextResponse.json({ error: "Your account has been suspended." }, { status: 403 });
    }
    // Same rule as the four purchase routes: one account carries one role,
    // and a session is delivered to a patient.
    const isPatient = await isPatientProfile(user.id);
    if (isPatient === null) return profileCheckUnavailable();
    if (!isPatient) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
    categoryId?: string;
    code?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read: a number here reached `.trim()` and answered 500.
  if (firstNonTextField(body, ["appointmentId", "categoryId", "code"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }

  // Either an existing booking or the category the wizard is about to book.
  // Both are needed: the wizard has no appointment yet at the point a
  // patient types a code (the row is created and paid for in one step), and
  // the dashboard's Pay Now has an appointment and no category. A preview
  // that only worked for one of them would put the field on the screen where
  // it is least useful.
  const appointmentId = body.appointmentId?.trim();
  const categoryId = body.categoryId?.trim();
  const code = (body.code ?? "").trim();
  if (!appointmentId && !categoryId) {
    return NextResponse.json({ error: "Missing appointmentId or categoryId" }, { status: 400 });
  }
  // Refused on shape before the database is asked, so a field of gibberish
  // costs no query -- and the patient gets the same sentence either way.
  if (!isWellFormedPromoCode(code)) {
    return NextResponse.json({ applies: false, message: "That code isn't recognised." });
  }

  const admin = createAdminClient();
  if (!(await readPromoCodesEnabled(admin))) {
    return NextResponse.json({ applies: false, message: "That code isn't recognised." });
  }
  // A new patient may use a code only when an admin lets them (Money ->
  // Costs). The same test the checkout quote applies, so the preview never
  // promises what the order will refuse.
  const rules = await readFirstTimerPromoRules(admin);
  if (!rules.firstTimersEnabled) {
    const isNew = user ? isFirstSessionEligible(await countPriorCommittedSessions(admin, user.id)) : true;
    if (isNew) return NextResponse.json({ applies: false, message: FIRST_TIMER_PROMO_REFUSAL });
  }

  // A real booking belongs to somebody, and only they may ask about it.
  if (appointmentId && !user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  let priceCategoryId: string | null = categoryId ?? null;
  if (appointmentId && user) {
    // RLS already scopes this to the caller's own rows; the patient_id
    // filter is the explicit version, so a mismatch answers 404 rather than
    // a blank.
    const { data: appointment } = await supabase
      .from("appointments")
      .select("id, category_id, payment_status")
      .eq("id", appointmentId)
      .eq("patient_id", user.id)
      .maybeSingle();
    if (!appointment) {
      return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
    }
    if (appointment.payment_status === "paid") {
      return NextResponse.json({ error: "This booking is already paid" }, { status: 400 });
    }
    priceCategoryId = appointment.category_id;
  }

  // Priced for the request's country exactly as the checkout quote is, so a
  // percentage code previews the same discount the quote will then show.
  const { pricing } = await pricingForRequest(admin, request, { patientId: user?.id ?? null });
  const basePricePaise = await readAppointmentServicePrice(admin, priceCategoryId);
  const listPricePaise = pricing ? priceForCountry(basePricePaise, pricing).chargePaise : basePricePaise;
  const result = await previewPromoCode(admin, {
    code,
    patientId: user?.id ?? null,
    // With no booking yet there is nothing to exclude from the claim count,
    // and a uuid that matches nothing is the honest way to say so.
    appointmentId: appointmentId ?? EXCLUDES_NOTHING,
    listPricePaise,
  });

  if (!result.ok) {
    return NextResponse.json({ applies: false, message: result.message });
  }
  return NextResponse.json({
    applies: true,
    code: result.code,
    listPricePaise,
    discountPaise: result.outcome.discountPaise,
    payablePaise: result.outcome.payablePaise,
    pricing,
  });
}
