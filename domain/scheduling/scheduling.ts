export type CronUnit = "days" | "months" | "years";

export const CRON_ANCHOR_HOUR = 5;

/** The report covers the previous calendar month, even when capture runs late. */
export function monthlyCaptureWindow(now: number) {
  const date = new Date(now);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return {
    periodStart: Date.UTC(year, month - 1, 1),
    periodEnd: Date.UTC(year, month, 1),
    cutoff: Date.UTC(year, month, 1, CRON_ANCHOR_HOUR),
    firstDay: date.getUTCDate() === 1,
  };
}

export function computeElapsedIntervals(
  starting: number,
  interval: number,
  unit: CronUnit,
  now: number,
): number {
  const start = new Date(starting);

  if (unit === "days") {
    const anchor = Date.UTC(
      start.getUTCFullYear(),
      start.getUTCMonth(),
      start.getUTCDate(),
      CRON_ANCHOR_HOUR,
    );
    const step = interval * 24 * 60 * 60 * 1000;
    return Math.max(0, Math.floor((now - anchor) / step));
  }

  const nowDate = new Date(now);
  const elapsedMonths =
    (nowDate.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (nowDate.getUTCMonth() - start.getUTCMonth());
  const monthsPerStep = unit === "years" ? interval * 12 : interval;
  return Math.max(0, Math.floor(elapsedMonths / monthsPerStep));
}

type CronAnchor = { year: number; month: number; day: number };

function occurrenceAt(
  anchor: CronAnchor,
  monthsPerStep: number,
  k: number,
): number {
  const monthIndex = anchor.year * 12 + anchor.month + k * monthsPerStep;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = monthIndex % 12;
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  return Date.UTC(
    targetYear,
    targetMonth,
    Math.min(anchor.day, daysInTargetMonth),
    CRON_ANCHOR_HOUR,
  );
}

export function computeCronNextDate(
  starting: number,
  interval: number,
  unit: CronUnit,
  now: number,
): number {
  const start = new Date(starting);
  const anchor: CronAnchor = {
    year: start.getUTCFullYear(),
    month: start.getUTCMonth(),
    day: start.getUTCDate(),
  };
  const anchorTs = Date.UTC(
    anchor.year,
    anchor.month,
    anchor.day,
    CRON_ANCHOR_HOUR,
  );

  if (unit === "days") {
    const step = interval * 24 * 60 * 60 * 1000;
    const steps = Math.max(0, Math.floor((now - anchorTs) / step) + 1);
    return anchorTs + steps * step;
  }

  const monthsPerStep = unit === "years" ? interval * 12 : interval;
  const k = computeElapsedIntervals(starting, interval, unit, now);
  let next = occurrenceAt(anchor, monthsPerStep, k);
  if (next <= now) {
    next = occurrenceAt(anchor, monthsPerStep, k + 1);
  }
  return next;
}

export function countDueCronOccurrences(
  nextDate: number,
  interval: number,
  unit: CronUnit,
  now: number,
): number {
  if (nextDate > now) return 0;

  if (unit === "days") {
    const step = interval * 24 * 60 * 60 * 1000;
    return Math.floor((now - nextDate) / step) + 1;
  }

  const next = new Date(nextDate);
  const anchor: CronAnchor = {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth(),
    day: next.getUTCDate(),
  };
  const monthsPerStep = unit === "years" ? interval * 12 : interval;
  let elapsed = computeElapsedIntervals(nextDate, interval, unit, now);
  if (occurrenceAt(anchor, monthsPerStep, elapsed) > now) elapsed -= 1;
  return Math.max(0, elapsed + 1);
}

export function computeCronIntervalProgress(
  cronNextDate: number,
  interval: number,
  unit: CronUnit,
  now: number,
): number {
  if (interval <= 0) return 0;

  const next = new Date(cronNextDate);
  const anchor: CronAnchor = {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth(),
    day: next.getUTCDate(),
  };

  const stepDuration =
    unit === "days"
      ? interval * 24 * 60 * 60 * 1000
      : cronNextDate -
        occurrenceAt(anchor, unit === "years" ? interval * 12 : interval, -1);

  const fullWindow = 24 * 60 * 60 * 1000;
  const fillSpan = stepDuration - fullWindow;
  if (fillSpan <= 0) return 1;

  // The persisted next occurrence advances only after the account actually settles.
  const elapsed = now - (cronNextDate - stepDuration);
  return Math.max(0, Math.min(1, elapsed / fillSpan));
}
