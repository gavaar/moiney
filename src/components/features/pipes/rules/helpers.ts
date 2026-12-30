import { type CronUnit } from "@domain/scheduling";
import { type RuleId } from "./config";
import { divideMoney, parseMoney } from "@domain/money";
import { selfDestructDeadline, type RuleConfiguration } from "@domain/pipes/rules";

type Pacing = "months" | "years";

type EffectiveCron = {
  capUpdateValue: number | undefined;
  interval: number;
  unit: CronUnit;
};

const MONTHLY_PACING_OPTION = { id: "months", label: "Monthly" } as const;
const YEARLY_PACING_OPTION = { id: "years", label: "Yearly" } as const;

export function buildRuleConfiguration({
  selectedRule,
  capNumber,
  effectiveCron,
  starting,
}: {
  selectedRule: RuleId;
  capNumber: number | undefined;
  effectiveCron: EffectiveCron;
  starting: number;
}): RuleConfiguration {
  if (selectedRule === "none") return { rule: undefined };
  if (selectedRule === "self_destruct") return { rule: selectedRule, starting: selfDestructDeadline(starting) };
  if (selectedRule === "cron") {
    return {
      rule: "cron",
      interval: effectiveCron.interval,
      unit: effectiveCron.unit,
      starting,
      capUpdateValue: effectiveCron.capUpdateValue,
    };
  }
  return { rule: selectedRule, capUpdateValue: capNumber };
}

export function getPacingOptions(unit: CronUnit) {
  if (unit === "months") return [MONTHLY_PACING_OPTION];
  if (unit === "years") return [MONTHLY_PACING_OPTION, YEARLY_PACING_OPTION];
  return [];
}

export function calculateEffectiveCron({
  capUpdateValue,
  interval,
  unit,
  pacing,
}: {
  capUpdateValue: number | undefined;
  interval: number;
  unit: CronUnit;
  pacing: Pacing | undefined;
}): {
  capUpdateValue: number | undefined;
  interval: number;
  unit: CronUnit;
  pacingDrift?: number;
} {
  if (capUpdateValue == null || capUpdateValue === 0 || pacing == null) {
    return { capUpdateValue, interval, unit };
  }

  const pacingPeriods =
    pacing === "months" && unit === "years"
      ? interval * 12
      : pacing === unit
        ? interval
        : undefined;

  if (pacingPeriods == null) return { capUpdateValue, interval, unit };

  const divided = divideMoney(capUpdateValue, pacingPeriods);
  return {
    capUpdateValue: divided.rounded,
    interval: 1,
    unit: pacing,
    ...(divided.drift !== 0 ? { pacingDrift: divided.drift } : {}),
  };
}

export function todayMidday(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12),
  );
}

export function unitPlural(count: number, unit: CronUnit): string {
  const base = unit === "days" ? "day" : unit === "months" ? "month" : "year";
  return count === 1 ? base : `${base}s`;
}

export function parseCapValue(value: string): number | undefined {
  if (value.trim() === "") return undefined;
  try {
    return parseMoney(value);
  } catch {
    return undefined;
  }
}
