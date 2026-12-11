import { inclusiveCalendarDays } from "./beijing-time.js";

export function datePosition(start, end, date) {
  const offset = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000;
  return Math.max(0, Math.min(100, offset / inclusiveCalendarDays(start, end) * 100));
}

export function timelineTicks(start, end) {
  const monthly = inclusiveCalendarDays(start, end) > 70;
  const monthStep = Math.max(1, Math.ceil(inclusiveCalendarDays(start, end) / 365));
  const date = new Date(`${start}T00:00:00Z`);
  const ticks = [];
  if (monthly) { date.setUTCDate(1); if (date.toISOString().slice(0, 10) < start) date.setUTCMonth(date.getUTCMonth() + 1); }
  while (date.toISOString().slice(0, 10) <= end) {
    const iso = date.toISOString().slice(0, 10);
    ticks.push({ date: iso, position: datePosition(start, end, iso),
      label: monthly ? `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}` : `${date.getUTCMonth() + 1}/${date.getUTCDate()}` });
    if (monthly) date.setUTCMonth(date.getUTCMonth() + monthStep); else date.setUTCDate(date.getUTCDate() + 7);
  }
  return ticks;
}

export function phaseDisplayPosition(plan, phase) {
  const start = phase.start < plan.start ? plan.start : phase.start;
  const end = phase.end > plan.end ? plan.end : phase.end;
  if (start > end) return { left: "0%", width: "0%", display: "none" };
  return { left: `${datePosition(plan.start, plan.end, start)}%`,
    width: `${inclusiveCalendarDays(start, end) / inclusiveCalendarDays(plan.start, plan.end) * 100}%` };
}
