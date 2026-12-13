/**
 * What the link-preview card says. Kept apart from the renderer so the
 * wording can be tested without drawing a picture.
 *
 * The card repeats the home page's own hero -- the same eyebrow, the same
 * two-line headline, the same first button -- so a preview in a chat and
 * the page it opens say one thing. "Or at your home" is only said while a
 * visit can be booked, exactly as on the home page; a switch that could not
 * be read is not a switch that is on, so the card then promises video alone.
 */

export interface ShareCardCopy {
  eyebrow: string;
  headline: string;
  accent: string;
  cta: string;
  /** Short claims shown on the photograph, each true of the service today. */
  badges: { icon: "video" | "home" | "plan"; label: string }[];
}

export function shareCardCopy({ homeVisitOn }: { homeVisitOn: boolean }): ShareCardCopy {
  return {
    eyebrow: "Licensed physiotherapy",
    headline: "Physiotherapy for you or your parent",
    accent: homeVisitOn ? "by video, or at your home" : "by video, wherever you are",
    cta: "Book a video session",
    badges: [
      { icon: "video", label: "Live 1:1 video sessions" },
      homeVisitOn
        ? { icon: "home", label: "Home visits available" }
        : { icon: "plan", label: "A plan built around you" },
    ],
  };
}

/** The host to print on the card: the site's address without the scheme. */
export function shareCardHost(origin: string): string {
  return origin.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
