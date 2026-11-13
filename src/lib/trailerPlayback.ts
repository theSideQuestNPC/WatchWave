export function canPlayTrailer(visible: boolean, hidden: boolean, blocked: boolean): boolean {
  return visible && !hidden && !blocked;
}
