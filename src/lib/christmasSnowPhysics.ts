/** Keep the accumulated pile low on phones and large screens alike. */
export function snowHeightLimit(viewportHeight: number): number {
  return Math.min(40, Math.max(20, viewportHeight * 0.045));
}

export type SnowSurface = {
  cellWidth: number;
  heights: Float32Array;
  recoveryTargets: Float32Array;
  edgeFactors: Float32Array;
  flow: Float32Array;
  maxHeight: number;
};

export function createSnowSurface(width: number, cellWidth = 4, maxHeight = 72): SnowSurface {
  const count = Math.max(2, Math.ceil(width / cellWidth) + 1);
  const heights = new Float32Array(count);
  const recoveryTargets = new Float32Array(count);
  const edgeFactors = new Float32Array(count);
  const edgeFadeCells = Math.max(
    1,
    Math.min(
      Math.floor((count - 1) / 2),
      Math.max(2, Math.ceil(Math.min(width * 0.28, 120) / cellWidth)),
    ),
  );

  for (let index = 0; index < count; index += 1) {
    const edgeDistance = Math.min(index, count - index - 1);
    const progress = Math.min(1, edgeDistance / edgeFadeCells);
    const edgeFactor = progress ** 4;
    const height =
      (11 + Math.sin(index * 0.17) * 2 + Math.sin(index * 0.061 + 0.8) * 2.2) * edgeFactor;
    edgeFactors[index] = edgeFactor;
    heights[index] = height;
    recoveryTargets[index] = height;
  }

  return {
    cellWidth,
    heights,
    recoveryTargets,
    edgeFactors,
    flow: new Float32Array(count),
    maxHeight,
  };
}

export function accumulateSnow(surface: SnowSurface, x: number, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) return;

  const center = Math.round(x / surface.cellWidth);
  const weights = [0.12, 0.48, 1, 0.48, 0.12];

  for (let offset = -2; offset <= 2; offset += 1) {
    const index = center + offset;
    if (index < 0 || index >= surface.heights.length) continue;

    const maxHeight = surface.maxHeight * surface.edgeFactors[index];
    surface.heights[index] = Math.min(
      maxHeight,
      surface.heights[index] + amount * weights[offset + 2],
    );
    surface.recoveryTargets[index] = Math.max(
      surface.recoveryTargets[index],
      surface.heights[index],
    );
  }
}

export function brushSnowSurface(surface: SnowSurface, x: number, radius: number): void {
  if (radius <= 0) return;

  const first = Math.max(0, Math.floor((x - radius) / surface.cellWidth));
  const last = Math.min(surface.heights.length - 1, Math.ceil((x + radius) / surface.cellWidth));

  for (let index = first; index <= last; index += 1) {
    const distance = Math.abs(index * surface.cellWidth - x) / radius;
    if (distance >= 1) continue;

    const pressure = (1 - distance * distance) ** 2;
    surface.heights[index] *= 1 - pressure * 0.98;
  }
}

export function advanceSnowSurface(
  surface: SnowSurface,
  deltaSeconds: number,
  refillRate: number,
): void {
  const delta = Math.min(Math.max(deltaSeconds, 0), 0.05);
  if (delta === 0) return;

  surface.flow.fill(0);
  for (let index = 0; index < surface.heights.length - 1; index += 1) {
    const difference = surface.heights[index] - surface.heights[index + 1];
    const excessSlope = Math.abs(difference) - 0.6;
    if (excessSlope <= 0) continue;

    const flow = Math.sign(difference) * excessSlope * 0.015 * delta;
    surface.flow[index] -= flow;
    surface.flow[index + 1] += flow;
  }

  for (let index = 0; index < surface.heights.length; index += 1) {
    const height = surface.heights[index] + surface.flow[index];
    const missing = Math.max(0, surface.recoveryTargets[index] - height);
    surface.heights[index] = Math.min(
      surface.maxHeight * surface.edgeFactors[index],
      Math.max(0, height + Math.min(missing, refillRate * delta)),
    );
  }
}
