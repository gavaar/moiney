import { ConvexError } from "convex/values";
import {
  applyAllocatedCoverage,
  calculateContingencyCoverage,
} from "../../../domain/pipes";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { preparePipeContingencyEligibility } from "../../../domain/pipes/contingencyEligibility";
import { loadAccountPipes } from "./snapshot";

export async function assertContingencyTarget(
  ctx: MutationCtx, userId: Id<"users">, sourceId: Id<"pipes">, targetId: Id<"pipes">,
) {
  if (!preparePipeContingencyEligibility(await loadAccountPipes(ctx, userId))(sourceId).includes(targetId)) throw new ConvexError({ code: "INVALID_CONTINGENCY_TARGET" });
}

export type AppliedContingencyCoverage = { amountCents: number; before: Doc<"pipes">; after: Doc<"pipes"> };
export type ContingencyPlan = { coveredSource: Doc<"pipes">; coverage: AppliedContingencyCoverage };

/** Only settlement uses the covered source. History needs the original source and both donor snapshots. */
export function planContingencyCoverage(
  source: Doc<"pipes">, donor: Doc<"pipes">, amountCents: number,
): ContingencyPlan {
  const { sourceSpent, donorSpent } = applyAllocatedCoverage(source, donor, amountCents);
  return {
    coveredSource: { ...source, spent: sourceSpent },
    coverage: { amountCents, before: donor, after: { ...donor, spent: donorSpent } },
  };
}

/** Writes only the donor's spending. The caller settles the source in the same mutation. */
export async function applyContingencyCoverage(
  ctx: MutationCtx, source: Doc<"pipes">, snapshot?: readonly Doc<"pipes">[],
) {
  if (!source.contingencyPipeId || source.rule === "instant_settlement") return;
  const pipes = snapshot ?? await loadAccountPipes(ctx, source.userId);
  if (!preparePipeContingencyEligibility(pipes)(source._id).includes(source.contingencyPipeId)) return;
  const donor = pipes.find(pipe => pipe._id === source.contingencyPipeId)!;
  const amountCents = calculateContingencyCoverage(source, donor);
  if (amountCents === 0) return;
  const plan = planContingencyCoverage(source, donor, amountCents);
  await ctx.db.patch("pipes", donor._id, { spent: plan.coverage.after.spent });
  return plan;
}
