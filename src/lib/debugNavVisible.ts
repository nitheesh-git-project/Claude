/**
 * Whether the debug bar (`DebugNav`) is showing above everything.
 *
 * **Fails closed.** The bar shows only when `NEXT_PUBLIC_SHOW_DEBUG_NAV` is
 * exactly `"true"`. Unset, blank, mistyped or `"false"` all hide it, so a
 * forgotten or fat-fingered variable on the live site cannot expose it: the
 * bar's dropdown names every route (protected dashboards included) and, while
 * it shows, its simulated clock moves the server's session-completion gate.
 *
 * Staging sets it to `true` in Vercel, and local dev and the e2e suite set it
 * in `.env.local` / `playwright.config.ts`. The live site sets it to `false`
 * (or leaves it unset); the bar stays in the code. See `STAGING.md`.
 *
 * This is one function rather than the expression written out at each call
 * site because it was copied into ten of them (the root layout, three
 * dashboard shells, and six pages that hide the shared Navbar and need the
 * same top offset for their fixed sidebar), and a rule spelled ten times
 * drifts. The `process.env.NEXT_PUBLIC_...` read stays a literal so Next
 * can still inline it into the client bundles that import this.
 */
export function isDebugNavVisible(): boolean {
  return process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV === "true";
}
