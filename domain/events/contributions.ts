import { validateTransactionAmount } from "../money/money";
import { isFinancialEvent, isValidAllocationPerspective } from "./operations";
import type { HistoryEvent } from "./types";

/** Signed funding from this pipe's perspective, even when the other entry is on another page. */
export function eventFundingCents(event: HistoryEvent): number {
  if (event.type === "feed") return validateTransactionAmount(event.value, "feed");
  if (event.type === "transfer") return validateTransactionAmount(event.value, "transaction");
  if (event.type === "allocation" || event.type === "automatic_allocation") {
    if (!isValidAllocationPerspective(event)) throw new Error("Invalid allocation entry");
    return event.amountCents;
  }
  return 0;
}

export type EventFinancialContribution = {
  incomeCents: number;
  grossSpendingCents: number;
  refundCents: number;
};

export function eventFinancialContribution(event: HistoryEvent): EventFinancialContribution {
  if (isFinancialEvent(event)) {
    validateTransactionAmount(event.value, event.type === "feed" ? "feed" : "transaction");
  }
  const spendingValue = event.type === "third_party_transaction" ||
    (event.type === "transaction" && event.targetPipeId === undefined)
    ? event.value
    : 0;
  return {
    incomeCents: event.type === "feed" ? event.value : 0,
    grossSpendingCents: spendingValue < 0 ? -spendingValue : 0,
    refundCents: spendingValue > 0 ? spendingValue : 0,
  };
}
