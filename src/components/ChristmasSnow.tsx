import { useEffect, useRef } from "react";

type Snowflake = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  depth: number;
  opacity: number;
  gravity: number;
  terminalSpeed: number;
  flutter: number;
  flutterSpeed: number;
  phase: number;
  age: number;
};

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function ChristmasSnow() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let scale = 1;
    let flakes: Snowflake[] = [];
    let frame: number | null = null;
    let frameTimeout: number | null = null;
    let lastFrameTime = 0;
    const frameInterval = 1000 / 20;

    const createFlake = (startInView: boolean): Snowflake => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: startInView ? Math.random() * height : -Math.random() * height * 0.2,
        vx: randomBetween(-5, 5),
        vy: startInView ? randomBetween(4, 18) : randomBetween(0, 5),
        radius: 0.75 + depth * 3.2,
        depth,
        opacity: 0.2 + depth * 0.62,
        gravity: 7 + depth * 15,
        terminalSpeed: 22 + depth * 40,
        flutter: 2 + depth * 7,
        flutterSpeed: randomBetween(0.7, 1.8),
        phase: Math.random() * Math.PI * 2,
        age: startInView ? Math.random() * 8 : 0,
      };
    };

    const resetFlake = (flake: Snowflake) => {
      flake.x = Math.random() * width;
      flake.y = -Math.random() * height * 0.16;
      flake.vx = randomBetween(-5, 5);
      flake.vy = randomBetween(0, 5);
      flake.age = 0;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (!width || !height) return;

      scale = Math.min(window.devicePixelRatio || 1, 1, Math.sqrt(1_500_000 / (width * height)));
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);

      const count = Math.min(140, Math.max(36, Math.round((width * height) / 18_000)));
      flakes = Array.from({ length: count }, () => createFlake(true)).sort(
        (a, b) => a.depth - b.depth,
      );
      draw();
    };

    const draw = () => {
      if (!width || !height) return;

      context.clearRect(0, 0, width, height);

      if (!reducedMotion.matches) {
        context.fillStyle = "#f8fbff";
        for (const flake of flakes) {
          context.globalAlpha = flake.opacity;
          context.beginPath();
          context.ellipse(
            flake.x,
            flake.y,
            flake.radius * 0.78,
            flake.radius * (0.9 + flake.depth * 0.35),
            Math.atan2(flake.vy, flake.vx) - Math.PI / 2,
            0,
            Math.PI * 2,
          );
          context.fill();
        }
      }
    };

    const update = (delta: number, now: number) => {
      const broadWind = Math.sin(now * 0.00012) * 7;
      for (const flake of flakes) {
        flake.age += delta;
        const gust = Math.sin(now * 0.0003 + flake.phase) * (2 + flake.depth * 5);
        const flutter = Math.sin(flake.age * flake.flutterSpeed + flake.phase) * flake.flutter;
        const wind = broadWind + gust + flutter;
        flake.vx += (wind - flake.vx) * Math.min(1, delta * (0.7 + flake.depth));
        flake.vy = Math.min(flake.terminalSpeed, flake.vy + flake.gravity * delta);
        flake.x += flake.vx * delta;
        flake.y += flake.vy * delta;

        if (flake.x < -flake.radius) flake.x = width + flake.radius;
        else if (flake.x > width + flake.radius) flake.x = -flake.radius;

        if (flake.y - flake.radius > height) resetFlake(flake);
      }
    };

    const tick = (now: number) => {
      frame = null;
      if (document.hidden || reducedMotion.matches) return;

      const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 1 / 20;
      lastFrameTime = now;
      update(delta, now);
      draw();
      frameTimeout = window.setTimeout(
        () => {
          frameTimeout = null;
          scheduleFrame();
        },
        Math.max(0, frameInterval - (performance.now() - now)),
      );
    };

    const scheduleFrame = () => {
      if (frame !== null || frameTimeout !== null || document.hidden || reducedMotion.matches)
        return;
      frame = window.requestAnimationFrame(tick);
    };

    const start = () => {
      scheduleFrame();
    };

    const stop = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      if (frameTimeout !== null) window.clearTimeout(frameTimeout);
      frame = null;
      frameTimeout = null;
      lastFrameTime = 0;
    };

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };
    const onMotionChange = () => {
      if (reducedMotion.matches) {
        stop();
        draw();
      } else {
        start();
      }
    };

    resize();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotion.addEventListener("change", onMotionChange);
    if (!reducedMotion.matches) start();

    return () => {
      stop();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotion.removeEventListener("change", onMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="christmas-snow-canvas" />;
}
