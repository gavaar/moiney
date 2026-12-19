import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { shouldRecordSettlement, type SettlementBalance, type SettlementCause } from "../../../domain/events";
import { insertHistoryOperation } from "./persistence";
import type { SettlementOutcome } from "../pipes/settlementPlan";

function balance(pipe: Pick<Doc<"pipes">, "fed" | "spent" | "capacity" | "pendingFedAdjustment">): SettlementBalance {
  return { capacity: pipe.capacity, fed: pipe.fed, spent: pipe.spent, pendingFedAdjustment: pipe.pendingFedAdjustment ?? 0 };
}

function perspective(before: Doc<"pipes">, after: Doc<"pipes">) {
  return {
    pipeId: before._id,
    name: before.name,
    icon: before.icon,
    before: balance(before),
    after: balance(after),
  };
}

/** Records direct rule effects before tree redistribution. */
export async function recordSettlementHistory(
  ctx: MutationCtx,
  { before, after, coverage, parentTransfer }: SettlementOutcome,
  cause: SettlementCause,
  now: number,
) {
  const operation = {
    userId: before.userId,
    occurredAt: now,
    cause,
    ...(parentTransfer ? { parentTransfer } : {}),
  };
  const source = perspective(before, after);
  const donor = coverage && perspective(coverage.before, coverage.after);
  const canonicalEvent = {
    type: "settlement" as const,
    ...operation,
    ...source,
    ...(coverage && donor ? { coverage: { amountCents: coverage.amountCents, ...donor } } : {}),
  };
  if (!shouldRecordSettlement(canonicalEvent)) return;

  // Either perspective can be the only entry on a history page.
  const counterpart = coverage && donor ? {
    type: "settlement_coverage" as const,
    ...operation,
    ...donor,
    coverage: { amountCents: coverage.amountCents, ...source },
  } : undefined;
  await insertHistoryOperation(ctx, { canonicalEvent, counterpart });
}
