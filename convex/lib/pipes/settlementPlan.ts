import { ConvexError } from "convex/values";
import type { SettlementParentTransfer } from "../../../domain/events";
import { assertSafeAmount } from "../../../domain/money";
import { calculatePipeSettlement } from "../../../domain/pipes";
import type { Doc, Id } from "../../_generated/dataModel";
import type { AppliedContingencyCoverage, ContingencyPlan } from "./contingency";

export type SettlementOutcome = {
  before: Doc<"pipes">;
  after: Doc<"pipes">;
  coverage?: AppliedContingencyCoverage;
  parentTransfer?: SettlementParentTransfer<Id<"pipes">>;
};

/**
 * Settle the covered balance but preserve original spending in history.
 * Resolve against the caller's current parent to validate ownership even when
 * a child keeps its entire balance. Capture the outcome before redistribution.
 */
export function planSettlement(
  before: Doc<"pipes">,
  contingency: ContingencyPlan | undefined,
  options: { now: number; occurrences?: number },
) {
  const { patch, parentTransfer } = calculatePipeSettlement(contingency?.coveredSource ?? before, options);
  const outcome: SettlementOutcome = { before, after: { ...before, ...patch }, coverage: contingency?.coverage };
  return {
    parentId: before.parentId,
    resolve(parent: Doc<"pipes"> | null | undefined) {
      if (before.parentId === undefined) return { patch, outcome, updatedParent: undefined };
      if (!parent || parent._id !== before.parentId || parent.userId !== before.userId || parent._id === before._id) {
        throw new ConvexError({ code: "PIPE_NOT_FOUND" });
      }
      if (parent.deletionJobId) throw new Error("Pipe is being deleted");
      if (!parentTransfer) return { patch, outcome, updatedParent: undefined };
      const { fedDelta } = parentTransfer;
      return {
        patch,
        updatedParent: { ...parent, fed: assertSafeAmount(parent.fed + fedDelta) },
        outcome: {
          ...outcome,
          parentTransfer: { pipeId: parent._id, name: parent.name, icon: parent.icon, amountCents: fedDelta },
        },
      };
    },
  };
}
