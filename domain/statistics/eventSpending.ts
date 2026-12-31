import { eventFinancialContribution, isFinancialEvent, type HistoryEvent } from "../events";
import { monthlyPipeSpending, monthlyTitleSpending, summarizeMonthlySpending } from "./monthlySpending";

export function summarizeMonthlyEventSpending(events: readonly HistoryEvent[]) {
  const transactions: { kind: "feed" | "expense"; title: string; value: number; from?: string; paidFrom?: string }[] = [];
  for (const event of events) {
    if (!isFinancialEvent(event)) continue;
    const contribution = eventFinancialContribution(event);
    if (contribution.incomeCents > 0) {
      transactions.push({ kind: "feed", title: event.title, value: contribution.incomeCents });
    } else if (contribution.grossSpendingCents > 0 || contribution.refundCents > 0) {
      transactions.push({
        kind: "expense",
        title: event.title,
        value: contribution.refundCents - contribution.grossSpendingCents,
        from: event.pipeId,
        paidFrom: event.type === "third_party_transaction" ? event.targetPipeId : undefined,
      });
    }
  }
  return {
    summary: summarizeMonthlySpending(transactions),
    pipeSpending: monthlyPipeSpending(transactions),
    titleSpending: monthlyTitleSpending(transactions),
  };
}
