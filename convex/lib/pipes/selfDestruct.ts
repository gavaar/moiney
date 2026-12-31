import { deferForMonthlyCapture } from "../monthlyCapture";
import { loadAccountPipes } from "./snapshot";
import { scheduledRules } from "../../../domain/pipes/scheduledRules";
import { settleDueRecurringRules } from "./cron";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { startPipeDeletionOperation, type ScheduleDeletion } from "./delete/operations";
import { applyContingencyCoverage } from "./contingency";
import { recordSettlementHistory } from "../events/settlement";

// Manual completion only wakes due deletions. Once an automatic deletion
// starts, its successors share the same clock through the final settlement.
export type RuleRun =
  | { kind: "manualCompletion"; now: number }
  | { kind: "scheduled"; now: number };

export async function startNextSelfDestruct(
  ctx: MutationCtx, userId: Id<"users">, run: RuleRun, scheduleDeletion: ScheduleDeletion,
): Promise<null> {
  const { now } = run;
  const pipes = await loadAccountPipes(ctx, userId);
  const schedule = scheduledRules(pipes, now);
  // Serialize automatic deletions across the account. The schedule already excludes
  // frozen trees, so other trees can still settle on this run's clock.
  const next = pipes.some(pipe => pipe.deletionJobId) ? undefined : schedule.nextSelfDestruct;
  const canSettle = run.kind === "scheduled" && schedule.groups.length > 0;
  if (!next && !canSettle) return null;
  if (await deferForMonthlyCapture(ctx, userId, now)) return null;
  if (next) {
    // Coverage and freezing are atomic. Deletion inherits the remaining
    // spending, so never consolidate it into funding here.
    const plan = await applyContingencyCoverage(ctx, next, pipes);
    let snapshot = pipes;
    if (plan) {
      const { coveredSource, coverage } = plan;
      await ctx.db.patch("pipes", next._id, { spent: coveredSource.spent });
      await recordSettlementHistory(ctx, {
        before: next, after: coveredSource, coverage,
      }, "self_destruct", now);
      snapshot = pipes.map(pipe => pipe._id === next._id ? coveredSource
        : pipe._id === coverage.before._id ? coverage.after : pipe);
    }
    await startPipeDeletionOperation(ctx, userId, {
      pipeId: next._id, deleteTransactions: false,
    }, scheduleDeletion, snapshot);
  } else {
    await settleDueRecurringRules(ctx, pipes, now, schedule);
  }
  return null;
}
