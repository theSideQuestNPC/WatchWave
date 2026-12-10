import { useEffect, useState } from "react";

type SnowflakePosition = {
  left: number;
  top: number;
  size: number;
  opacity: number;
  rotation: number;
};

type OrnamentPosition = {
  src: string;
  left: number;
  top: number;
  size: number;
  opacity: number;
  rotation: number;
};

type BackgroundLayout = {
  snowflakes: SnowflakePosition[];
  ornaments: OrnamentPosition[];
};

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function createBackgroundLayout(): BackgroundLayout {
  return {
    snowflakes: Array.from({ length: 48 }, () => ({
      left: randomBetween(2, 98),
      top: randomBetween(2, 98),
      size: randomBetween(72, 132),
      opacity: randomBetween(0.12, 0.2),
      rotation: randomBetween(0, 360),
    })),
    ornaments: Array.from({ length: 5 }, (_, index) => {
      const src = index % 2 === 0 ? "/images/ball-xmas.png" : "/images/cane-xmas.png";
      return {
        src,
        left: randomBetween(2, 94),
        top: randomBetween(4, 90),
        size: randomBetween(32, 66),
        opacity: randomBetween(0.07, 0.14),
        rotation: randomBetween(-32, 32),
      };
    }),
  };
}

function getAmbientSnowflakeColor(ambientColor: string): string {
  const match = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/i.exec(ambientColor);
  if (!match) return "#d7ddd8";

  const hue = Number(match[1]);
  const saturation = Math.round(Number(match[2]) * 0.3);
  const lightness = Math.min(90, Math.round(Number(match[3]) + 55));
  return `hsl(${hue} ${saturation}% ${lightness}%)`;
}

export function ChristmasBackground({
  ambientColor,
  showOrnaments = true,
}: {
  ambientColor: string;
  showOrnaments?: boolean;
}) {
  const [layout, setLayout] = useState<BackgroundLayout | null>(null);

  useEffect(() => {
    setLayout(createBackgroundLayout());
  }, []);

  return (
    <div
      aria-hidden="true"
      className="christmas-ambient-decoration"
      style={{ color: getAmbientSnowflakeColor(ambientColor) }}
    >
      {layout?.snowflakes.map((flake, index) => (
        <svg
          key={`snow-${index}`}
          className="christmas-ambient-snowflake"
          viewBox="0 0 100 100"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          style={{
            left: `${flake.left}%`,
            top: `${flake.top}%`,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: flake.opacity,
            transform: `rotate(${flake.rotation}deg)`,
          }}
        >
          <g>
            <path d="M50 5V95M50 34 38 22M50 34l12-12M50 18l-6-6M50 18l6-6M50 66 38 78M50 66l12 12M50 82l-6 6M50 82l6 6" />
          </g>
          <g transform="rotate(60 50 50)">
            <path d="M50 5V95M50 34 38 22M50 34l12-12M50 18l-6-6M50 18l6-6M50 66 38 78M50 66l12 12M50 82l-6 6M50 82l6 6" />
          </g>
          <g transform="rotate(120 50 50)">
            <path d="M50 5V95M50 34 38 22M50 34l12-12M50 18l-6-6M50 18l6-6M50 66 38 78M50 66l12 12M50 82l-6 6M50 82l6 6" />
          </g>
        </svg>
      ))}
      {showOrnaments &&
        layout?.ornaments.map((ornament, index) => (
          <img
            key={`${ornament.src}-${index}`}
            className="christmas-ambient-ornament"
            src={ornament.src}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{
              left: `${ornament.left}%`,
              top: `${ornament.top}%`,
              width: `${ornament.size}px`,
              opacity: ornament.opacity,
              transform: `rotate(${ornament.rotation}deg)`,
            }}
          />
        ))}
    </div>
  );
}
