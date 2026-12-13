// A Google Calendar / Meet error, in words an admin can act on. No database
// in here.
//
// System Health's video-link rows printed whatever Google returned
// ("Google said: invalid_grant", "Request had insufficient authentication
// scopes."), which is accurate and useless to the person reading it. The raw
// text is still shown, under Details, for whoever has to report it.

export type GoogleErrorWords = {
  /** What happened, in one sentence. */
  plain: string;
  /** What to do about it. */
  next: string;
};

export function googleErrorWords(
  raw: string | null | undefined,
  /** The row's own button ("Retry"), or null when this reader has none. */
  action: string | null = "Retry"
): GoogleErrorWords | null {
  if (!raw || !raw.trim()) return null;
  const press = action ? `press ${action}` : "ask an admin who manages Settings to retry it";
  const Press = press.charAt(0).toUpperCase() + press.slice(1);
  const text = raw.toLowerCase();

  if (text.includes("invalid_grant")) {
    return {
      plain: "Google no longer accepts the clinic's sign-in, so no new video links can be made.",
      next: `Reconnect Google - the Google Connection card above has the steps. Then ${press}.`,
    };
  }
  if (text.includes("insufficient") || text.includes("scope") || text.includes("permission") || text.includes("forbidden") || /\b403\b/.test(text)) {
    return {
      plain: "The clinic's Google account isn't allowed to do this - a permission is missing.",
      next: `Reconnect Google and allow Calendar and Meet when it asks. Then ${press}.`,
    };
  }
  if (text.includes("rate") || text.includes("quota") || /\b429\b/.test(text)) {
    return {
      plain: "Google asked the app to slow down.",
      next: `Nothing to change - the app tries again by itself. If it is still here in an hour, ${press}.`,
    };
  }
  if (text.includes("not found") || /\b404\b/.test(text)) {
    return {
      plain: "Google couldn't find the calendar or event this session points at.",
      next: `${Press} to make a fresh one. If it fails again, check the clinic calendar still exists in Google.`,
    };
  }
  if (text.includes("timeout") || text.includes("timed out") || text.includes("network") || text.includes("fetch failed") || text.includes("econn") || /\b5\d\d\b/.test(text)) {
    return {
      plain: "Google didn't answer in time.",
      next: `Usually passes by itself. ${Press}; if it keeps failing, Google may be having an outage.`,
    };
  }
  return {
    plain: "Google turned the request down.",
    next: `${Press}. If it fails the same way, copy the details below to your developer.`,
  };
}
