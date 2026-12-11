/** Full-width snow drift along the bottom edge: pure vector, no timers. */
export function ChristmasScene() {
  return (
    <svg
      className="christmas-winter-scene"
      viewBox="0 0 1200 60"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <path
        className="christmas-scene-snow christmas-scene-snow-back"
        d="M0 30 Q90 12 190 28 T400 24 T620 30 T840 20 T1040 28 T1200 22 V60 H0Z"
      />
      <path
        className="christmas-scene-snow"
        d="M0 42 Q120 26 250 40 T520 36 T780 42 T1020 34 T1200 40 V60 H0Z"
      />
    </svg>
  );
}
