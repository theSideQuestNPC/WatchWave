type OrnamentPosition = {
  kind: "ball" | "cane" | "present" | "bell";
  side: "left" | "right";
  top: string;
  size: number;
  rotation: number;
};

const ORNAMENTS: OrnamentPosition[] = [
  { kind: "ball", side: "left", top: "15%", size: 40, rotation: -14 },
  { kind: "cane", side: "right", top: "31%", size: 46, rotation: 12 },
  { kind: "bell", side: "left", top: "51%", size: 38, rotation: -8 },
  { kind: "present", side: "right", top: "67%", size: 48, rotation: 9 },
  { kind: "cane", side: "left", top: "82%", size: 36, rotation: 11 },
  { kind: "ball", side: "right", top: "88%", size: 38, rotation: -10 },
];

export function ChristmasBackground({ showOrnaments = true }: { showOrnaments?: boolean }) {
  return (
    <div aria-hidden="true" className="christmas-ambient-decoration">
      {showOrnaments &&
        ORNAMENTS.map((ornament, index) => (
          <div
            key={`${ornament.kind}-${index}`}
            className="christmas-ambient-ornament"
            style={{
              [ornament.side]: "clamp(8px, 2vw, 24px)",
              top: ornament.top,
              width: `${ornament.size}px`,
              opacity: 0.88,
              transform: `rotate(${ornament.rotation}deg)`,
            }}
          >
            {ornament.kind === "bell" ? (
              <svg viewBox="0 0 64 72" fill="none">
                <path
                  d="M32 5c-3 0-5 2-5 5v3c-9 2-15 10-15 20v13L6 55v4h52v-4l-6-9V33c0-10-6-18-15-20v-3c0-3-2-5-5-5Z"
                  fill="#d9a83b"
                  stroke="#573d16"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                <path
                  d="M23 60c1 6 4 9 9 9s8-3 9-9"
                  fill="#b82731"
                  stroke="#573d16"
                  strokeWidth="3"
                />
                <path
                  d="M20 30c0-7 4-12 10-14"
                  stroke="#fff1b8"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity=".8"
                />
                <circle cx="32" cy="58" r="4" fill="#7f1d1d" />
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
                aria-hidden="true"
                draggable={false}
              />
            )}
          </div>
        ))}
    </div>
  );
}
