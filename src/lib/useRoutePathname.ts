"use client";

import { usePathname } from "next/navigation";
import { normalizeRoutePathname } from "@/lib/routePathname";

/**
 * `usePathname()`, with the prerendered home page's internal "/index" read
 * as "/" so the server and the browser agree (see routePathname.ts). Every
 * client component reads the path through this; routePathname.test.ts fails
 * on a direct `usePathname` import anywhere else under src/.
 */
export function useRoutePathname(): ReturnType<typeof usePathname> {
  return normalizeRoutePathname(usePathname());
}
