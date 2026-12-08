/**
 * The pathname a component should reason about.
 *
 * When Next prerenders the home page it renders it under the internal path
 * `/index` (its flight data reads `"c":["","index"]`), so `usePathname()` on
 * the server returns "/index" while the browser, hydrating the same HTML at
 * "/", returns "/". Anything gated on the path then draws one thing on the
 * server and another in the browser: the phone's booking bar (front pages
 * only) was left out of the prerendered home page and drawn on hydration,
 * which is React error #418 on every deployed home page.
 *
 * There is no `/index` route in this app, so "/index" always means "/".
 * Dependency-free so it is tested without rendering; components read it
 * through `useRoutePathname` rather than calling `usePathname` directly.
 */
export function normalizeRoutePathname<P extends string | null>(pathname: P): P {
  if (pathname === "/index" || pathname === "/index/") return "/" as P;
  return pathname;
}
