import { eventFundingCents, type HistoryEvent } from "../events";
import { assertSafeAmount } from "../money";

export type FundingEntry = { pipeId: string; targetPipeId?: string; amountCents: number };
export type MonthlyFunding = { receivedCents: number; releasedCents: number; netCents: number };

export function monthlyFundingEntries(events: readonly HistoryEvent[]): FundingEntry[] {
  const entries: FundingEntry[] = [];
  for (const event of events) {
    const amountCents = eventFundingCents(event);
    if (amountCents !== 0) entries.push({ pipeId: event.pipeId, targetPipeId: event.targetPipeId, amountCents });
  }
  return entries;
}

export function monthlyFundingForScope(entries: readonly FundingEntry[], scope: ReadonlySet<string>): MonthlyFunding {
  let receivedCents = 0;
  let releasedCents = 0;
  for (const { pipeId, targetPipeId, amountCents } of entries) {
    if (!scope.has(pipeId)) continue;
    // Internal movements would inflate both gross amounts even though their net is zero.
    if (targetPipeId !== undefined && scope.has(targetPipeId)) continue;
    if (amountCents > 0) receivedCents = assertSafeAmount(receivedCents + amountCents);
    else releasedCents = assertSafeAmount(releasedCents - amountCents);
  }
  return { receivedCents, releasedCents, netCents: receivedCents - releasedCents };
}
