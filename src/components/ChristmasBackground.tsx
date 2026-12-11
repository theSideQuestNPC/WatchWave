import { ChristmasScene } from "@/components/ChristmasScene";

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
          <g className="christmas-ivy-leaves" fill="var(--christmas-pine)">
            <path d="M24 28q-18-20-20 0q6 22 20 0m22 20q-18-20-20 0q6 22 20 0m22 20q-18-20-20 0q6 22 20 0m22 20q-18-20-20 0q6 22 20 0" />
          </g>
          <g className="christmas-berries">
            <circle cx="50" cy="39" r="5" />
            <circle cx="60" cy="38" r="5" />
            <circle cx="55" cy="48" r="5" />
            <circle cx="107" cy="83" r="4" />
            <circle cx="115" cy="88" r="4" />
          </g>
        </svg>
      ))}
      {showOrnaments && <ChristmasScene />}
    </div>
  );
}
