import { useEffect, useRef } from "react";

import {
  accumulateSnow,
  advanceSnowSurface,
  brushSnowSurface,
  createSnowSurface,
  snowHeightLimit,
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
    let surface = createSnowSurface(1);
    let snowGradient: CanvasGradient | null = null;
    let flakes: Snowflake[] = [];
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

      const maxSnowHeight = snowHeightLimit(height);
      surface = createSnowSurface(width, 8, maxSnowHeight);
      if (reducedMotion.matches) {
        for (let index = 0; index < surface.heights.length; index += 1) {
          surface.heights[index] = maxSnowHeight * surface.edgeFactors[index]
            * (0.78 + 0.1 * Math.sin(index * 0.17) + 0.08 * Math.sin(index * 0.061));
        }
      }
      snowGradient = context.createLinearGradient(0, height - maxSnowHeight, 0, height);
      snowGradient.addColorStop(0, "rgba(255, 255, 255, 0.99)");
      snowGradient.addColorStop(0.35, "rgba(252, 253, 255, 0.97)");
      snowGradient.addColorStop(1, "rgba(240, 246, 252, 0.94)");
      const count = Math.min(140, Math.max(36, Math.round((width * height) / 18_000)));
      flakes = Array.from({ length: count }, () => createFlake(true)).sort(
        (a, b) => a.depth - b.depth,
      );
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

    const draw = () => {
      const gradient = snowGradient;
      if (!width || !height || !gradient) return;

      context.clearRect(0, 0, width, height);

      drawSurfacePath();
      context.lineTo(width, height);
      context.lineTo(0, height);
      context.closePath();
      context.globalAlpha = 1;
      context.fillStyle = gradient;
      context.fill();

      // Deterministic fine grains follow the surface; no filters or new particles.
      context.fillStyle = "rgba(170, 198, 221, 0.3)";
      context.beginPath();
      for (let index = 0; index < surface.heights.length; index += 2) {
        const depth = surface.heights[index];
        if (depth < 4) continue;
        const x = index * surface.cellWidth;
        const y = height - depth + 3 + ((index * 13) % Math.max(1, depth - 3));
        context.moveTo(x + 0.8, y);
        context.arc(x, y, 0.8, 0, Math.PI * 2);
      }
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

      // Broad settling keeps growth visible without increasing flake count or frame rate.
      for (let index = 0; index < surface.heights.length; index += 1) {
        const localCap = surface.maxHeight * surface.edgeFactors[index]
          * (0.78 + 0.1 * Math.sin(index * 0.17) + 0.08 * Math.sin(index * 0.061));
        surface.heights[index] = Math.min(surface.maxHeight * surface.edgeFactors[index],
          surface.heights[index] + Math.max(0, localCap - surface.heights[index]) * delta * 0.025);
        surface.recoveryTargets[index] = Math.max(surface.recoveryTargets[index], surface.heights[index]);
      }
      advanceSnowSurface(surface, delta, 0.42);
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
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotion.addEventListener("change", onMotionChange);
    if (!reducedMotion.matches) start();

    return () => {
      stop();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotion.removeEventListener("change", onMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="christmas-snow-canvas" />;
}
