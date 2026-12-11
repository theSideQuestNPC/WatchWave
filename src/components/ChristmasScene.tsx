/**
 * Snow that settles along the bottom edge: it starts as a thin dusting and
 * slowly builds up to a fixed maximum height, then stops growing.
 * Static vector plus one compositor-only transform animation.
 */
export function ChristmasScene() {
  return (
    <svg
      className="christmas-winter-scene"
      viewBox="0 0 1200 100"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ww-snow-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#f3f8ff" />
          <stop offset="1" stopColor="#d4e2f3" />
        </linearGradient>
      </defs>
      <path
        fill="#b9cbe2"
        opacity="0.55"
        d="M0 40 C140 34 260 44 400 38 S650 30 800 37 S1060 44 1200 34 V100 H0Z"
      />
      <path
        fill="url(#ww-snow-front)"
        d="M0 52 C90 46 170 50 260 47 S430 40 540 46 S720 52 820 45 S1010 40 1100 47 S1170 50 1200 46 V100 H0Z"
      />
      <path
        stroke="#ffffff"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
        d="M0 52 C90 46 170 50 260 47 S430 40 540 46 S720 52 820 45 S1010 40 1100 47 S1170 50 1200 46"
      />
    </svg>
  );
}
