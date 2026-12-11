import { inclusiveCalendarDays } from "./beijing-time.js";

export const DAY_SCORE_NAMES = ["没有贡献", "少量推进", "稳步推进", "按期推进", "超额推进"];

export function buildDayScoreThresholds(plan, updatedAt = new Date().toISOString()) {
  const totalDays = inclusiveCalendarDays(plan.start, plan.end);
  return { planStart: plan.start, planEnd: plan.end, totalDays,
    dailyAverage: Number((100 / totalDays).toFixed(4)), updatedAt };
}

export function validDayScoreThresholds(value) {
  return Boolean(value && value.totalDays > 0 && Number.isFinite(value.dailyAverage) && value.dailyAverage > 0);
}

export function automaticDayScore(contribution, thresholds) {
  const dailyAverage = thresholds.dailyAverage;
  if (contribution <= 0) return 1;
  if (contribution < dailyAverage * 0.5) return 2;
  if (contribution < dailyAverage) return 3;
  if (contribution < dailyAverage * 1.5) return 4;
  return 5;
}

export function effectiveDayAssessment(date, contribution, stored, thresholds, today) {
  if (stored?.manual) return `${DAY_SCORE_NAMES[stored.level - 1]}（自评）`;
  if (date >= today) return date === today ? "今日进行中" : "尚未到来";
  return `${DAY_SCORE_NAMES[automaticDayScore(contribution, thresholds) - 1]}（系统）`;
}
