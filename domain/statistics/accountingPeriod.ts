import type { PipeRule } from "../pipes/rules";

const DAY_MS = 86_400_000;

function utcDay(timestamp: number) {
  return Math.floor(timestamp / DAY_MS) * DAY_MS;
}

export function remainingUtcDays(now: number, deadline: number) {
  return Math.max(0, (utcDay(deadline) - utcDay(now)) / DAY_MS);
}

export type PeriodPipe = {
  rule?: PipeRule;
  createdAt?: number;
  balancePeriodStart?: number;
  cronNextDate?: number;
};

function periodBounds(pipe: PeriodPipe, hasChildren: boolean, now: number) {
  if (!hasChildren && (pipe.rule === "cron" || pipe.rule === "self_destruct")) {
    if (pipe.cronNextDate === undefined || !Number.isFinite(pipe.cronNextDate)) return null;
    return { kind: "settlement", start: pipe.balancePeriodStart, end: utcDay(pipe.cronNextDate) } as const;
  }

  const date = new Date(now);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const monthStart = Date.UTC(year, month, 1);
  const start = pipe.createdAt === undefined ? undefined : Math.max(monthStart, pipe.createdAt);
  return { kind: "calendar", start, end: Date.UTC(year, month + 1, 1) } as const;
}

function periodProgress(startTime: number | undefined, end: number, today: number) {
  if (startTime === undefined) return null;
  const start = utcDay(startTime);
  const totalDays = (end - start) / DAY_MS;
  const elapsedDays = Math.min(totalDays, (today - start) / DAY_MS + 1);
  return elapsedDays > 0 ? { start, totalDays, elapsedDays } : null;
}

/** Today counts toward both elapsed and remaining days. The execution date is excluded. */
export function accountingPeriod(pipe: PeriodPipe, hasChildren: boolean, now: number) {
  const bounds = periodBounds(pipe, hasChildren, now);
  if (!bounds) return null;
  const { kind, start, end } = bounds;
  const today = utcDay(now);
  return {
    kind,
    end,
    remainingDays: remainingUtcDays(now, end),
    progress: periodProgress(start, end, today),
  };
}
