/** Fluffy snow pile along the bottom edge: static vector, no filters or timers. */
export function ChristmasScene() {
  return (
    <svg
      className="christmas-winter-scene"
      viewBox="0 0 1200 120"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ww-snow-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#eef5ff" />
          <stop offset="1" stopColor="#cfdff2" />
        </linearGradient>
        <linearGradient id="ww-snow-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e6f0ff" />
          <stop offset="1" stopColor="#a9bfd9" />
        </linearGradient>
      </defs>
      <path
        fill="url(#ww-snow-back)"
        opacity="0.8"
        d="M0 62 Q30 38 64 52 Q92 28 132 46 Q170 24 214 44 Q250 30 288 50 Q330 26 378 46 Q420 32 456 52 Q500 24 548 44 Q590 30 628 50 Q672 26 718 46 Q760 30 800 50 Q842 24 890 44 Q930 30 970 50 Q1012 26 1058 46 Q1100 30 1140 50 Q1172 36 1200 48 V120 H0Z"
      />
      <path
        fill="url(#ww-snow-front)"
        d="M0 84 Q24 60 56 74 Q84 52 120 70 Q150 50 190 68 Q226 54 258 74 Q296 50 340 70 Q376 56 410 76 Q450 52 494 72 Q530 56 566 76 Q606 50 650 72 Q688 56 722 76 Q760 52 804 72 Q842 58 876 76 Q916 52 960 72 Q996 56 1032 76 Q1072 52 1116 72 Q1160 56 1200 74 V120 H0Z"
      />
      <g fill="#ffffff" opacity="0.9">
        <ellipse cx="96" cy="66" rx="18" ry="5" />
        <ellipse cx="318" cy="66" rx="20" ry="5" />
        <ellipse cx="628" cy="68" rx="18" ry="5" />
        <ellipse cx="938" cy="66" rx="20" ry="5" />
        <ellipse cx="1094" cy="68" rx="16" ry="4" />
      </g>
      <g fill="#ffffff" className="christmas-snow-sparkles">
        <circle cx="150" cy="88" r="1.6" />
        <circle cx="402" cy="92" r="1.4" />
        <circle cx="540" cy="86" r="1.8" />
        <circle cx="770" cy="90" r="1.4" />
        <circle cx="1010" cy="88" r="1.6" />
        <circle cx="1160" cy="94" r="1.3" />
      </g>
    </svg>
  );
}
