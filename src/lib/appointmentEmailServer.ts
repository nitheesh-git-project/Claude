import "server-only";
import { emailOrigin } from "@/lib/emailOrigin";
import { joinLinkFor } from "@/lib/joinLinkServer";
import { joinHeldForPayment, type SessionActionRow } from "@/lib/sessionPatientActions";
import type { BookingFacts } from "@/lib/bookingEmails";
import { after } from "next/server";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { deliverEmail } from "@/lib/emailServer";
import { deliverWhatsApp } from "@/lib/whatsappServer";
import { bookingCancelledMessage, bookingConfirmedMessage, bookingReceivedMessage, reminderMessage } from "@/lib/whatsappTemplates";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { parseAdminSettings } from "@/lib/adminSettings";
import { formatClinicDateTimeWithZone } from "@/lib/formatDateTime";
import {
  bookingCancelledEmail,
  bookingConfirmedEmail,
  bookingPaymentOf,
  bookingReceivedEmail,
  bookingReminderEmail,
  cancelRefundOf,
  payLaterDeclinedEmail,
  cancellationIsWorthEmailing,
  sessionModeOf,
  type AppointmentEmailRow,
  type ReminderEvent,
} from "@/lib/bookingEmails";

// Sends the booking emails (bookingEmails.ts) for one appointment, ONCE each:
// received, confirmed, cancelled, and the two reminders (bookingReminders.ts).
//
// Once: the payment callback and Razorpay's webhook can both confirm the
// same booking, and both claims succeed (the claim accepts `confirmed`), so
// "the claim won" is not "this is the first time". The guard is a row in
// `appointment_emails` keyed on (appointment, event): the insert is the
// claim, and only the request whose insert lands sends. A skipped or failed
// send keeps its row -- switching emails back on later does not mail old
// bookings, and Settings -> Emails lists what happened.
//
// After the response: `after()` runs the work once the route has answered,
// so a slow mail provider never holds up a payment or a cancellation. Outside
// a request (a script, a test) it runs inline instead. Never throws.

export type AppointmentEmailEvent = "received" | "confirmed" | "cancelled" | "pay_later_declined" | ReminderEvent;

type AdminClient = ReturnType<typeof createAdminClient>;

export function queueAppointmentEmail(appointmentId: string, event: AppointmentEmailEvent, options: { byClinic?: boolean } = {}): void {
  const work = () => sendAppointmentEmailOnce(appointmentId, event, options).catch(() => undefined);
  try {
    after(work);
  } catch {
    void work();
  }
}

export async function siteOrigin(): Promise<string> {
  try {
    const h = await headers();
    // Only the clinic's own domains: a caller-chosen Host would otherwise
    // put its own domain into links the clinic emails to other people.
    return emailOrigin(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"), process.env);
  } catch {
    // Not inside a request.
  }
  return emailOrigin(null, null, process.env);
}

async function claimOnce(admin: AdminClient, appointmentId: string, event: AppointmentEmailEvent): Promise<boolean> {
  const { data, error } = await admin
    .from("appointment_emails")
    .upsert({ appointment_id: appointmentId, event }, { onConflict: "appointment_id,event", ignoreDuplicates: true })
    .select("appointment_id");
  // A database without the table, or a failed write: send nothing rather
  // than risk sending twice.
  if (error) return false;
  return (data ?? []).length > 0;
}

export async function sendAppointmentEmailOnce(
  appointmentId: string,
  event: AppointmentEmailEvent,
  options: { byClinic?: boolean } = {}
): Promise<void> {
  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from("appointments")
    .select(
      "id, patient_id, therapist_id, status, slot_time, duration_minutes, visit_mode, payment_status, payment_terms, amount_paid_paise, amount_due_paise, package_purchase_id, home_visit_purchase_id, refund_status, refund_amount_paise"
    )
    .eq("id", appointmentId)
    .maybeSingle();
  if (error || !row || !row.slot_time) return;
  const appointment = row as AppointmentEmailRow & {
    patient_id: string;
    therapist_id: string | null;
    slot_time: string;
    duration_minutes: number | null;
  };

  if (event === "cancelled" && !cancellationIsWorthEmailing(appointment)) return;
  // A confirmation or a reminder is only for a session that is (still)
  // confirmed: a reminder for one cancelled since would be wrong.
  if (event !== "received" && event !== "cancelled" && event !== "pay_later_declined" && appointment.status !== "confirmed") return;
  // A pay-later decline is only worth sending while the booking still waits
  // to be paid -- not once it has been cancelled or paid since.
  if (event === "pay_later_declined" && (appointment.status !== "requested" || appointment.payment_status === "paid")) return;
  if (!(await claimOnce(admin, appointmentId, event))) return;

  const ids = [appointment.patient_id, ...(appointment.therapist_id ? [appointment.therapist_id] : [])];
  const { data: people } = await admin.from("profiles").select("id, full_name, email, phone").in("id", ids);
  const patient = (people ?? []).find((p) => p.id === appointment.patient_id);
  if (!patient) return;
  const to = (patient.email as string | null) ?? null;
  // WhatsApp goes beside the email, on the same claim (once each); it has
  // its own switches and needs the patient's own yes (whatsappServer.ts).
  const whatsappTo = { id: patient.id as string, email: to, phone: (patient.phone as string | null) ?? null };
  const therapist = appointment.therapist_id ? (people ?? []).find((p) => p.id === appointment.therapist_id) : null;

  const { brand } = await getLayoutSettings();
  const origin = await siteOrigin();
  const site = { siteName: parseAdminSettings(brand).siteName, siteUrl: origin };
  const name = (patient.full_name as string | null)?.trim() || "there";
  const when = formatClinicDateTimeWithZone(appointment.slot_time);
  const dashboardUrl = `${origin}/patient/dashboard`;

  if (event === "cancelled") {
    const cancelFacts = {
      name,
      when,
      mode: sessionModeOf(appointment),
      byClinic: !!options.byClinic,
      refund: cancelRefundOf(appointment),
      dashboardUrl,
    };
    await Promise.all([
      to ? deliverEmail(to, bookingCancelledEmail(site, cancelFacts), { kind: "cancellation" }) : null,
      deliverWhatsApp(whatsappTo, bookingCancelledMessage(cancelFacts), "cancellation"),
    ]);
    return;
  }
  const facts: BookingFacts = {
    name,
    when,
    durationMinutes: appointment.duration_minutes,
    mode: sessionModeOf(appointment),
    therapistName: (therapist?.full_name as string | null)?.trim() || null,
    payment: bookingPaymentOf(appointment),
    dashboardUrl,
  };
  if (event === "pay_later_declined") {
    // Email only. A WhatsApp message would need a template Meta has
    // approved, and the dashboard says the same thing in the meantime.
    const { data: declined } = await admin
      .from("appointments")
      .select("pay_later_decline_reason")
      .eq("id", appointmentId)
      .maybeSingle();
    const reason = (declined?.pay_later_decline_reason as string | null)?.trim();
    if (!to || !reason) return;
    await deliverEmail(to, payLaterDeclinedEmail(site, { ...facts, reason }), { kind: "booking" });
    return;
  }
  if (event === "reminder_24h" || event === "reminder_1h") {
    // The hour-before reminder of a video session that can be joined carries
    // the one-tap Join link (joinLink.ts). Held for payment: no link -- the
    // dashboard's Pay is the step, and the /j page would refuse anyway.
    const joinUrl =
      event === "reminder_1h" &&
      !joinHeldForPayment({ ...appointment, payment_status: String(appointment.payment_status ?? "") } as SessionActionRow)
        ? joinLinkFor(origin, { ...appointment, id: appointmentId })
        : null;
    if (joinUrl) facts.joinUrl = joinUrl;
    await Promise.all([
      to ? deliverEmail(to, bookingReminderEmail(site, facts, event), { kind: "reminder" }) : null,
      deliverWhatsApp(whatsappTo, reminderMessage(facts, event), "reminder"),
    ]);
    return;
  }
  const email = event === "confirmed" ? bookingConfirmedEmail(site, facts) : bookingReceivedEmail(site, facts);
  const message = event === "confirmed" ? bookingConfirmedMessage(facts) : bookingReceivedMessage(facts);
  await Promise.all([to ? deliverEmail(to, email, { kind: "booking" }) : null, deliverWhatsApp(whatsappTo, message, "booking")]);
}
