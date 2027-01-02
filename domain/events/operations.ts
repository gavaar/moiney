import { MAX_AMOUNT, validateTransactionAmount } from "../money/money";
import { retainedSettlementFunding } from "../pipes/pipes";
import type {
  AllocationEvent, FinancialEvent, HistoryEvent, HistoryOperation, PaymentTransactionEvent,
  SettlementBalance, SettlementCoverage, SettlementCoverageEvent, SettlementEvent, SettlementParentTransfer,
} from "./types";

export function isFinancialEvent<T extends { type: HistoryEvent["type"] }>(
  event: T,
): event is Extract<T, { type: FinancialEvent["type"] }> {
  return event.type === "feed" || event.type === "transaction" ||
    event.type === "third_party_transaction" || event.type === "transfer";
}

type AllocationPerspective = Pick<AllocationEvent, "id" | "operationId" | "pipeId" | "targetPipeId" | "amountCents"> & (
  | { type: "allocation"; capacityMovedCents?: number }
  | { type: "automatic_allocation"; sequence: number; reconciliationId?: string }
);

export function isValidAllocationPerspective(event: AllocationPerspective) {
  const { id, operationId, pipeId, targetPipeId, amountCents } = event;
  if (pipeId === targetPipeId || !targetPipeId || !Number.isSafeInteger(amountCents) ||
      (id === operationId ? amountCents >= 0 : amountCents <= 0)) return false;
  if (event.type === "allocation") {
    const { capacityMovedCents = 0 } = event;
    return Math.abs(amountCents) <= MAX_AMOUNT && Number.isSafeInteger(capacityMovedCents) &&
      capacityMovedCents >= 0 && capacityMovedCents <= Math.abs(amountCents);
  }

  // An automatic movement can aggregate more than a single user-entered amount.
  if (event.sequence === 0) return event.reconciliationId === undefined;
  return Number.isSafeInteger(event.sequence) && event.sequence > 0 &&
    !!event.reconciliationId && event.reconciliationId !== operationId;
}

function sameAllocation(a: AllocationEvent, b: AllocationEvent) {
  if (a.type === "allocation") {
    return b.type === "allocation" && a.description === b.description &&
      (a.capacityMovedCents ?? 0) === (b.capacityMovedCents ?? 0);
  }
  return b.type === "automatic_allocation" && a.sequence === b.sequence && a.reconciliationId === b.reconciliationId;
}

function sameBalance(a: SettlementBalance, b: SettlementBalance): boolean {
  return (["capacity", "fed", "spent", "pendingFedAdjustment"] as const).every(field =>
    Number.isSafeInteger(a[field]) && a[field] === b[field]);
}

export function shouldRecordSettlement(
  { cause, before, after, parentTransfer, coverage }: Pick<SettlementEvent, "cause" | "before" | "after" | "parentTransfer" | "coverage">,
): boolean {
  return cause === "manual" || !!parentTransfer || !!coverage || !sameBalance(before, after);
}

export function isValidSettlementParentTransfer({ amountCents, pipeId }: SettlementParentTransfer): boolean {
  return pipeId.length > 0 && Number.isSafeInteger(amountCents) && amountCents !== 0;
}

function sameParentTransfer(a?: SettlementParentTransfer, b?: SettlementParentTransfer) {
  return a?.pipeId === b?.pipeId && a?.amountCents === b?.amountCents && a?.name === b?.name && a?.icon === b?.icon;
}

function assertParentTransfer({ parentTransfer, pipeId, cause, before, after, coverage }: SettlementEvent) {
  if (parentTransfer === undefined) return;
  const coveredSpent = before.spent - (coverage?.amountCents ?? 0);
  const funded = before.fed + before.pendingFedAdjustment;
  const balance = funded - coveredSpent;
  const retained = retainedSettlementFunding(balance, after.capacity);
  if (!isValidSettlementParentTransfer(parentTransfer) ||
      cause === "self_destruct" ||
      parentTransfer.pipeId === pipeId || parentTransfer.pipeId === coverage?.pipeId ||
      ![coveredSpent, funded, balance, after.capacity].every(Number.isSafeInteger) ||
      parentTransfer.amountCents !== balance - retained ||
      after.fed !== retained || after.spent !== 0 || after.pendingFedAdjustment !== 0) {
    throw new Error("Invalid settlement parent transfer");
  }
}

function matchesPerspective(entry: SettlementEvent | SettlementCoverageEvent, snapshot: SettlementCoverage) {
  return entry.pipeId === snapshot.pipeId && entry.name === snapshot.name && entry.icon === snapshot.icon &&
    sameBalance(entry.before, snapshot.before) && sameBalance(entry.after, snapshot.after);
}

/** Complete operations require both perspectives of coverage, even though either can appear alone on a page. */
function resolveSettlementOperation<PipeId extends string, EventId extends string>(
  event: SettlementEvent<PipeId, EventId> | SettlementCoverageEvent<PipeId, EventId>,
  events: readonly HistoryEvent<PipeId, EventId>[],
): HistoryOperation<PipeId, EventId> {
  if (event.type === "settlement_coverage") throw new Error("Coverage requires a canonical settlement");
  assertParentTransfer(event);
  const { coverage, ...settlement } = event;
  if (!coverage) {
    if (events.length !== 1) throw new Error("Invalid history operation");
    return { canonicalEvent: settlement };
  }

  // Coverage aggregates debt and liquidity, so the individual transaction limit does not apply.
  if (!Number.isSafeInteger(coverage.amountCents) || coverage.amountCents <= 0) {
    throw new Error("Coverage requires positive safe integer cents");
  }
  const counterpart = events.find(entry => entry.id !== event.id);
  const expectedDonorAfter = { ...coverage.before, spent: coverage.before.spent + coverage.amountCents };
  if (counterpart?.type !== "settlement_coverage" || counterpart.pipeId === event.pipeId ||
      counterpart.cause !== event.cause || counterpart.coverage.amountCents !== coverage.amountCents ||
      !sameParentTransfer(event.parentTransfer, counterpart.parentTransfer) ||
      !matchesPerspective(counterpart, coverage) || !matchesPerspective(event, counterpart.coverage) ||
      !sameBalance(coverage.after, expectedDonorAfter)) {
    throw new Error("Invalid settlement coverage counterpart");
  }
  return { canonicalEvent: { ...settlement, coverage }, counterpart };
}

function isPaymentTransactionEvent<PipeId extends string, EventId extends string>(
  event: HistoryEvent<PipeId, EventId>,
): event is PaymentTransactionEvent<PipeId, EventId> {
  return event.type === "transaction" && event.targetPipeId !== undefined;
}

function assertMirroredEvents<PipeId extends string, EventId extends string>(
  event: FinancialEvent<PipeId, EventId> & { targetPipeId: PipeId },
  counterpart: FinancialEvent<PipeId, EventId> & { targetPipeId: PipeId },
): void {
  if (event.pipeId === event.targetPipeId ||
    counterpart.pipeId !== event.targetPipeId || counterpart.targetPipeId !== event.pipeId ||
    counterpart.title !== event.title || counterpart.value !== -event.value) {
    throw new Error("Invalid mirrored events");
  }
}

export function historyOperationFromEvents<PipeId extends string, EventId extends string>(
  events: readonly HistoryEvent<PipeId, EventId>[],
): HistoryOperation<PipeId, EventId> {
  if (events.length < 1 || events.length > 2) {
    throw new Error("An operation requires one or two entries");
  }
  const event = events.find((entry) => entry.id === entry.operationId);
  if (!event) {
    throw new Error("Invalid history operation");
  }
  if (events.some((entry) => entry.operationId !== event.operationId ||
    entry.userId !== event.userId || entry.occurredAt !== event.occurredAt)) {
    throw new Error("Inconsistent operation identity");
  }
  for (const entry of events) {
    if (isFinancialEvent(entry)) {
      validateTransactionAmount(entry.value, entry.type === "feed" ? "feed" : "transaction");
    }
  }
  if (event.type === "settlement" || event.type === "settlement_coverage") {
    return resolveSettlementOperation(event, events);
  }
  const counterpart = events.find((entry) => entry.id !== event.id);
  if (event.type === "allocation" || event.type === "automatic_allocation") {
    if (counterpart?.type !== event.type || !isValidAllocationPerspective(event) ||
        counterpart.amountCents !== -event.amountCents || !sameAllocation(event, counterpart) ||
        counterpart.pipeId !== event.targetPipeId || counterpart.targetPipeId !== event.pipeId ||
        counterpart.name !== event.targetName || counterpart.targetName !== event.name ||
        counterpart.icon !== event.targetIcon || counterpart.targetIcon !== event.icon) {
      throw new Error("Invalid allocation counterpart");
    }
    return { canonicalEvent: event, counterpart };
  }
  if (event.type === "transfer") {
    if (counterpart?.type !== "transfer") {
      throw new Error("Operation requires a transfer counterpart");
    }
    assertMirroredEvents(event, counterpart);
    return { canonicalEvent: event, counterpart };
  }
  if (event.type === "third_party_transaction") {
    if (!counterpart || !isPaymentTransactionEvent(counterpart)) {
      throw new Error("Operation requires a payment counterpart");
    }
    assertMirroredEvents(event, counterpart);
    return { canonicalEvent: event, counterpart };
  }
  if (events.length !== 1) {
    throw new Error("Invalid history operation");
  }
  if (isPaymentTransactionEvent(event)) {
    throw new Error("Operation requires a counterpart");
  }
  return { canonicalEvent: event };
}
