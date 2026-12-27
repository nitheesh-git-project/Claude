"use client";

import { useCallback, useState } from "react";
import QrCode from "@/components/patient/QrCode";
import QrPoster from "@/components/hospital/QrPoster";
import { useToast } from "@/lib/toast";

/**
 * The hospital's own QR and short link (/r/<code>): a patient scans it at the
 * desk and signs up with the referral code already filled in, so the
 * hospital is credited without filling in a referral at all. Print gives a
 * one-page poster (QrPoster), not this page.
 */
export default function SelfReferralQr({ link, hospitalName }: { link: string; hospitalName: string }) {
  const { show } = useToast();
  const [printing, setPrinting] = useState(false);
  const donePrinting = useCallback(() => setPrinting(false), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      show("Link copied.", "success");
    } catch {
      show("Couldn't copy - press and hold the link to copy it.", "info");
    }
  }
  return (
    <div data-testid="self-referral-qr" className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left lg:flex-col lg:text-center">
      <QrCode text={link} label={`QR code that opens MoveRestore sign-up, referred by ${hospitalName}`} size={176} />
      <div className="min-w-0 space-y-2">
        <p className="text-base font-semibold text-slate-800">Patients scan this to sign up, already referred by you.</p>
        <p className="text-sm text-slate-600">
          Put it at your front desk or physiotherapy ward. Every patient who signs up through it counts as your referral.
        </p>
        <p className="break-all font-mono text-sm text-slate-700">{link}</p>
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start lg:justify-center">
          <button type="button" onClick={copy} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Copy link
          </button>
          <button type="button" onClick={() => setPrinting(true)} className="min-h-11 rounded-lg border border-teal-700 bg-white px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50">
            Print the poster
          </button>
        </div>
      </div>
      {printing && <QrPoster link={link} hospitalName={hospitalName} onDone={donePrinting} />}
    </div>
  );
}
