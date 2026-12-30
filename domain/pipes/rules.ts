import { assertAmountLimit } from "../money";
import { CRON_ANCHOR_HOUR, computeCronNextDate, countDueCronOccurrences, type CronUnit } from "../scheduling";

export type PipeRule = "spend_overflow" | "instant_settlement" | "cron" | "self_destruct";
export type RuleConfiguration = {
  rule?: PipeRule | null;
  interval?: number;
  unit?: CronUnit;
  starting?: number;
  capUpdateValue?: number;
};
type RuleState = {
  capacity: number;
  rule?: PipeRule;
  capUpdateValue?: number;
  cronNextDate?: number;
  cronInterval?: { interval: number; unit: CronUnit };
};
export type PipeRulePatch = Partial<RuleState>;
export class RuleConfigurationError extends Error {}
const DAY_MS = 86400000;

export function monthlyParentRule(now: number) {
  const date = new Date(now);
  const first = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  return {
    rule: "cron",
    capUpdateValue: undefined,
    cronNextDate: computeCronNextDate(first, 1, "months", now),
    cronInterval: { interval: 1, unit: "months" },
  } as const;
}

export function selfDestructDeadline(date: number): number {
  const day = new Date(date);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), CRON_ANCHOR_HOUR);
}

export function selfDestructProgress(deadline: number, intervalDays: number, now: number): number {
  const duration = Math.round(intervalDays * DAY_MS);
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(1, Math.max(0, 1 - (deadline - now) / duration));
}

/** The date picker edits a UTC day, while stored schedules include the execution hour. */
export function matchesPipeRule(pipe: RuleState, command: RuleConfiguration): boolean {
  if (pipe.rule !== (command.rule ?? undefined)) return false;
  if (command.rule == null) return true;
  if (command.rule === "self_destruct") {
    return command.starting !== undefined && selfDestructDeadline(command.starting) === pipe.cronNextDate;
  }
  if (pipe.capUpdateValue !== command.capUpdateValue) return false;
  if (command.rule !== "cron") return true;
  return pipe.cronInterval !== undefined && pipe.cronNextDate !== undefined && command.starting !== undefined &&
    command.interval === pipe.cronInterval.interval && command.unit === pipe.cronInterval.unit &&
    Math.floor(command.starting / DAY_MS) === Math.floor(pipe.cronNextDate / DAY_MS);
}

export function buildPipeRulePatch(pipe: RuleState, command: RuleConfiguration, now: number): PipeRulePatch | null {
  const patch: PipeRulePatch = {
    rule: command.rule ?? undefined,
    capUpdateValue: undefined,
    cronNextDate: undefined,
    cronInterval: undefined,
  };
  if (command.rule === "self_destruct") {
    const deadline = selfDestructDeadline(command.starting ?? NaN);
    if (!Number.isFinite(deadline) || deadline <= now) {
      throw new RuleConfigurationError("INVALID_SELF_DESTRUCT_DATE");
    }
    if (pipe.rule === "self_destruct" && pipe.cronNextDate === deadline) return null;
    return { ...patch, cronNextDate: deadline, cronInterval: { interval: (deadline - now) / DAY_MS, unit: "days" } };
  }
  if (command.rule != null && command.capUpdateValue !== undefined) {
    patch.capUpdateValue = assertAmountLimit(command.capUpdateValue);
  }
  if (command.rule !== "cron") return patch;
  if (command.interval === undefined || command.unit === undefined || command.starting === undefined) {
    throw new RuleConfigurationError("Cron rule requires interval, unit, and starting");
  }
  if (!Number.isSafeInteger(command.interval) || command.interval <= 0 || !Number.isFinite(new Date(command.starting).getTime())) {
    throw new RuleConfigurationError("INVALID_CRON_SCHEDULE");
  }
  if (matchesPipeRule(pipe, command)) return null;
  patch.cronInterval = { interval: command.interval, unit: command.unit };
  patch.cronNextDate = computeCronNextDate(command.starting, command.interval, command.unit, now);
  if (patch.capUpdateValue !== undefined) {
    const first = computeCronNextDate(command.starting, command.interval, command.unit, command.starting - 1);
    const count = countDueCronOccurrences(first, command.interval, command.unit, now);
    patch.capacity = assertAmountLimit(pipe.capacity + count * patch.capUpdateValue);
  }
  return patch;
}

export const childlessRootRule = {
  rule: "instant_settlement",
  capUpdateValue: undefined,
  cronInterval: undefined,
  cronNextDate: undefined,
  contingencyPipeId: undefined,
} as const;

/** Repair topology-owned rules without advancing a pending monthly reset. */
export function topologyRulePatch(
  pipe: RuleState & { parentId?: string; contingencyPipeId?: string },
  hasChildren: boolean,
  now: number,
) {
  if (!hasChildren && pipe.parentId) return null;
  const hasOptions = pipe.capUpdateValue !== undefined || pipe.contingencyPipeId !== undefined;
  if (!hasChildren) {
    if (pipe.rule === "instant_settlement" && !hasOptions &&
        pipe.cronInterval === undefined && pipe.cronNextDate === undefined) return null;
    return childlessRootRule;
  }

  const { cronInterval, cronNextDate } = pipe;
  if (pipe.rule === "cron" && cronInterval?.unit === "months" && cronInterval.interval === 1 &&
      cronNextDate !== undefined && isMonthlyResetDate(cronNextDate)) {
    return hasOptions ? { capUpdateValue: undefined, contingencyPipeId: undefined } : null;
  }
  return { ...monthlyParentRule(now), contingencyPipeId: undefined };
}

function isMonthlyResetDate(timestamp: number) {
  const date = new Date(timestamp);
  return timestamp === Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, CRON_ANCHOR_HOUR);
}
