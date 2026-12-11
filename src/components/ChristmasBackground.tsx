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
      {showOrnaments && <ChristmasScene />}
    </div>
  );
}
