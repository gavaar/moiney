import { assertSafeAmount } from "../money";
import { accountingPeriod, type PeriodPipe } from "./accountingPeriod";
import type { MonthlySpendingTotals } from "./monthlySpending";
import { periodBalances, type PipeBalances } from "./periodBalances";

type AllowanceContext = {
  hasChildren: boolean;
  now: number;
  monthly?: MonthlySpendingTotals;
};

function spendingPace(spentCents: number, elapsedDays: number, totalDays: number) {
  // Round the final projection once, with half cents going away from zero for either sign.
  const elapsed = BigInt(elapsedDays);
  const magnitude = BigInt(Math.abs(spentCents)) * BigInt(totalDays);
  const projected = Math.sign(spentCents) * Number((magnitude + elapsed / 2n) / elapsed);
  return {
    elapsedDays,
    dailyAverageCents: spentCents / elapsedDays,
    projectedCents: Number.isSafeInteger(projected) ? projected : null,
  };
}

/** Target and pace are undefined while history loads and null without a known start or length. */
export function pipeAllowance(pipe: PeriodPipe & PipeBalances, { hasChildren, now, monthly }: AllowanceContext) {
  const period = accountingPeriod(pipe, hasChildren, now);
  if (!period) return null;

  const { currentBalanceCents, totals } = periodBalances(pipe, period.kind, monthly);
  const daily = {
    period,
    currentBalanceCents,
    dailyAllowanceCents: period.remainingDays > 0 ? currentBalanceCents / period.remainingDays : null,
  };
  if (!period.progress) return { ...daily, target: null, pace: null };
  if (!totals) return { ...daily, target: undefined, pace: undefined };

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

  function allowanceRecovery() {
    if (budgetCents <= 0) return null;
    if (accumulatedAllowanceCents >= 0) return { status: "available" as const };
    if (spentCents >= budgetCents) return { status: "exhausted" as const };

    // At exact equality the allowance is still zero. Recovery needs the following day.
    const firstPositiveDay = Number(BigInt(spentCents) * days / BigInt(budgetCents)) + 1;
    return { status: "recovering" as const, days: firstPositiveDay - elapsedDays };
  }

  return {
    ...daily,
    pace: spendingPace(spentCents, elapsedDays, totalDays),
    target: {
      ...totals,
      dailyTargetCents: budgetCents / totalDays,
      targetToDateCents: wholeCents + fraction,
      accumulatedAllowanceCents,
      recovery: allowanceRecovery(),
    },
  };
}
