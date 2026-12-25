// The dashboards' side menu from a laptop up: names beside icons, or icons
// only. The person chooses with the button at its foot and the choice is kept
// on this device. Nobody having chosen, a small laptop (under 1280px) gets
// icons only and anything wider gets the names.
//
// The choice is one attribute, `<html data-nav="mini|wide">`, written by the
// boot script below before the first paint: a menu that opened wide and then
// shrank would move the whole page under the reader. globals.css turns it into
// `--nav-w` (the menu's width, which the page beside it also reads) and the
// `nav-mini:` variant.

export const NAV_WIDTH_KEY = "mr-nav-width";
export type NavWidth = "mini" | "wide";

/** Must match the media query beside `--nav-w` in globals.css. */
export const NAV_MINI_BY_DEFAULT_QUERY = "(max-width: 1279.98px)";

export function isNavWidth(value: unknown): value is NavWidth {
  return value === "mini" || value === "wide";
}

/** What the menu is showing: the person's choice, else what the window's
 *  width gives it. */
export function navWidthInForce(chosen: unknown, narrowWindow: boolean): NavWidth {
  return isNavWidth(chosen) ? chosen : narrowWindow ? "mini" : "wide";
}

export const NAV_WIDTH_BOOT_SCRIPT = `(function(){try{var w=localStorage.getItem(${JSON.stringify(NAV_WIDTH_KEY)});if(w==="mini"||w==="wide")document.documentElement.dataset.nav=w}catch(e){}})();`;

export function currentNavWidth(): NavWidth {
  return navWidthInForce(document.documentElement.dataset.nav, window.matchMedia(NAV_MINI_BY_DEFAULT_QUERY).matches);
}

export function setNavWidth(width: NavWidth) {
  document.documentElement.dataset.nav = width;
  try {
    window.localStorage.setItem(NAV_WIDTH_KEY, width);
  } catch {
    // Storage blocked: the choice holds until the page is reloaded.
  }
}
