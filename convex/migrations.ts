import { Migrations } from "@convex-dev/migrations";
import { v } from "convex/values";
import { monthlyParentRule, topologyRulePatch } from "../domain/pipes/rules";
import { settlementMonthStart } from "../domain/pipes/selfDestructCorrection";
import { components } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { planSelfDestructCorrection } from "./lib/pipes/selfDestructCorrection";

// One-off data migrations. Keep exported names and paths stable once started.
// Remove a migration and its dedicated test only after it has completed in every
// supported deployment and no running migration references it. Regenerate the
// Convex API types after removal; do not delete the component's migration records.
const migrations = new Migrations<DataModel>(components.migrations);

/**
 * Makes childless roots Instant-only and roots with children ruleless, clearing
 * incompatible rule options and root contingency. Leaves money and inner pipes
 * unchanged. Finish active root deletion jobs before running.
 *
 * Dry run: bunx convex run migrations:m20261025NormalizeRootRules '{"dryRun":true}'
 * Apply:   bunx convex run migrations:m20261025NormalizeRootRules '{"dryRun":false}'
 */
export const m20261025NormalizeRootRules = migrations.define({
  table: "pipes",
  batchSize: 50,
  migrateOne: async (ctx, pipe) => {
    if (pipe.parentId) return;
    if (pipe.deletionJobId) throw new Error("Finish pipe deletion before normalizing root rules");
    const child = await ctx.db.query("pipes").withIndex("by_parentId", q => q.eq("parentId", pipe._id)).first();
    const rule = child ? undefined : "instant_settlement";
    if (pipe.rule === rule && pipe.capUpdateValue === undefined && pipe.cronNextDate === undefined &&
      pipe.cronInterval === undefined && pipe.contingencyPipeId === undefined) return;
    await ctx.db.patch("pipes", pipe._id, {
      rule,
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
      contingencyPipeId: undefined,
    });
  },
});

/**
 * Run after root normalization and active deletions. Never restart a live schedule.
 * Dry run: bunx convex run migrations:m20261219_170000_scheduleParentRules '{"dryRun":true}'
 * Apply:   bunx convex run migrations:m20261219_170000_scheduleParentRules '{"dryRun":false}'
 */
export const m20261219_170000_scheduleParentRules = migrations.define({
  table: "pipes",
  batchSize: 50,
  migrateOne: async (ctx, pipe) => {
    if (pipe.rule !== undefined) return;
    const child = await ctx.db.query("pipes").withIndex("by_parentId", q => q.eq("parentId", pipe._id)).first();
    if (!child) return;
    if (pipe.deletionJobId) throw new Error("Finish pipe deletion before scheduling parent rules");
    await ctx.db.patch("pipes", pipe._id, monthlyParentRule(Date.now()));
  },
});

/**
 * Run directly after active deletions finish. Replaying the original root
 * normalization would erase existing monthly deadlines.
 * Dry run: bunx convex run migrations:m20261222_120000_normalizePipeSchedules '{"dryRun":true}'
 * Apply:   bunx convex run migrations:m20261222_120000_normalizePipeSchedules '{"dryRun":false}'
 */
export const m20261222_120000_normalizePipeSchedules = migrations.define({
  table: "pipes",
  batchSize: 50,
  migrateOne: async (ctx, pipe) => {
    if (pipe.deletionJobId) throw new Error("Finish pipe deletion before normalizing pipe schedules");
    const child = await ctx.db.query("pipes").withIndex("by_parentId", q => q.eq("parentId", pipe._id)).first();
    return topologyRulePatch(pipe, child !== null, Date.now()) ?? undefined;
  },
});

const correction = v.object({
  jobId: v.id("pipeDeletionJobs"),
  parentId: v.id("pipes"),
  delta: v.object({ fed: v.number(), spent: v.number(), pendingFedAdjustment: v.number() }),
});

/**
 * Finish normalizePipeSchedules, backfillFundingModes and clearParentCapacity
 * before previewing. Applying a correction redistributes funding using live
 * capacities and modes. Preview each page until nextCursor is null.
 * Dry run: bunx convex run migrations:m20261222_130000_previewSelfDestructs '{}'
 * Next:    bunx convex run migrations:m20261222_130000_previewSelfDestructs '{"cursor":"<nextCursor>"}'
 * Apply:   bunx convex run migrations:m20261222_130000_correctSelfDestruct '{"jobId":"<reviewed jobId>"}'
 */
export const m20261222_130000_previewSelfDestructs = internalQuery({
  args: { cursor: v.optional(v.string()) },
  returns: v.object({ candidates: v.array(correction), nextCursor: v.union(v.string(), v.null()) }),
  handler: async (ctx, { cursor }) => {
    const now = Date.now();
    const start = settlementMonthStart(now);
    const page = await ctx.db.query("pipeDeletionJobs")
      .withIndex("by_creation_time", q => q.gte("_creationTime", start))
      .paginate({ cursor: cursor ?? null, numItems: 5 });
    const candidates = [];
    for (const job of page.page) {
      const plan = await planSelfDestructCorrection(ctx, job, start, now);
      if (plan) candidates.push(plan.correction);
    }
    return { candidates, nextCursor: page.isDone ? null : page.continueCursor };
  },
});

export const m20261222_130000_correctSelfDestruct = internalMutation({
  args: { jobId: v.id("pipeDeletionJobs") },
  returns: v.union(correction, v.null()),
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get("pipeDeletionJobs", jobId);
    if (!job) return null;
    const now = Date.now();
    const plan = await planSelfDestructCorrection(ctx, job, settlementMonthStart(now), now);
    if (!plan) return null;
    for (const { _id, ...patch } of plan.changes) await ctx.db.patch("pipes", _id, patch);
    await ctx.db.patch("pipeDeletionJobs", jobId, { selfDestructCorrected: true });
    return plan.correction;
  },
});

/**
 * Persist existing funding behavior without reconciling balances.
 * Dry run: bunx convex run migrations:m20261227_140000_backfillFundingModes '{"dryRun":true}'
 * Apply:   bunx convex run migrations:m20261227_140000_backfillFundingModes '{"dryRun":false}'
 */
export const m20261227_140000_backfillFundingModes = migrations.define({
  table: "pipes",
  batchSize: 50,
  migrateOne: (_ctx, pipe) => {
    if (!pipe.parentId || pipe.fundingMode !== undefined) return;
    if (pipe.deletionJobId) throw new Error("Finish pipe deletion before backfilling funding modes");
    return { fundingMode: "automatic" } as const;
  },
});

/**
 * Older edits could leave a capacity on a pipe that already had children.
 * Run after active deletions finish and before previewing self-destruct corrections.
 * Dry run: bunx convex run migrations:m20261230_120000_clearParentCapacity '{"dryRun":true}'
 * Apply:   bunx convex run migrations:m20261230_120000_clearParentCapacity '{"dryRun":false}'
 */
export const m20261230_120000_clearParentCapacity = migrations.define({
  table: "pipes",
  batchSize: 50,
  migrateOne: async (ctx, pipe) => {
    if (pipe.capacity === 0) return;
    const child = await ctx.db.query("pipes").withIndex("by_parentId", q => q.eq("parentId", pipe._id)).first();
    if (!child) return;
    if (pipe.deletionJobId) throw new Error("Finish pipe deletion before clearing parent capacity");
    return { capacity: 0 };
  },
});
