export function isTabletViewport(
  screenWidth: number,
  screenHeight: number,
  maxTouchPoints: number,
): boolean {
  const minDim = Math.min(screenWidth, screenHeight);
  const maxDim = Math.max(screenWidth, screenHeight);
  return maxTouchPoints > 0 && minDim >= 600 && maxDim <= 1480;
}
