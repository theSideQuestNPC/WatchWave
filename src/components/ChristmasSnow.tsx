import { useEffect, useRef } from "react";

import {
  accumulateSnow,
  advanceSnowSurface,
  brushSnowSurface,
  createSnowSurface,
} from "@/lib/christmasSnowPhysics";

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

type ChristmasLight = {
  x: number;
  colorPhase: number;
};

const LIGHT_COLORS = [
  { color: "#ff3b47", glowColor: "255, 59, 71" },
  { color: "#ffc84a", glowColor: "255, 200, 74" },
  { color: "#40ec83", glowColor: "64, 236, 131" },
  { color: "#43caff", glowColor: "67, 202, 255" },
] as const;

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function ChristmasSnow() {
  return <ChristmasEffects variant="snow" />;
}

export function ChristmasLights() {
  return <ChristmasEffects variant="lights" />;
}

function ChristmasEffects({ variant }: { variant: "snow" | "lights" }) {
  const lightsOnly = variant === "lights";
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let scale = 1;
    let surface = createSnowSurface(1);
    let snowGradient: CanvasGradient | null = null;
    let flakes: Snowflake[] = [];
    let lights: ChristmasLight[] = [];
    let frame: number | null = null;
    let frameTimeout: number | null = null;
    let lastFrameTime = 0;
    let previousPointer: { x: number; y: number } | null = null;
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

      if (!lightsOnly) {
        const maxSnowHeight = Math.min(88, Math.max(38, height * 0.095));
        surface = createSnowSurface(width, 8, maxSnowHeight);
        snowGradient = context.createLinearGradient(0, height - maxSnowHeight, 0, height);
        snowGradient.addColorStop(0, "rgba(255, 255, 255, 0.99)");
        snowGradient.addColorStop(0.35, "rgba(252, 253, 255, 0.97)");
        snowGradient.addColorStop(1, "rgba(240, 246, 252, 0.94)");
        const count = Math.min(140, Math.max(36, Math.round((width * height) / 18_000)));
        flakes = Array.from({ length: count }, () => createFlake(true)).sort(
          (a, b) => a.depth - b.depth,
        );
      }
      const lightCount = Math.max(6, Math.min(14, Math.round(width / 140)));
      lights = lightsOnly
        ? Array.from({ length: lightCount }, (_, index) => ({
            x: ((index + 1) / (lightCount + 1)) * width,
            colorPhase: index % LIGHT_COLORS.length,
          }))
        : [];
      draw();
    };

    const drawSurfacePath = () => {
      const heights = surface.heights;
      context.beginPath();
      context.moveTo(0, height - heights[0]);
      for (let index = 1; index < heights.length; index += 1) {
        const previousX = Math.min((index - 1) * surface.cellWidth, width);
        const previousY = height - heights[index - 1];
        const x = Math.min(index * surface.cellWidth, width);
        const y = height - heights[index];
        context.quadraticCurveTo(previousX, previousY, (previousX + x) / 2, (previousY + y) / 2);
      }
      context.lineTo(width, height - heights[heights.length - 1]);
    };

    const drawDecorations = (now: number) => {
      if (!lights.length) return;

      const snowLineAt = (x: number) => {
        const index = Math.max(
          0,
          Math.min(surface.heights.length - 1, Math.round(x / surface.cellWidth)),
        );
        return height - surface.heights[index];
      };
      const cordYAt = (x: number) => {
        const progress = x / width;
        const swag = lightsOnly
          ? (1 - Math.cos(progress * Math.PI * 6)) * 1.2
          : (1 - Math.cos(progress * Math.PI * 6)) * 9;
        return lightsOnly
          ? height - 34 + swag + Math.sin(progress * Math.PI * 6) * 0.4
          : snowLineAt(x) - 44 + swag + Math.sin(progress * Math.PI * 6) * 1.5;
      };

      context.beginPath();
      const cordSteps = Math.max(80, Math.ceil(width / 5));
      for (let step = 0; step <= cordSteps; step += 1) {
        const x = (step / cordSteps) * width;
        const y = cordYAt(x);
        if (step === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.globalAlpha = 1;
      context.strokeStyle = "#171717";
      context.lineWidth = 2.6;
      context.lineCap = "round";
      context.stroke();
      context.strokeStyle = "rgba(255, 255, 255, 0.2)";
      context.lineWidth = 0.7;
      context.stroke();

      for (let index = 0; index < lights.length; index += 1) {
        const light = lights[index];
        const wireY = cordYAt(light.x);
        const centerY = wireY + (lightsOnly ? 10 : 17);
        const colorIndex = (Math.floor(now / 600) + light.colorPhase) % LIGHT_COLORS.length;
        const { color: bulbColor, glowColor } = LIGHT_COLORS[colorIndex];

        const bloomRadius = lightsOnly ? 12 : 56;
        const bloom = context.createRadialGradient(
          light.x,
          centerY,
          0,
          light.x,
          centerY,
          bloomRadius,
        );
        bloom.addColorStop(0, `rgba(${glowColor}, ${lightsOnly ? 0.3 : 0.48})`);
        bloom.addColorStop(0.16, `rgba(${glowColor}, ${lightsOnly ? 0.2 : 0.32})`);
        bloom.addColorStop(0.48, `rgba(${glowColor}, ${lightsOnly ? 0.07 : 0.1})`);
        bloom.addColorStop(1, `rgba(${glowColor}, 0)`);
        context.globalCompositeOperation = "lighter";
        context.fillStyle = bloom;
        context.beginPath();
        context.arc(light.x, centerY, bloomRadius, 0, Math.PI * 2);
        context.fill();
        context.globalCompositeOperation = "source-over";

        context.fillStyle = "#171717";
        context.fillRect(light.x - 3.5, wireY - 1, 7, 8);
        context.fillStyle = "#55504a";
        context.fillRect(light.x - 3.5, wireY + 1, 7, 1);
        context.fillRect(light.x - 3.5, wireY + 4, 7, 1);

        context.fillStyle = bulbColor;
        context.beginPath();
        context.moveTo(light.x - 3, wireY + 6);
        context.bezierCurveTo(light.x - 3, wireY + 10, light.x - 7, centerY - 4, light.x - 7, centerY);
        context.bezierCurveTo(light.x - 7, centerY + 7, light.x - 3, centerY + 11, light.x, centerY + 12);
        context.bezierCurveTo(light.x + 3, centerY + 11, light.x + 7, centerY + 7, light.x + 7, centerY);
        context.bezierCurveTo(light.x + 7, centerY - 4, light.x + 3, wireY + 10, light.x + 3, wireY + 6);
        context.closePath();
        context.fill();

        context.strokeStyle = "rgba(255, 255, 255, 0.5)";
        context.lineWidth = 1;
        context.stroke();
        context.strokeStyle = "rgba(255, 255, 255, 0.82)";
        context.lineWidth = 1.5;
        context.beginPath();
        context.moveTo(light.x - 3, centerY - 4);
        context.quadraticCurveTo(light.x - 5, centerY, light.x - 3, centerY + 4);
        context.stroke();
      }

      context.globalAlpha = 1;
      context.globalCompositeOperation = "source-over";
    };

    const draw = (now = 0) => {
      const gradient = snowGradient;
      if (!width || !height || (!lightsOnly && !gradient)) return;

      context.clearRect(0, 0, width, height);

      if (!lightsOnly && gradient) {
        drawSurfacePath();
        context.lineTo(width, height);
        context.lineTo(0, height);
        context.closePath();
        context.globalAlpha = 1;
        context.fillStyle = gradient;
        context.fill();

        drawSurfacePath();
        context.strokeStyle = "rgba(255, 255, 255, 0.88)";
        context.lineWidth = 1.8;
        context.stroke();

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
      } else if (lightsOnly) {
        drawDecorations(now);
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

        const index = Math.max(
          0,
          Math.min(surface.heights.length - 1, Math.round(flake.x / surface.cellWidth)),
        );
        if (flake.y + flake.radius >= height - surface.heights[index]) {
          accumulateSnow(surface, flake.x, 0.7 + flake.depth * 0.9);
          resetFlake(flake);
        }
      }

      advanceSnowSurface(surface, delta, 0.42);
    };

    const tick = (now: number) => {
      frame = null;
      if (document.hidden || reducedMotion.matches) return;

      const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 1 / 20;
      lastFrameTime = now;
      if (!lightsOnly) update(delta, now);
      draw(now);
      frameTimeout = window.setTimeout(() => {
        frameTimeout = null;
        scheduleFrame();
      }, Math.max(0, frameInterval - (performance.now() - now)));
    };

    const scheduleFrame = () => {
      if (frame !== null || frameTimeout !== null || document.hidden || reducedMotion.matches) return;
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
    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion.matches || (event.pointerType !== "mouse" && event.pointerType !== "pen")) {
        previousPointer = null;
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const index = Math.max(
        0,
        Math.min(surface.heights.length - 1, Math.round(point.x / surface.cellWidth)),
      );
      const snowline = height - surface.heights[index];
      if (point.y < snowline - 14 || point.y > height) {
        previousPointer = null;
        return;
      }

      const radius = 38;
      const distance = previousPointer
        ? Math.hypot(point.x - previousPointer.x, point.y - previousPointer.y)
        : 0;
      const steps = Math.max(1, Math.ceil(distance / 12));
      for (let step = 0; step <= steps; step += 1) {
        const progress = step / steps;
        const x = previousPointer
          ? previousPointer.x + (point.x - previousPointer.x) * progress
          : point.x;
        brushSnowSurface(surface, x, radius);
      }
      previousPointer = point;
    };

    resize();
    window.addEventListener("resize", resize);
    if (!lightsOnly) window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotion.addEventListener("change", onMotionChange);
    if (!reducedMotion.matches) start();

    return () => {
      stop();
      window.removeEventListener("resize", resize);
      if (!lightsOnly) window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotion.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={lightsOnly ? "christmas-lights-canvas" : "christmas-snow-canvas"}
    />
  );
}
