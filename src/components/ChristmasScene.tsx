/** Small vector vignette: no downloaded media, timers or per-frame React work. */
export function ChristmasScene() {
  return (
    <svg className="christmas-winter-scene" viewBox="0 0 340 150" fill="none" aria-hidden="true">
      <path className="christmas-scene-snow" d="M0 142 Q65 121 130 139 Q230 113 340 139 V150 H0Z" />
      <g className="christmas-scene-tree">
        <path fill="var(--christmas-branch)" d="M52 115h8v24h-8z" />
        <path
          fill="var(--christmas-pine)"
          d="M56 20 26 72h15l-26 36h23l-21 25h78l-21-25h23L71 72h15Z"
        />
        <path
          className="christmas-scene-snow"
          d="m56 20-12 21 12-5 12 5Zm-30 52h15l-5 8 19-4 20 4-4-8h15l-30-9Z"
        />
        <path fill="var(--christmas-gold)" d="m56 9 3 6 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z" />
      </g>
      <g className="christmas-scene-gifts">
        <rect x="82" y="111" width="35" height="28" rx="3" fill="var(--christmas-red)" />
        <path stroke="var(--christmas-gold)" strokeWidth="5" d="M99 110v29M82 120h35" />
        <path
          stroke="var(--christmas-gold)"
          strokeWidth="3"
          d="M99 110q-20-17-17-4q2 7 17 4q19-17 18-4q-2 7-18 4"
        />
        <rect x="112" y="121" width="25" height="19" rx="2" fill="var(--christmas-pine)" />
        <path stroke="var(--christmas-ice)" strokeWidth="3" d="M124 121v19M112 128h25" />
      </g>
      <g className="christmas-scene-santa">
        <path fill="var(--christmas-red)" d="M155 96q-20 9-18 35h48q2-26-18-35Z" />
        <circle cx="161" cy="85" r="15" fill="var(--christmas-gold)" />
        <path className="christmas-scene-snow" d="M146 83q-1 24 15 24q16-1 15-24l-8 11h-13Z" />
        <path fill="var(--christmas-red)" d="M144 76q9-36 33-12l10 10-12-1q-7-12-14 0Z" />
        <path
          stroke="var(--christmas-ice)"
          strokeWidth="6"
          strokeLinecap="round"
          d="M145 77h30M140 130h42"
        />
        <circle cx="187" cy="75" r="5" fill="var(--christmas-ice)" />
        <path
          stroke="var(--christmas-branch)"
          strokeWidth="7"
          d="M139 117h44M149 135v6M174 135v6"
        />
        <circle cx="156" cy="83" r="1.5" fill="var(--christmas-branch)" />
        <circle cx="166" cy="83" r="1.5" fill="var(--christmas-branch)" />
      </g>
      <g
        className="christmas-scene-reindeer"
        stroke="var(--christmas-gold)"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path strokeWidth="13" d="M222 113h30l10-21" />
        <path
          strokeWidth="5"
          d="m225 115-4 25m25-25 6 25m9-49-6-19m7 17 8-17m-13 7-8-4m17 3 10-4"
        />
        <ellipse cx="263" cy="93" rx="10" ry="8" fill="var(--christmas-gold)" stroke="none" />
        <circle cx="266" cy="91" r="1.8" fill="var(--christmas-branch)" stroke="none" />
        <path stroke="var(--christmas-red)" strokeWidth="5" d="m255 104 9 4" />
      </g>
      <g className="christmas-scene-toy">
        <circle cx="305" cy="112" r="10" fill="var(--christmas-gold)" />
        <circle cx="295" cy="104" r="5" fill="var(--christmas-gold)" />
        <circle cx="315" cy="104" r="5" fill="var(--christmas-gold)" />
        <ellipse cx="305" cy="130" rx="12" ry="13" fill="var(--christmas-gold)" />
        <path stroke="var(--christmas-red)" strokeWidth="4" d="m297 121 8 4 8-4" />
        <circle cx="301" cy="111" r="1.5" fill="var(--christmas-branch)" />
        <circle cx="309" cy="111" r="1.5" fill="var(--christmas-branch)" />
        <circle cx="305" cy="116" r="2" fill="var(--christmas-branch)" />
      </g>
    </svg>
  );
}
