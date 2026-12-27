"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import QrCode from "@/components/patient/QrCode";

/**
 * The partner's wall poster: one A4 page with nothing on it but the code and
 * how to use it. Mounted on <body> only while it is being printed, and
 * `.print-poster` (globals.css) hides everything else on paper - printing the
 * page itself gave the whole referral form over two sheets. Never on screen.
 */
export default function QrPoster({ link, hospitalName, onDone }: { link: string; hospitalName: string; onDone: () => void }) {
  useEffect(() => {
    window.addEventListener("afterprint", onDone);
    // Next frame: the poster has to be laid out before the print dialog
    // takes its picture of the page.
    const frame = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", onDone);
    };
  }, [onDone]);

  return createPortal(
    <div className="print-poster" data-testid="qr-poster" aria-hidden>
      <p className="print-poster-brand">MoveRestore Physiotherapy</p>
      <p className="print-poster-title">Need physiotherapy?</p>
      <p className="print-poster-lead">Scan to see a physiotherapist.</p>
      <QrCode text={link} label={`QR code that opens MoveRestore sign-up, referred by ${hospitalName}`} size={420} />
      <ol className="print-poster-steps">
        <li>Point your phone&apos;s camera at the code.</li>
        <li>Tap the link that appears.</li>
        <li>Sign up and book your session.</li>
      </ol>
      <p className="print-poster-link">{link.replace(/^https?:\/\//, "")}</p>
      <p className="print-poster-from">Shared with you by {hospitalName}</p>
    </div>,
    document.body
  );
}
