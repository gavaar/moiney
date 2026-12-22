import type { Doc, Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { inheritedAmounts, matchesDeletionBalance, planPipeDeletion } from "./plan";
import { loadAccountPipes } from "../snapshot";
import { buildChildrenMap, recalculatePipes } from "../../../../domain/pipes";
import type { DeletionPhase, DeletionStartResult } from "./contracts";
import { ensureLivePipeCreationHistory } from "../../pipeHistory";
import { processEventDeletionPage, hasRetainedFinancialHistory } from "./eventTraversal";
import { discardPipeLifecycleHistory, ensurePipeDeletionHistory } from "../../events/lifecycle";

export type ScheduleDeletion = (
  ctx: MutationCtx,
  jobId: Id<"pipeDeletionJobs">,
) => Promise<unknown>;

export function assertPipeNotDeleting(pipe: { deletionJobId?: unknown }) {
  if (pipe.deletionJobId) throw new Error("Pipe is being deleted");
}

/** Deletion freezes and redistribution share the same accounting boundary. */
function accountingTree(pipes: Doc<"pipes">[], member: Doc<"pipes">) {
  const byId = new Map(pipes.map(pipe => [pipe._id, pipe]));
  let root = member;
  while (root.parentId) {
    const parent = byId.get(root.parentId);
    if (!parent) throw new Error("Pipe deletion state is invalid");
    root = parent;
  }
  const children = buildChildrenMap(pipes);
  const tree = [root];
  for (const pipe of tree) tree.push(...(children.get(pipe._id) ?? []));
  return tree;
}

export async function startPipeDeletionOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: {
    pipeId: Id<"pipes">;
    deleteTransactions: boolean;
  },
  scheduleNext: ScheduleDeletion,
  knownPipes?: Doc<"pipes">[],
): Promise<DeletionStartResult> {
  const root = knownPipes ? knownPipes.find((pipe) => pipe._id === args.pipeId) : await ctx.db.get("pipes", args.pipeId);
  if (!root || root.userId !== userId) throw new Error("Pipe not found");

  if (root.deletionJobId) {
    const existing = await ctx.db.get("pipeDeletionJobs", root.deletionJobId);
    if (existing?.userId === userId) {
      return { jobId: existing._id, phase: existing.phase as DeletionPhase };
    }
    throw new Error("Pipe deletion state is invalid");
  }

  const allPipes = knownPipes ?? await loadAccountPipes(ctx, userId);
  const tree = accountingTree(allPipes, root);
  if (tree.some(pipe => pipe.deletionJobId)) throw new Error("Pipe is being deleted");
  const plan = planPipeDeletion(tree, args.pipeId);
  // Reject unsafe sums before any history can be removed in later batches.
  if (plan.parentId) {
    const parent = tree.find(pipe => pipe._id === plan.parentId);
    if (!parent) throw new Error("Pipe deletion state is invalid");
    inheritedAmounts(parent, plan.balance);
  }
  const phase: DeletionPhase = "processingTransactions";
  const jobId = await ctx.db.insert("pipeDeletionJobs", {
    userId,
    parentPipeId: plan.parentId,
    deleteTransactions: args.deleteTransactions,
    memberPipeIds: plan.memberIds,
    initialBalance: plan.balance,
    historySource: "events",
    phase,
    memberIndex: 0,
    role: undefined,
    cursor: undefined,
  });
  for (const pipeId of plan.memberIds) {
    await ctx.db.patch("pipes", pipeId, { deletionJobId: jobId });
  }
  await scheduleNext(ctx, jobId);
  return { jobId, phase };
}

export async function getPipeDeletionStatusOperation(
  ctx: QueryCtx,
  userId: Id<"users">,
  jobId: Id<"pipeDeletionJobs">,
) {
  const job = await ctx.db.get("pipeDeletionJobs", jobId);
  if (!job) return null;
  if (job.userId !== userId) throw new Error("Not authorized");
  return {
    jobId: job._id,
    phase: job.phase,
    deleteTransactions: job.deleteTransactions,
    totalMembers: job.memberPipeIds.length,
    completedMembers:
      job.phase === "complete" ? job.memberPipeIds.length : job.memberIndex,
  };
}

export async function processPipeDeletionOperation(
  ctx: MutationCtx,
  jobId: Id<"pipeDeletionJobs">,
  scheduleNext: ScheduleDeletion,
  onComplete?: (ctx: MutationCtx, userId: Id<"users">) => Promise<unknown>,
): Promise<null> {
  const job = await ctx.db.get("pipeDeletionJobs", jobId);
  if (!job || job.phase === "complete") return null;
  if (job.historySource !== "events") throw new Error("Legacy pipe deletion job is no longer supported");

  if (job.phase === "processingTransactions") {
    const pipeId = job.memberPipeIds[job.memberIndex];
    if (!pipeId) {
      await ctx.db.patch("pipeDeletionJobs", job._id, {
        phase: "readyToFinalize",
        memberIndex: 0,
        role: undefined,
        cursor: undefined,
      });
      await scheduleNext(ctx, job._id);
      return null;
    }

    const page = await processEventDeletionPage(ctx, job, pipeId);

    if (!page.isDone) {
      await ctx.db.patch("pipeDeletionJobs", job._id, {
        cursor: page.continueCursor,
      });
      await scheduleNext(ctx, job._id);
      return null;
    }

    // Finish each member's archive while all ancestors still exist.
    // Do not backfill events only to discard them immediately.
    const retained = !job.deleteTransactions || await hasRetainedFinancialHistory(ctx, job.userId, pipeId);
    if (retained) {
      const pipe = await ctx.db.get("pipes", pipeId);
      if (!pipe) throw new Error("Pipe deletion state is invalid");
      await ensureLivePipeCreationHistory(ctx, pipe);
    } else {
      await discardPipeLifecycleHistory(ctx, job.userId, pipeId);
    }
    if (job.memberIndex + 1 < job.memberPipeIds.length) {
      await ctx.db.patch("pipeDeletionJobs", job._id, {
        memberIndex: job.memberIndex + 1,
        role: undefined,
        cursor: undefined,
      });
    } else {
      await ctx.db.patch("pipeDeletionJobs", job._id, {
        phase: "readyToFinalize",
        memberIndex: 0,
        role: undefined,
        cursor: undefined,
      });
    }
    await scheduleNext(ctx, job._id);
    return null;
  }

  if (job.phase === "readyToFinalize") {
    const allPipes = await loadAccountPipes(ctx, job.userId);
    const byId = new Map(allPipes.map(pipe => [pipe._id, pipe]));
    const deletedIds = new Set(job.memberPipeIds);
    const [rootId] = job.memberPipeIds;
    if (!rootId || job.memberPipeIds.some(id => byId.get(id)?.deletionJobId !== job._id)) {
      throw new Error("Pipe deletion state is invalid");
    }
    const plan = planPipeDeletion(allPipes, rootId);
    if (plan.parentId !== job.parentPipeId || plan.memberIds.length !== deletedIds.size ||
        plan.memberIds.some(id => !deletedIds.has(id))) {
      throw new Error("Pipe deletion state is invalid");
    }
    if (!matchesDeletionBalance(job.initialBalance, plan.balance)) {
      throw new Error("Pipe deletion balance changed");
    }

    const parent = plan.parentId ? byId.get(plan.parentId) : undefined;
    if (plan.parentId && (!parent || parent.deletionJobId)) throw new Error("Pipe deletion state is invalid");
    const inherited = parent && inheritedAmounts(parent, job.initialBalance);
    const remainingPipes = allPipes.filter(pipe => !deletedIds.has(pipe._id));
    for (const pipe of remainingPipes) {
      if (pipe.contingencyPipeId && deletedIds.has(pipe.contingencyPipeId)) {
        await ctx.db.patch("pipes", pipe._id, { contingencyPipeId: undefined });
      }
    }
    const restoreInstant = parent && !parent.parentId && !remainingPipes.some(pipe => pipe.parentId === parent._id);
    const affected = parent ? accountingTree(remainingPipes, parent) : [];
    const reconciled = recalculatePipes(affected.map(pipe =>
      pipe._id === parent?._id ? { ...pipe, ...inherited } : pipe,
    ));

    const deletedAt = Date.now();
    for (const pipeId of job.memberPipeIds) {
      const creation = await ctx.db.query("events").withIndex("by_userId_pipeId_type", q =>
        q.eq("userId", job.userId).eq("pipeId", pipeId).eq("type", "pipe_creation")).unique();
      if (creation) {
        const pipe = byId.get(pipeId)!;
        const parent = pipe.parentId ? byId.get(pipe.parentId) ?? null : null;
        const { snapshot } = await ensureLivePipeCreationHistory(ctx, pipe, parent);
        await ensurePipeDeletionHistory(ctx, snapshot, deletedAt);
      }
      await ctx.db.delete("pipes", pipeId);
    }
    for (const update of reconciled) {
      if (update._id === parent?._id) {
        await ctx.db.patch("pipes", update._id, {
          ...inherited,
          fed: update.fed,
          ...(restoreInstant && {
            rule: "instant_settlement",
            capUpdateValue: undefined,
            cronNextDate: undefined,
            cronInterval: undefined,
          }),
        });
      } else if (byId.get(update._id)?.fed !== update.fed) {
        await ctx.db.patch("pipes", update._id, { fed: update.fed });
      }
    }
    await ctx.db.patch("pipeDeletionJobs", job._id, {
      phase: "complete",
    });
    await onComplete?.(ctx, job.userId);
  }
  return null;
}
