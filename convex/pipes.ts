import { v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireAuth } from "./lib/auth";
import { ruleConfigurationFields } from "./lib/pipes/ruleConfig";
import { fundingModeValidator } from "./lib/pipes/fundingMode";
import { monthlyCaptureWindow } from "../domain/scheduling";
import { scheduledRules } from "../domain/pipes/scheduledRules";
import { loadAccountPipes } from "./lib/pipes/snapshot";
import { startNextSelfDestruct, type RuleRun } from "./lib/pipes/selfDestruct";
import {
  addFeedOperation,
  addPipeOperation,
  allocateFundingOperation,
  distributeFundingOperation,
  type CronContinuation,
  executePipeRuleNowOperation,
  projectPipeCatalog,
  runDueCronRulesOperation,
  settleDueRecurringRules,
  updatePipeOperation,
} from "./lib/pipes";
import {
  deletionStartResult,
  deletionStatus,
  getPipeDeletionStatusOperation,
  processPipeDeletionOperation,
  startPipeDeletionOperation,
} from "./lib/pipes";

function schedulePipeDeletion(
  ctx: MutationCtx,
  jobId: Id<"pipeDeletionJobs">,
  rulesNow?: number,
): Promise<unknown> {
  return ctx.scheduler.runAfter(0, internal.pipes.processPipeDeletion, { jobId, rulesNow });
}

function scheduleDueCronRules(
  ctx: MutationCtx,
  args: CronContinuation,
): Promise<unknown> {
  return ctx.scheduler.runAfter(0, internal.pipes.runDueCronRules, args);
}

export const startPipeDeletion = mutation({
  args: {
    pipeId: v.id("pipes"),
    deleteTransactions: v.boolean(),
  },
  returns: deletionStartResult,
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await startPipeDeletionOperation(
      ctx,
      userId,
      args,
      schedulePipeDeletion,
    );
  },
});

export const getPipeDeletionStatus = query({
  args: { jobId: v.id("pipeDeletionJobs") },
  returns: deletionStatus,
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await getPipeDeletionStatusOperation(ctx, userId, args.jobId);
  },
});

export const processPipeDeletion = internalMutation({
  args: { jobId: v.id("pipeDeletionJobs"), rulesNow: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    return await processPipeDeletionOperation(
      ctx,
      args.jobId,
      (ctx, jobId) => schedulePipeDeletion(ctx, jobId, args.rulesNow),
      (ctx, userId) => ctx.scheduler.runAfter(0, internal.pipes.processDueSelfDestructForUser, { userId, now: args.rulesNow }),
    );
  },
});

export const distributeFunding = mutation({
  args: {
    pipeId: v.id("pipes"),
    movements: v.array(v.object({ from: v.id("pipes"), to: v.id("pipes"), amountCents: v.number() })),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return distributeFundingOperation(ctx, userId, args, Date.now());
  },
});

export const allocateFunding = mutation({
  args: {
    from: v.id("pipes"),
    to: v.id("pipes"),
    amountCents: v.number(),
    expectedCapacityMovedCents: v.optional(v.number()),
    description: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await allocateFundingOperation(ctx, userId, args, Date.now());
  },
});

export const addFeed = mutation({
  args: {
    name: v.string(),
    icon: v.string(),
    description: v.optional(v.string()),
    sourceType: v.optional(
      v.union(v.literal("feed"), v.literal("boiler")),
    ),
    initialFed: v.optional(v.number()),
    contributedFed: v.optional(v.number()),
  },
  returns: v.id("pipes"),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await addFeedOperation(ctx, userId, args);
  },
});

export const addPipe = mutation({
  args: {
    name: v.string(),
    icon: v.string(),
    description: v.optional(v.string()),
    priority: v.number(),
    fundingMode: v.optional(fundingModeValidator),
    capacity: v.number(),
    parentId: v.id("pipes"),
    ruleConfig: v.optional(v.object(ruleConfigurationFields)),
    contingencyPipeId: v.optional(v.id("pipes")),
  },
  returns: v.id("pipes"),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await addPipeOperation(ctx, userId, args, Date.now());
  },
});

export const updatePipe = mutation({
  args: {
    pipeId: v.id("pipes"),
    name: v.optional(v.string()),
    icon: v.optional(v.string()),
    description: v.optional(v.union(v.string(), v.null())),
    contingencyPipeId: v.optional(v.union(v.id("pipes"), v.null())),
    priority: v.optional(v.number()),
    fundingMode: v.optional(fundingModeValidator),
    capacity: v.optional(v.number()),
    ruleConfig: v.optional(v.object(ruleConfigurationFields)),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await updatePipeOperation(ctx, userId, args);
  },
});

export const updatePipeRule = mutation({
  args: {
    pipeId: v.id("pipes"),
    ...ruleConfigurationFields,
  },
  returns: v.null(),
  handler: async (ctx, { pipeId, ...ruleConfig }) => {
    const userId = await requireAuth(ctx);
    return await updatePipeOperation(ctx, userId, { pipeId, ruleConfig });
  },
});

export const executePipeRuleNow = mutation({
  args: {
    pipeId: v.id("pipes"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await executePipeRuleNowOperation(
      ctx,
      userId,
      args.pipeId,
      Date.now(),
    );
  },
});

/** On the first, each report releases only its own account's rules. */
export const runDailyAccounting = internalMutation({
  args: { now: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const now = args.now ?? Date.now();
    if (monthlyCaptureWindow(now).firstDay) {
      await ctx.scheduler.runAfter(0, internal.monthlySpendingStats.capturePreviousMonth, { now, runRules: true });
    } else {
      await scheduleDueCronRules(ctx, { now });
    }
    return null;
  },
});

export const runAccountRules = internalMutation({
  args: { userId: v.id("users"), now: v.number() },
  returns: v.null(),
  handler: async (ctx, { userId, now }): Promise<null> => {
    const pipes = await loadAccountPipes(ctx, userId);
    const schedule = scheduledRules(pipes, now);
    await settleDueRecurringRules(ctx, pipes, now, schedule);
    if (schedule.nextSelfDestruct) {
      await ctx.scheduler.runAfter(0, internal.pipes.processDueSelfDestructForUser, { userId, now });
    }
    return null;
  },
});

export const runDueCronRules = internalMutation({
  args: {
    now: v.optional(v.number()),
    cursor: v.optional(v.string()),
    pendingPipeIds: v.optional(v.array(v.id("pipes"))),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    return runDueCronRulesOperation(ctx, args, scheduleDueCronRules,
      (ctx, now) => ctx.scheduler.runAfter(0, internal.pipes.runDueSelfDestructRules, { now }));
  },
});

export const runDueSelfDestructRules = internalMutation({
  args: { now: v.number(), cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const page = await ctx.db.query("pipes")
      .withIndex("by_rule_cronNextDate", (q) => q.eq("rule", "self_destruct").lte("cronNextDate", args.now))
      .paginate({ numItems: 100, cursor: args.cursor ?? null });
    for (const userId of new Set(page.page.map((pipe) => pipe.userId))) {
      await ctx.scheduler.runAfter(0, internal.pipes.processDueSelfDestructForUser, { userId, now: args.now });
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.pipes.runDueSelfDestructRules, {
      now: args.now, cursor: page.continueCursor,
    });
    return null;
  },
});

export const processDueSelfDestructForUser = internalMutation({
  args: { userId: v.id("users"), now: v.optional(v.number()) },
  returns: v.null(),
  handler: (ctx, args): Promise<null> => {
    const run: RuleRun = args.now === undefined
      ? { kind: "manualCompletion", now: Date.now() }
      : { kind: "scheduled", now: args.now };
    return startNextSelfDestruct(ctx, args.userId, run,
      (ctx, jobId) => schedulePipeDeletion(ctx, jobId, run.now));
  },
});

export const getPipes = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireAuth(ctx);
    const pipes = await ctx.db
      .query("pipes")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();

    return projectPipeCatalog(pipes);
  },
});
