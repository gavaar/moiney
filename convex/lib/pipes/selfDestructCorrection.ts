import { historyOperationFromEvents } from "../../../domain/events";
import { monthlyParentRule, topologyRulePatch } from "../../../domain/pipes/rules";
import { correctedTreeBalances, selfDestructCorrection } from "../../../domain/pipes/selfDestructCorrection";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { historyEventFromDocument } from "../events/persistence";
import { accountingTree, loadAccountPipes } from "./snapshot";

async function verifiedSettlement(
  ctx: QueryCtx, job: Doc<"pipeDeletionJobs">, pipeId: Id<"pipes">, start: number, now: number,
) {
  const history = (type: "settlement" | "pipe_deletion") => ctx.db.query("events")
    .withIndex("by_userId_pipeId_type", q => q.eq("userId", job.userId).eq("pipeId", pipeId).eq("type", type));
  const [archive, duplicate] = await history("pipe_deletion").take(2);
  if (!archive || duplicate || archive.type !== "pipe_deletion" || archive.operationId !== archive._id ||
      archive.pipeType !== "pipe" || archive.ancestorIds.at(-1) !== job.parentPipeId ||
      !Number.isSafeInteger(archive.occurredAt) || archive.occurredAt < Math.floor(job._creationTime) ||
      archive.occurredAt > now) return null;

  const source = await history("settlement").order("desc").first();
  if (source?.type !== "settlement" || source.cause !== "self_destruct" || source.operationId !== source._id ||
      !Number.isSafeInteger(source.occurredAt) || source.occurredAt < start || source.occurredAt > job._creationTime) return null;

  // Legacy self-destruction wrote the settlement and froze the job together,
  // then archived the deletion in a later transaction. Reject ambiguous matches.
  const jobs = await ctx.db.query("pipeDeletionJobs").withIndex("by_userId", q =>
    q.eq("userId", job.userId).gte("_creationTime", source._creationTime).lte("_creationTime", archive._creationTime)).take(2);
  if (jobs.length !== 1 || jobs[0]._id !== job._id) return null;

  const entries = await ctx.db.query("events").withIndex("by_operationId", q => q.eq("operationId", source._id)).take(3);
  try {
    const { canonicalEvent } = historyOperationFromEvents(entries.map(historyEventFromDocument));
    return canonicalEvent.type === "settlement" ? { event: canonicalEvent, ancestorIds: archive.ancestorIds } : null;
  } catch {
    // Incomplete or inconsistent coverage cannot establish the remaining spend.
    return null;
  }
}

export async function planSelfDestructCorrection(
  ctx: QueryCtx, job: Doc<"pipeDeletionJobs">, start: number, now: number,
) {
  const { parentPipeId: parentId, memberPipeIds, initialBalance } = job;
  if (job.selfDestructCorrected || job.phase !== "complete" || job.deleteTransactions ||
      job.historySource !== "events" || typeof initialBalance !== "number" ||
      !parentId || memberPipeIds.length !== 1 || job._creationTime < start) return null;

  const [pipeId] = memberPipeIds;
  const evidence = await verifiedSettlement(ctx, job, pipeId, start, now);
  if (!evidence) return null;
  const delta = selfDestructCorrection(evidence.event, initialBalance);
  if (!delta) return null;

  const pipes = await loadAccountPipes(ctx, job.userId);
  const byId = new Map(pipes.map(pipe => [pipe._id, pipe]));
  if (byId.has(pipeId)) return null;
  let parent: Doc<"pipes"> | undefined;
  for (const id of evidence.ancestorIds) {
    const ancestor = byId.get(id);
    if (!ancestor || ancestor.parentId !== parent?._id) return null;
    parent = ancestor;
  }
  // An original sibling proves the parent never became childless in between.
  if (!parent || !pipes.some(pipe => pipe.parentId === parentId && pipe._creationTime <= job._creationTime) ||
      topologyRulePatch(parent, true, now) || parent.cronNextDate !== monthlyParentRule(now).cronNextDate) return null;
  const tree = accountingTree(pipes, parent);
  if (tree.some(pipe => pipe.deletionJobId)) return null;
  const laterSettlement = await ctx.db.query("events").withIndex("by_userId_pipeId_type", q =>
    q.eq("userId", job.userId).eq("pipeId", parentId).eq("type", "settlement")
      .gte("_creationTime", job._creationTime)).first();
  if (laterSettlement) return null;

  const changes = correctedTreeBalances(tree, parent, delta);
  return changes && { correction: { jobId: job._id, parentId, delta }, changes };
}
