export const BEIJING_TIME_ZONE = "Asia/Shanghai";

const DAY_IN_MILLISECONDS = 86_400_000;

export function beijingToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: BEIJING_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function isoDateDayNumber(date) {
  const [year, month, day] = date.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_IN_MILLISECONDS);
}

export function inclusiveCalendarDays(start, end) {
  return Math.max(1, isoDateDayNumber(end) - isoDateDayNumber(start) + 1);
}

export function completedCalendarDays(start, currentDate) {
  return Math.max(0, isoDateDayNumber(currentDate) - isoDateDayNumber(start));
}

export function completedPlanTimePercent(
  start,
  end,
  currentDate = beijingToday(),
) {
  if (currentDate <= start) return 0;
  if (currentDate > end) return 100;
  return Math.min(
    100,
    (completedCalendarDays(start, currentDate) /
      inclusiveCalendarDays(start, end)) *
      100,
  );
}

export function beijingDateAtNoon(date) {
  return new Date(`${date}T12:00:00+08:00`);
}
