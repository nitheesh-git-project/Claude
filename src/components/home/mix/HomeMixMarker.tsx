"use client";

import { useEffect } from "react";

/**
 * Marks the document while the new home page is on screen
 * (`<html data-home="mix">`), so globals.css can ease the site header from
 * 64px to 56px as the page scrolls -- on this page only. Removed on the way
 * out, so a client-side navigation to any other page gets the header as it
 * always was.
 */
export default function HomeMixMarker() {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.home = "mix";
    return () => {
      delete root.dataset.home;
    };
  }, []);
  return null;
}
