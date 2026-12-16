import { Reveal } from "@/components/motion/primitives";
import type { PublicTestimonial } from "@/components/marketing/Testimonials";

/**
 * "In their own words": up to two consented patient stories as speech
 * bubbles, the second one answering from the other side. Only rows that
 * passed consentedPublicTestimonials reach here (the caller's job), and the
 * band is not drawn without any.
 */
export default function StoryBubbles({ stories }: { stories: PublicTestimonial[] }) {
  if (stories.length === 0) return null;
  return (
    <section id="stories" aria-labelledby="mix-stories-title" className="bg-slate-50 px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <Reveal>
          <h2 id="mix-stories-title" className="font-display text-center text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            In their own words
          </h2>
        </Reveal>
        <div className="mt-10 flex flex-col gap-8">
          {stories.slice(0, 2).map((t, i) => {
            const right = i % 2 === 1;
            return (
              <Reveal key={t.id} delay={0.08 * i}>
                <figure className={`flex flex-col gap-3 ${right ? "items-end" : "items-start"}`}>
                  <blockquote
                    className={`relative max-w-2xl rounded-3xl px-6 py-5 text-lg leading-relaxed shadow-sm transition-transform duration-300 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:text-xl ${
                      right
                        ? "rounded-br-md bg-teal-700 text-white"
                        : "rounded-bl-md bg-white text-slate-800 ring-1 ring-slate-200"
                    }`}
                  >
                    {t.rating ? (
                      <p
                        className={`mb-1.5 text-sm ${right ? "text-amber-300" : "text-amber-500"}`}
                        aria-label={`Rated ${t.rating} out of 5`}
                      >
                        <span aria-hidden="true">{"★".repeat(t.rating)}</span>
                      </p>
                    ) : null}
                    &ldquo;{t.quote}&rdquo;
                  </blockquote>
                  <figcaption className={`flex items-center gap-3 ${right ? "flex-row-reverse text-right" : ""}`}>
                    {t.avatar_url ? (
                      // Admin-supplied URL: a plain <img>, as Testimonials does.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.avatar_url} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-100 text-sm font-bold text-teal-800">
                        {t.patient_name.trim().charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-slate-900">{t.patient_name}</span>
                      {t.condition_label && <span className="block text-xs text-teal-700">{t.condition_label}</span>}
                    </span>
                  </figcaption>
                </figure>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
