/** Hysteresis prevents flicker while crossing the compact threshold. */
export function dockShouldCompact(scrollY: number, currentlyCompact: boolean): boolean {
  return currentlyCompact ? scrollY > 64 : scrollY > 80;
}

/** Multipliers applied to the dock's single base size. */
export type DockScale = {
  icon: number;
  label: number;
  height: number;
  padding: number;
  gap: number;
  activePadX: number;
  tabGap: number;
  inactivePadX: number;
};

/**
 * Phone dock: icons are sized to fill the bar instead of floating small inside
 * it, and the inactive tabs keep slim side padding so the row still fits the
 * narrowest phones with the search slot reserved.
 */
export const PHONE_DOCK_SCALE: DockScale = {
  icon: 1.5,
  label: 0.88,
  height: 3.4,
  padding: 0.38,
  gap: 0.35,
  activePadX: 0.55,
  tabGap: 0.1,
  inactivePadX: 0.3,
};

/** Tablet / pinned dock keeps the roomier proportions. */
export const LARGE_DOCK_SCALE: DockScale = {
  icon: 1.55,
  label: 0.88,
  height: 3.4,
  padding: 0.38,
  gap: 0.35,
  activePadX: 0.6,
  tabGap: 0.1,
  inactivePadX: 0.45,
};

export function scaleFrom(basePx: number, scale: DockScale): Record<keyof DockScale, number> {
  return {
    icon: basePx * scale.icon,
    label: basePx * scale.label,
    height: basePx * scale.height,
    padding: basePx * scale.padding,
    gap: basePx * scale.gap,
    activePadX: basePx * scale.activePadX,
    tabGap: basePx * scale.tabGap,
    inactivePadX: basePx * scale.inactivePadX,
  };
}

/**
 * Width of the full phone tab row: five icon-only slots (four inactive tabs plus
 * search) and one active tab carrying its label, plus the gaps between them.
 */
export function phoneDockRowWidth(basePx: number, activeLabelPx: number): number {
  const s = scaleFrom(basePx, PHONE_DOCK_SCALE);
  const inactiveSlots = 5 * (s.icon + 2 * s.inactivePadX);
  const activeSlot = s.icon + s.gap + activeLabelPx + 2 * s.activePadX;
  return inactiveSlots + activeSlot + 5 * s.tabGap;
}

/** Usable inner width of the phone dock once the viewport margin and padding are removed. */
export function phoneDockInnerWidth(viewportWidth: number, basePx: number): number {
  const s = scaleFrom(basePx, PHONE_DOCK_SCALE);
  return viewportWidth - 20 - 2 * s.padding;
}
