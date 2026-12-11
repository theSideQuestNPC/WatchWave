/** Hysteresis prevents flicker while crossing the compact threshold. */
export function dockShouldCompact(scrollY: number, currentlyCompact: boolean): boolean {
  return currentlyCompact ? scrollY > 64 : scrollY > 120;
}
