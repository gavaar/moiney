import { assertSafeAmount } from "../money";
import { settlementBalance } from "../pipes";
import type { accountingPeriod } from "./accountingPeriod";
import type { MonthlySpendingTotals } from "./monthlySpending";

export type PipeBalances = { fed: number; spent: number; pendingFedAdjustment?: number };
type PeriodKind = NonNullable<ReturnType<typeof accountingPeriod>>["kind"];

export function periodBalances(pipe: PipeBalances, kind: PeriodKind, monthly?: MonthlySpendingTotals) {
  const currentBalanceCents = assertSafeAmount(assertSafeAmount(pipe.fed) - assertSafeAmount(pipe.spent));
  if (kind === "settlement") {
    return { currentBalanceCents, totals: { budgetCents: pipe.fed, spentCents: pipe.spent } };
  }
  if (!monthly) return { currentBalanceCents, totals: undefined };

  const spentCents = assertSafeAmount(monthly.netSpendingCents);
  // External payments count as spending but never draw on this pipe's funding after settlement.
  const locallyPaidCents = assertSafeAmount(spentCents - assertSafeAmount(monthly.externallyPaidCents));
  const budgetCents = assertSafeAmount(settlementBalance(pipe) + locallyPaidCents);
  return { currentBalanceCents, totals: { budgetCents, spentCents } };
}
