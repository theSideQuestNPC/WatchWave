type OrnamentPosition = {
  kind: "ball" | "cane" | "present" | "bell";
  side: "left" | "right";
  top: string;
  size: number;
  rotation: number;
};

const ORNAMENTS: OrnamentPosition[] = [
  { kind: "ball", side: "left", top: "104px", size: 36, rotation: -14 },
  { kind: "cane", side: "right", top: "132px", size: 40, rotation: 12 },
  { kind: "bell", side: "left", top: "72%", size: 30, rotation: -8 },
  { kind: "present", side: "right", top: "78%", size: 36, rotation: 9 },
];

export function ChristmasBackground({ showOrnaments = true }: { showOrnaments?: boolean }) {
  return (
    <div aria-hidden="true" className="christmas-ambient-decoration">
      <div className="christmas-edge-glow" />
      <svg
        className="christmas-fairy-lights"
        viewBox="0 0 1440 44"
        preserveAspectRatio="none"
        fill="none"
      >
        <path
          className="christmas-light-wire"
          d="M-20 4 Q180 40 360 8 Q540 40 720 8 Q900 40 1080 8 Q1260 40 1460 4"
        />
        {Array.from({ length: 32 }, (_, index) => {
          const x = 18 + index * 45;
          const section = (x % 360) / 360;
          const y = 8 + 60 * section * (1 - section);
          return (
            <g key={index} className={`christmas-light christmas-light-${index % 4}`}>
              <path className="christmas-light-wire" d={`M${x} ${y} v5`} />
              <ellipse cx={x} cy={y + 9} rx="3" ry="4.5" />
            </g>
          );
        })}
      </svg>
      {(["left", "right"] as const).map((side) => (
        <svg
          key={side}
          className={`christmas-evergreen christmas-evergreen-${side}`}
          viewBox="0 0 180 140"
          fill="none"
        >
          <path className="christmas-branch-stem" d="M-5 4 Q80 30 158 119 M5 -5 Q54 19 170 28" />
          {Array.from({ length: 9 }, (_, index) => (
            <g
              key={index}
              className="christmas-branch-needles"
              transform={`translate(${index * 16} ${index * 11}) rotate(${index * 3})`}
            >
              <path d="M0 0 L-8 27 M4 4 L-3 32 M8 8 L3 36 M0 0 L28 -7 M4 4 L34 -1 M8 8 L38 6" />
            </g>
          ))}
          <g className="christmas-berries">
            <circle cx="50" cy="39" r="5" />
            <circle cx="60" cy="38" r="5" />
            <circle cx="55" cy="48" r="5" />
            <circle cx="107" cy="83" r="4" />
            <circle cx="115" cy="88" r="4" />
          </g>
        </svg>
      ))}
      {showOrnaments &&
        ORNAMENTS.map((ornament, index) => (
          <div
            key={`${ornament.kind}-${index}`}
            className="christmas-ambient-ornament"
            style={{
              [ornament.side]: "clamp(8px, 2vw, 24px)",
              top: ornament.top,
              width: `${ornament.size}px`,
              transform: `rotate(${ornament.rotation}deg)`,
            }}
          >
            {ornament.kind === "bell" ? (
              <svg viewBox="0 0 64 72" fill="none">
                <path
                  d="M32 5c-3 0-5 2-5 5v3c-9 2-15 10-15 20v13L6 55v4h52v-4l-6-9V33c0-10-6-18-15-20v-3c0-3-2-5-5-5Z"
                  fill="var(--christmas-gold)"
                  stroke="var(--christmas-branch)"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                <path
                  d="M23 60c1 6 4 9 9 9s8-3 9-9"
                  fill="var(--christmas-red)"
                  stroke="var(--christmas-branch)"
                  strokeWidth="3"
                />
                <path
                  d="M20 30c0-7 4-12 10-14"
                  stroke="var(--christmas-ice)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity=".8"
                />
                <circle cx="32" cy="58" r="4" fill="var(--christmas-red)" />
              </svg>
            ) : (
              <img
                src={
                  ornament.kind === "ball"
                    ? "/images/ball-xmas.png"
                    : ornament.kind === "cane"
                      ? "/images/cane-xmas.png"
                      : "/images/present.png"
                }
                alt=""
                width={ornament.size}
                height={ornament.size}
                aria-hidden="true"
                draggable={false}
              />
            )}
          </div>
        ))}
    </div>
  );
}
