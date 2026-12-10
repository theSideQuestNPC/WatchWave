const LIGHT_COLORS = ["#ff3b47", "#ffc84a", "#40ec83", "#43caff"] as const;

type FrameLight = {
  left: number;
  top: number;
  color: string;
  delay: number;
};

function createFrameLights(): FrameLight[] {
  const lights: FrameLight[] = [];
  let index = 0;
  const add = (left: number, top: number) => {
    lights.push({
      left,
      top,
      color: LIGHT_COLORS[index % LIGHT_COLORS.length],
      delay: index * 0.09,
    });
    index += 1;
  };

  for (let position = 0; position < 16; position += 1) {
    const left = 5 + (position / 15) * 90;
    add(left, -0.8);
    add(left, 100.8);
  }

  for (let position = 1; position < 9; position += 1) {
    const top = 5 + (position / 9) * 90;
    add(-0.5, top);
    add(100.5, top);
  }

  return lights;
}

const FRAME_LIGHTS = createFrameLights();

export function HeroIvyFrame() {
  return (
    <div className="hero-ivy-frame" aria-hidden="true">
      <img
        className="hero-ivy-frame__edge hero-ivy-frame__edge--top"
        src="/images/ivy-xmas.svg"
        alt=""
        draggable={false}
      />
      <img
        className="hero-ivy-frame__edge hero-ivy-frame__edge--bottom"
        src="/images/ivy-xmas.svg"
        alt=""
        draggable={false}
      />
      <img
        className="hero-ivy-frame__edge hero-ivy-frame__edge--side hero-ivy-frame__edge--left"
        src="/images/ivy-xmas.svg"
        alt=""
        draggable={false}
      />
      <img
        className="hero-ivy-frame__edge hero-ivy-frame__edge--side hero-ivy-frame__edge--right"
        src="/images/ivy-xmas.svg"
        alt=""
        draggable={false}
      />
      <span className="hero-ivy-frame__wire" />
      {FRAME_LIGHTS.map((light, index) => (
        <span
          key={index}
          className="hero-ivy-frame__bulb"
          style={{
            left: `${light.left}%`,
            top: `${light.top}%`,
            color: light.color,
            animationDelay: `${light.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
