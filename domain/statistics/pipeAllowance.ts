import { assertSafeAmount } from "../money";
import { accountingPeriod, type PeriodPipe } from "./accountingPeriod";
import type { MonthlySpendingTotals } from "./monthlySpending";
import { periodBalances, type PipeBalances } from "./periodBalances";

type AllowanceContext = {
  hasChildren: boolean;
  now: number;
  monthly?: MonthlySpendingTotals;
};

/** A missing target is undefined while history loads and null when the period has no known start or length. */
export function pipeAllowance(pipe: PeriodPipe & PipeBalances, { hasChildren, now, monthly }: AllowanceContext) {
  const period = accountingPeriod(pipe, hasChildren, now);
  if (!period) return null;

  const { currentBalanceCents, totals } = periodBalances(pipe, period.kind, monthly);
  const daily = {
    period,
    currentBalanceCents,
    dailyAllowanceCents: period.remainingDays > 0 ? currentBalanceCents / period.remainingDays : null,
  };
  if (!period.progress) return { ...daily, target: null };
  if (!totals) return { ...daily, target: undefined };

  const { totalDays, elapsedDays } = period.progress;
  const { budgetCents, spentCents } = totals;
  // Keep the fractional cent separate until after subtraction. Large subtree
  // totals can otherwise round a small surplus or deficit to a whole cent.
  const accrued = BigInt(budgetCents) * BigInt(elapsedDays);
  const days = BigInt(totalDays);
  const wholeCents = Number(accrued / days);
  const fraction = Number(accrued % days) / totalDays;
  const accumulatedAllowanceCents = wholeCents - spentCents + fraction;
  assertSafeAmount(Math.trunc(accumulatedAllowanceCents));

  return {
    ...daily,
    target: {
      ...totals,
      dailyTargetCents: budgetCents / totalDays,
      targetToDateCents: wholeCents + fraction,
      accumulatedAllowanceCents,
    },
  };
}
