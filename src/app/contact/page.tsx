import type { Metadata } from "next";
import Link from "@/components/system/ProgressLink";
import PageHero, { type HeroCta } from "@/components/marketing/PageHero";
import Section from "@/components/marketing/Section";
import { Stagger, StaggerItem } from "@/components/motion/primitives";
import { WhatsAppGlyph } from "@/components/visuals/BrandGlyphs";
import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { contactChannels, type ContactChannel } from "@/lib/contactChannels";
import { getLayoutSettings } from "@/lib/siteSettingsCache";

export const metadata: Metadata = {
  title: "Contact",
  description: "WhatsApp, call or email the clinic. A real person reads every message.",
};

// The numbers and the address are admin settings (Brand & Contact Details).
export const revalidate = 300;

const BOOK: HeroCta = { href: "/book", label: "Book a video session", icon: "fa-calendar-check" };

// Where the questions that are not "how do I reach you" go. Each line is a
// card body, so the IconCard word budget applies: ten words.
const ELSEWHERE = [
  {
    href: "/faq",
    icon: "fa-circle-question",
    title: "Common questions",
    body: "Cost, refunds and what a session is like.",
    action: "Read the FAQ",
  },
  {
    href: "/grievances",
    icon: "fa-scale-balanced",
    title: "Raise a complaint",
    body: "A formal complaint, handled by our grievance officer.",
    action: "Open the complaints page",
  },
  {
    href: "/privacy",
    icon: "fa-shield-halved",
    title: "Your data",
    body: "How we keep your health records private.",
    action: "Read the privacy policy",
  },
] as const;

function ChannelIcon({ channel }: { channel: ContactChannel }) {
  if (channel.key === "whatsapp") return <WhatsAppGlyph className="h-5 w-5" />;
  return <i className={`fa-solid ${channel.key === "call" ? "fa-phone" : "fa-envelope"}`} aria-hidden="true" />;
}

/**
 * Every way to reach the clinic, on one page a patient can be sent to.
 *
 * Deliberately outside MARKETING_PAGES: it is not a page anyone reads to
 * decide whether to book, so the header and the Explore bands do not
 * advertise it. The footer's Contact column links here, and search engines
 * list it. Only channels an admin has filled in are shown -- see
 * src/lib/contactChannels.ts.
 */
export default async function ContactPage() {
  let brand = DEFAULT_ADMIN_SETTINGS;
  try {
    brand = parseAdminSettings((await getLayoutSettings()).brand);
  } catch {
    // The defaults carry the clinic's email; the placeholder numbers drop out.
  }
  const channels = contactChannels(brand);
  // The hero points down to the cards rather than at one channel: a wa.me
  // or tel: link is not a page, and the hero's buttons are page links.
  const primary: HeroCta =
    channels.length > 0 ? { href: "#reach-us", label: "Ways to reach us", icon: "fa-comments" } : BOOK;

  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Talk to a real person"
        subtitle="WhatsApp, call or email - whichever is easiest for you."
        primary={primary}
        secondary={channels.length > 0 ? { href: BOOK.href, label: BOOK.label } : { href: "/faq", label: "Read common questions" }}
        photoId="step-book"
        alt="A patient on her sofa, smiling as she messages the clinic on her phone"
      />

      <Section id="reach-us" tone="tint" eyebrow="Reach us" title="Pick the way that suits you">
        {channels.length > 0 ? (
          <Stagger className={`mx-auto grid max-w-5xl gap-5 ${channels.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
            {channels.map((channel) => (
              <StaggerItem key={channel.key} className="h-full">
                <a
                  href={channel.href}
                  {...(channel.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  // The visible words lead the name, in the order shown (WCAG 2.5.3).
                  aria-label={`${channel.title} ${channel.value} - ${channel.action}${channel.newTab ? " (opens in a new tab)" : ""}`}
                  className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-teal-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <span
                    className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl ${
                      channel.key === "whatsapp" ? "bg-emerald-50 text-emerald-700" : "bg-teal-50 text-teal-700"
                    }`}
                  >
                    <ChannelIcon channel={channel} />
                  </span>
                  <h3 className="font-display text-[15px] font-bold text-slate-900">{channel.title}</h3>
                  <p className="mt-1.5 break-all text-base font-semibold text-slate-700">{channel.value}</p>
                  <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-semibold text-teal-700 group-hover:text-teal-800">
                    {channel.action}
                    <i className="fa-solid fa-arrow-right text-xs transition group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </a>
              </StaggerItem>
            ))}
          </Stagger>
        ) : (
          <p className="mx-auto max-w-xl text-center text-base text-slate-600">
            Our contact details are being updated. Book a session and your therapist will be in touch.
          </p>
        )}
      </Section>

      <Section id="something-else" eyebrow="Something else" title="Looking for something specific?">
        <Stagger className="mx-auto grid max-w-5xl gap-5 md:grid-cols-3">
          {ELSEWHERE.map((item) => (
            <StaggerItem key={item.href} className="h-full">
              <Link
                href={item.href}
                className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-teal-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
              >
                <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                </span>
                <h3 className="font-display text-[15px] font-bold text-slate-900">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{item.body}</p>
                <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-semibold text-teal-700 group-hover:text-teal-800">
                  {item.action}
                  <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
                </span>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      </Section>
    </>
  );
}
