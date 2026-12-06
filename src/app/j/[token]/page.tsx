import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatClinicDate, formatClinicTime } from "@/lib/formatDateTime";
import { resolveJoinLink } from "@/lib/joinLinkServer";
import JoinLinkRetry from "@/components/patient/JoinLinkRetry";

export const metadata: Metadata = {
  title: "Join your session | MoveRestore",
  robots: { index: false, follow: false },
};

// The one-tap Join link from the hour-before reminder (src/lib/joinLink.ts).
// Inside the join window it goes straight to the call; otherwise it says when
// the call opens and nothing else -- no name, no condition, no therapist --
// because whoever holds the message can open this page.
export default async function JoinLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { verdict, nowMs, slotMs } = await resolveJoinLink(decodeURIComponent(token));
  if (verdict.kind === "unavailable") return <Unavailable />;
  if (verdict.kind === "open") redirect(verdict.meetLink);
  if (verdict.kind === "closed") return <Closed />;
  if (verdict.kind === "preparing") {
    return (
      <Frame title="Your call is being set up">
        <p>It will open by itself in a few seconds. Keep this page open.</p>
        <JoinLinkRetry atMs={nowMs + 15_000} />
      </Frame>
    );
  }
  const sameDay = formatClinicDate(verdict.opensAtMs) === formatClinicDate(nowMs);
  return (
    <Frame title={`Your session starts at ${formatClinicTime(slotMs)}`}>
      <p>
        Your call opens at <strong>{formatClinicTime(verdict.opensAtMs)}</strong>
        {sameDay ? "" : ` on ${formatClinicDate(verdict.opensAtMs)}`}. Keep this page open and it will join by itself,
        or tap the link in your message again then.
      </p>
      <JoinLinkRetry atMs={verdict.opensAtMs} />
    </Frame>
  );
}

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main-content" className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-4 px-6 py-16 text-center">
      <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-teal-50 text-teal-700">
        <i className="fa-solid fa-video text-xl" />
      </span>
      <h1 className="font-display text-2xl font-bold text-slate-900">{title}</h1>
      <div className="space-y-3 text-base leading-relaxed text-slate-600">{children}</div>
    </main>
  );
}

function Closed() {
  return (
    <Frame title="This link has closed">
      <p>Join links work only around the time of the session they were sent for.</p>
      <p>
        <Link href="/patient/dashboard/sessions" className="font-semibold text-teal-700 underline underline-offset-2">
          Open your sessions
        </Link>{" "}
        to join or book from there.
      </p>
    </Frame>
  );
}

function Unavailable() {
  return (
    <Frame title="We couldn't check your session just now">
      <p>
        Please try again in a moment, or{" "}
        <Link href="/patient/dashboard/sessions" className="font-semibold text-teal-700 underline underline-offset-2">
          join from your sessions
        </Link>
        .
      </p>
    </Frame>
  );
}
