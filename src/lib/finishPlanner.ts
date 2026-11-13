export const HARD_CAP_MIN = 16 * 60;
export const COMFORT_MIN = 4 * 60;

export interface FinishPlanInput {
  episodesLeft: number;
  avgMinutes: number;
  perDay: number;
  skipWeekends: boolean;
  startDate: Date;
}

export interface FinishPlanResult {
  watchDays: number;
  finishDate: Date;
  timePerDay: number;
  totalWatchTime: number;
}

export function getPaceLimits(avgMinutes: number, episodesLeft: number) {
  const safeMinutes = Math.max(1, avgMinutes);
  const max = Math.max(1, Math.min(episodesLeft || 1, Math.floor(HARD_CAP_MIN / safeMinutes)));
  const steady = Math.max(1, Math.min(max, Math.round(90 / safeMinutes)));
  const binge = Math.min(
    max,
    Math.max(steady + 1, Math.min(max, Math.round(COMFORT_MIN / safeMinutes))),
  );
  const presets = [
    { label: "Relaxed", value: 1 },
    { label: "Steady", value: steady },
    { label: "Binge", value: binge },
  ].filter(
    (preset, index, list) =>
      (preset.label !== "Binge" || episodesLeft >= 6) &&
      list.findIndex((other) => other.value === preset.value) === index,
  );
  return { max, presets };
}

export function calculateFinishPlan(input: FinishPlanInput): FinishPlanResult | null {
  const episodesLeft = Math.max(0, Math.floor(input.episodesLeft));
  if (episodesLeft === 0) return null;
  const avgMinutes = Math.max(1, input.avgMinutes);
  const perDay = Math.max(1, Math.floor(input.perDay));
  const watchDays = Math.ceil(episodesLeft / perDay);
  const finishDate = new Date(input.startDate);
  while (input.skipWeekends && (finishDate.getDay() === 0 || finishDate.getDay() === 6)) {
    finishDate.setDate(finishDate.getDate() + 1);
  }
  let remaining = watchDays - 1;
  while (remaining > 0) {
    finishDate.setDate(finishDate.getDate() + 1);
    if (!input.skipWeekends || (finishDate.getDay() !== 0 && finishDate.getDay() !== 6)) {
      remaining -= 1;
    }
  }
  const timePerDay = Math.min(perDay, episodesLeft) * avgMinutes;
  return {
    watchDays,
    finishDate,
    timePerDay,
    totalWatchTime: episodesLeft * avgMinutes,
  };
}
