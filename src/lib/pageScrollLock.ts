"use client";

// The one way anything in this app stops the page behind it from scrolling:
// a dialog, a notebook, the phone menu.
//
// It used to be copied into every overlay as
//   const prev = document.body.style.overflow; body.style.overflow = "hidden";
//   ...cleanup: body.style.overflow = prev;
// which is wrong twice over. Two overlays open at once and closed in the other
// order leave the page locked (or unlocked under the one still open), because
// each restores what *it* saw. And `overflow: hidden` on the body alone does
// not stop a finger from scrolling the page behind on every phone: the public
// site's phone menu had no lock at all and a swipe over it scrolled the home
// page underneath.
//
// So: one counter. The first holder locks `overflow` on <html> and <body> and
// the last one to let go puts back what was there. The body gets `clip`, not
// `hidden`: with <html> already hidden, `hidden` on the body makes the body its
// own scroll box, scrolled to 0, and every `sticky` element inside it (the
// public header) then sticks to the top of the document instead of the
// screen. Scrolled down a page, the phone menu opened ~1400px above the
// viewport behind a dimmed, locked page: it looked frozen. `clip` stops the
// overflow without making a scroll box, so sticky keeps working. A phone menu also asks for
// the *touch guard*, which makes a swipe do nothing unless it lands on
// something that can still scroll in that direction (the menu's own list), and
// does not let a list that has reached its end hand the swipe on to the page.
// Dialogs do not ask for it: a slider or a drawing surface inside one is moved
// by touchmove, and stopping that would break it.

import { useEffect } from "react";

/** See above: never "hidden" on the body, or sticky headers jump off screen. */
export const BODY_LOCK = "clip";

let holders = 0;
let guards = 0;
let saved: { html: string; body: string } | null = null;
let lastY = 0;

/** Whether the thing under the finger can scroll the way the finger is going.
 *  A list that is already at its end answers no, so the page behind it does
 *  not take over (scroll chaining). */
function underFingerCanScroll(target: EventTarget | null, fingerMovingDown: boolean): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const overflowY = getComputedStyle(el).overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1) {
      // A finger moving down scrolls the list up: it can while it is not at the top.
      return fingerMovingDown ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    }
    el = el.parentElement;
  }
  return false;
}

function onTouchStart(event: TouchEvent) {
  if (event.touches.length === 1) lastY = event.touches[0].clientY;
}

function onTouchMove(event: TouchEvent) {
  // Two fingers is a pinch: leave it. A move the browser has already started
  // scrolling cannot be cancelled anyway.
  if (event.touches.length !== 1 || !event.cancelable) return;
  const y = event.touches[0].clientY;
  const movingDown = y > lastY;
  lastY = y;
  if (!underFingerCanScroll(event.target, movingDown)) event.preventDefault();
}

/**
 * Stop the page behind from scrolling until the returned function is called.
 * Safe to call more than once: the page is released when the last holder lets
 * go, whatever order they do it in. Calling the returned function twice is
 * harmless.
 */
export function lockPageScroll(options: { guardTouch?: boolean } = {}): () => void {
  if (typeof document === "undefined") return () => {};
  const guardTouch = options.guardTouch === true;

  if (holders === 0) {
    saved = { html: document.documentElement.style.overflow, body: document.body.style.overflow };
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = BODY_LOCK;
  }
  holders += 1;
  if (guardTouch) {
    if (guards === 0) {
      document.addEventListener("touchstart", onTouchStart, { passive: true });
      document.addEventListener("touchmove", onTouchMove, { passive: false });
    }
    guards += 1;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (guardTouch) {
      guards -= 1;
      if (guards === 0) {
        document.removeEventListener("touchstart", onTouchStart);
        document.removeEventListener("touchmove", onTouchMove);
      }
    }
    holders -= 1;
    if (holders === 0 && saved) {
      document.documentElement.style.overflow = saved.html;
      document.body.style.overflow = saved.body;
      saved = null;
    }
  };
}

/** The same lock for a component that is mounted while closed: held only
 *  while `active` is true, and released on close or unmount. */
export function useScrollLock(active: boolean, options: { guardTouch?: boolean } = {}): void {
  const guardTouch = options.guardTouch === true;
  useEffect(() => {
    if (!active) return;
    return lockPageScroll({ guardTouch });
  }, [active, guardTouch]);
}
