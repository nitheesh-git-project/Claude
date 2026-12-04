import { NextRequest, NextResponse } from "next/server";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { isSlotClosed, readTravelBufferMinutes, SLOT_NOT_OPEN_ERROR } from "@/lib/openHoursServer";
import { lookupServiceArea } from "@/lib/serviceAreaServer";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { requestTimeZoneOr } from "@/lib/timeZone";
import { beyondBookingHorizon, bookingHorizonError } from "@/lib/bookingHorizon";
import { readBookingHorizonDays } from "@/lib/bookingHorizonServer";
import { pricingForRequest } from "@/lib/countryPricingServer";
import { HOME_VISIT_OUTSIDE_INDIA_ERROR } from "@/lib/countryPricing";
import { normalizePincode, isValidPincodeShape } from "@/lib/homeVisitAreas";
import {
  approvePatientAfterPayment,
  isProfileActive,
  isPatientProfile,
  profileCheckUnavailable,
} from "@/lib/supabase/requireActiveProfile";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { bookHomeVisitSession } from "@/lib/bookHomeVisitSession";
import type { HomeVisitAddressPayload } from "@/app/api/home-visit/create-order/route";
import { mirrorEnsureEntitlement } from "@/lib/sessionCreditMirror";
import { resolveHomeVisitSaleOnServer } from "@/lib/homeVisitRatesServer";
import { homeVisitLeadTimeError, homeVisitLeadTimeHoursOrDefault, insideHomeVisitLeadTime } from "@/lib/homeVisitLeadTime";
import { CLINIC_TIMEZONE, isWholeHourSlot, NOT_WHOLE_HOUR_ERROR, resolveSlotInstant } from "@/lib/bookingSlots";

const MAX_LINE_LENGTH = 300;
const MAX_NOTES_LENGTH = 1000;

// Books a home visit paid for at the door instead of online. One step, not
// two: the prepaid flow needs a create-order/verify pair because a real
// payment gateway round-trip sits in between, but nothing external happens
// here, so the purchase, the address and the visit itself are all created
// in this single request.
export async function POST(request: NextRequest) {

  // Who is asking, before anything the caller sent is looked at. An
  // anonymous request is refused here rather than after body validation,
  // so an unauthenticated caller never drives this route's parsing and is
  // never told what shape the request should have been.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const { data: body, error: parseError } = await parseJsonBody<{
    /** The condition the visit is for -- what the wizard sends. */
    categoryId?: string;
    /** An old `?package=` link's price row (see create-order). */
    packageId?: string;
    address?: HomeVisitAddressPayload;
    slotDateTime?: string;
    timezone?: string;
    notes?: string;
    concern?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500/503.
  if (firstNonTextField(body, ["timezone", "notes", "concern", "categoryId", "packageId", "slotDateTime"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }

  const { categoryId, packageId, address, notes, concern } = body;
  // A real zone or the clinic's, for the whole-hour check and the stored row.
  const timezone = requestTimeZoneOr(body.timezone, CLINIC_TIMEZONE);
  // A zone-less wall time is read in the booking's zone, never the server's.
  const slotDateTime = body.slotDateTime ? resolveSlotInstant(body.slotDateTime, timezone) ?? "invalid" : undefined;
  if (!categoryId && !packageId) {
    return NextResponse.json({ error: "Missing categoryId" }, { status: 400 });
  }
  if (!address?.line1?.trim()) {
    return NextResponse.json({ error: "A street address is required." }, { status: 400 });
  }
  if (address.line1.length > MAX_LINE_LENGTH) {
    return NextResponse.json({ error: "That address line is too long." }, { status: 400 });
  }
  if (address.accessNotes && address.accessNotes.length > MAX_NOTES_LENGTH) {
    return NextResponse.json({ error: "Access notes are too long." }, { status: 400 });
  }
  if (notes && notes.length > MAX_NOTES_LENGTH) {
    return NextResponse.json(
      { error: `Notes must be ${MAX_NOTES_LENGTH} characters or less.` },
      { status: 400 }
    );
  }
  if (!slotDateTime) {
    return NextResponse.json({ error: "Missing slotDateTime" }, { status: 400 });
  }
  const slotTimestamp = new Date(slotDateTime).getTime();
  if (Number.isNaN(slotTimestamp)) {
    return NextResponse.json({ error: "Invalid slotDateTime" }, { status: 400 });
  }
  if (slotTimestamp <= Date.now()) {
    return NextResponse.json({ error: "The slot must be in the future" }, { status: 400 });
  }
  // Not further ahead than the clinic's booking window (bookingHorizon.ts).
  // The home-visit lead time. The picker never offers an hour inside it; a
  // forced call must not book one (QA Booking D2). Read here, before the
  // window, from the same setting the picker reads.
  {
    const { data: leadRow, error: leadError } = await createAdminClient()
      .from("site_settings")
      .select("home_visit_lead_time_hours")
      .maybeSingle();
    // An unreadable setting falls back to the default rather than waving the
    // slot through: a check that could not be run is not a check that passed.
    const leadHours = homeVisitLeadTimeHoursOrDefault(
      leadError ? null : (leadRow as { home_visit_lead_time_hours?: number | null } | null)?.home_visit_lead_time_hours
    );
    if (insideHomeVisitLeadTime(slotTimestamp, Date.now(), leadHours)) {
      return NextResponse.json({ error: homeVisitLeadTimeError(leadHours), code: "inside_lead_time" }, { status: 409 });
    }
  }
  {
    const horizonDays = await readBookingHorizonDays(createAdminClient());
    if (beyondBookingHorizon(slotTimestamp, Date.now(), horizonDays)) {
      return NextResponse.json(
        { error: bookingHorizonError(horizonDays), code: "beyond_booking_window" },
        { status: 409 }
      );
    }
  }
  // Slots start on the hour, everywhere -- checked in the zone the visit is
  // being booked in, since 6 PM IST is 12:30 UTC.
  if (!isWholeHourSlot(slotDateTime, timezone)) {
    return NextResponse.json({ error: NOT_WHOLE_HOUR_ERROR }, { status: 400 });
  }

  const pincode = normalizePincode(address.pincode);
  if (!isValidPincodeShape(pincode)) {
    return NextResponse.json({ error: "Enter a valid 6-digit pincode." }, { status: 400 });
  }


  // Same isProfileActive-not-Approved judgement as /api/home-visit/create-order
  // -- see that route's comment. Nothing here is any less true for a cash
  // booking: the address and the admin's later assignment are still the
  // real vetting, and requiring approval first would just lose the patient.
  const activeStanding = await isProfileActive(user.id);
  if (activeStanding === null) return profileCheckUnavailable();
  if (!activeStanding) {
    return NextResponse.json({ error: "Your account has been suspended." }, { status: 403 });
  }

  // Sessions are delivered to patients, and one account carries one role --
  // see isPatientProfile. The wizard says so; this is the same check for a
  // session cookie calling the route directly.
  const isPatient = await isPatientProfile(user.id);
  if (isPatient === null) return profileCheckUnavailable();
  if (!isPatient) {
    return NextResponse.json(
      { error: "This account can't book sessions. Sessions are booked under a patient account." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const [sale, { data: settingsRow }, areaLookup] = await Promise.all([
    resolveHomeVisitSaleOnServer(admin, { categoryId, packageId }),
    admin
      .from("site_settings")
      .select(
        "home_visit_enabled, home_visit_cash_enabled, home_visit_default_validity_days"
      )
      .maybeSingle(),
    lookupServiceArea(admin, pincode),
  ]);
  // A failed area read is "try again", never "we don't visit you".
  if (!areaLookup.ok) {
    return NextResponse.json(
      { error: "We couldn't check that pincode just now. Please try again." },
      { status: 503 }
    );
  }
  const area = areaLookup.area;

  if (settingsRow?.home_visit_enabled !== true) {
    return NextResponse.json(
      { error: "Home visits aren't available right now." },
      { status: 403 }
    );
  }
  // Outside India home visits are off unless an admin has allowed them
  // (Catalog -> Countries & currency). The country is the request's own.
  if (!(await pricingForRequest(admin, request, { patientId: user.id })).homeVisitsOffered) {
    return NextResponse.json({ error: HOME_VISIT_OUTSIDE_INDIA_ERROR }, { status: 403 });
  }
  // Defaults to true (DEFAULT_ADMIN_SETTINGS.homeVisitCashEnabled) -- only
  // an explicit false turns it off, same convention as every other toggle
  // parsed by parseAdminSettings.
  if (settingsRow?.home_visit_cash_enabled === false) {
    return NextResponse.json(
      { error: "Paying at the door isn't available right now - please pay online instead." },
      { status: 403 }
    );
  }
  // Same resolution as the prepaid route, from the server's own rows: one
  // visit for the condition at its home-visit price. An old link to a course
  // of visits is refused with the programme sentence on both paths, because
  // paying at the door is a payment method, not a different product.
  if (!sale.ok) {
    return NextResponse.json({ error: sale.error }, { status: sale.status });
  }
  const rate = sale.rate;
  if (!area) {
    return NextResponse.json(
      { error: "We don't currently visit that pincode. Please check it and try again." },
      { status: 400 }
    );
  }

  // Somebody has to be able to make it, with the clinic's travel time kept
  // clear around their other visits -- the rule the wizard's calendar
  // offers by (openHours.ts). Checked before the purchase row exists, so a
  // refused time leaves nothing behind. Unreadable is not closed.
  if (
    await isSlotClosed(admin, slotDateTime, {
      durationMinutes: rate.durationMinutes ?? BASE_DURATION_MINUTES,
      bufferMinutes: await readTravelBufferMinutes(admin),
    })
  ) {
    return NextResponse.json({ error: SLOT_NOT_OPEN_ERROR, code: "slot_not_open" }, { status: 409 });
  }

  let addressId: string | null = null;
  let addressNotSaved = false;
  if (address.saveToAddressBook !== false) {
    const { data: saved, error: saveError } = await admin
      .from("patient_addresses")
      .insert({
        patient_id: user.id,
        label: address.label?.trim() || null,
        line1: address.line1.trim(),
        line2: address.line2?.trim() || null,
        landmark: address.landmark?.trim() || null,
        city: address.city?.trim() || null,
        state: address.state?.trim() || null,
        pincode,
        area_id: area.id,
        latitude: address.latitude ?? null,
        longitude: address.longitude ?? null,
        map_place_id: address.mapPlaceId?.trim() || null,
        contact_phone: address.contactPhone?.trim() || null,
        access_notes: address.accessNotes?.trim() || null,
      })
      .select("id")
      .maybeSingle();
    addressId = saved?.id ?? null;
    // Not a reason to refuse the booking -- the visit carries its own copy
    // of the address -- but the patient asked for it to be remembered, so
    // they are told it was not rather than finding it missing next time.
    if (saveError || !saved) {
      console.error("home-visit/book-cash: could not save address", user.id, saveError?.message);
      addressNotSaved = true;
    }
  }

  // A price row carries no validity of its own; the clinic-wide default in
  // Settings decides when an unused visit lapses.
  const validityDays =
    settingsRow?.home_visit_default_validity_days ??
    DEFAULT_ADMIN_SETTINGS.homeVisitDefaultValidityDays;
  const expiresAt = new Date(Date.now() + validityDays * 86_400_000).toISOString();

  const { data: purchase, error: insertError } = await admin
    .from("home_visit_package_purchases")
    .insert({
      patient_id: user.id,
      package_id: rate.packageId,
      visit_count: 1,
      // Stored as the reference price even though nothing has been charged
      // -- bookHomeVisitSession() always reads amount_paid_paise to derive
      // the per-visit fee, for both payment modes. payment_status stays the
      // column default ('unpaid'), which is what actually marks this as
      // money not yet received.
      amount_paid_paise: rate.pricePaise,
      travel_fee_paise: area.travel_fee_paise,
      payment_mode: "cash_on_visit",
      default_address_id: addressId,
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (insertError || !purchase) {
    console.error("Failed to create cash home visit purchase row", insertError);
    return NextResponse.json(
      { error: "Could not book this visit. Please try again." },
      { status: 500 }
    );
  }

  // A cash-on-visit purchase never becomes payment_status 'paid' -- it sits
  // unpaid for its whole life with real confirmed visits hanging off it --
  // so it would never reach either verify route. Its entitlement is created
  // here instead, before the first visit is booked below.
  await mirrorEnsureEntitlement(admin, { homeVisitPurchaseId: purchase.id });

  try {
    await admin.from("home_visit_purchase_events").insert({
      purchase_id: purchase.id,
      event_type: "purchased",
      actor_id: user.id,
      detail: { paymentMode: "cash_on_visit", travelFeePaise: area.travel_fee_paise, expiresAt },
    });
  } catch (eventError) {
    console.error("Failed to log purchased event for cash home visit purchase", purchase.id, eventError);
  }

  const result = await bookHomeVisitSession(admin, {
    purchase: {
      id: purchase.id,
      patient_id: user.id,
      visit_count: 1,
      visits_used: 0,
      amount_paid_paise: rate.pricePaise,
      travel_fee_paise: area.travel_fee_paise,
      payment_mode: "cash_on_visit",
      payment_status: "unpaid",
      status: "active",
      expires_at: expiresAt,
      locked_therapist_id: null,
    },
    slotDateTime,
    timezone,
    notes,
    concern: concern || sale.categoryTitle || undefined,
    categoryId: sale.categoryId,
    actorId: user.id,
    visitDurationMinutes: rate.durationMinutes,
    address: {
      id: addressId,
      label: address.label ?? null,
      line1: address.line1.trim(),
      line2: address.line2 ?? null,
      landmark: address.landmark ?? null,
      city: address.city ?? null,
      state: address.state ?? null,
      pincode,
      latitude: address.latitude ?? null,
      longitude: address.longitude ?? null,
      map_place_id: address.mapPlaceId ?? null,
      contact_phone: address.contactPhone ?? null,
      access_notes: address.accessNotes ?? null,
      area_id: area.id,
    },
  });

  if (!result.success) {
    // The purchase exists either way (nothing was charged, so there is
    // nothing to roll back financially) -- only the visit itself could not
    // be scheduled. Say so rather than implying the whole booking failed.
    return NextResponse.json({
      success: true,
      visitBooked: false,
      homeVisitPurchaseId: purchase.id,
      visitBookingError: result.error,
      ...(addressNotSaved ? { addressNotSaved: true } : {}),
    });
  }

  // A booked cash visit is a commitment to pay at the door, so a new
  // patient's account opens now, as it would after an online payment.
  await approvePatientAfterPayment(user.id);

  return NextResponse.json({
    success: true,
    visitBooked: true,
    homeVisitPurchaseId: purchase.id,
    appointmentId: result.appointmentId,
    ...(addressNotSaved ? { addressNotSaved: true } : {}),
  });
}
