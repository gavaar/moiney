import { v } from "convex/values";
import type { ObjectType } from "convex/values";
import {
  summarizeRootFeedSnapshot,
  mergeMonthlySpending,
  mergePipeSpending,
  mergeTitleSpending,
  mostRepeatedTransaction,
  rankMonthlyOffenders,
} from "../domain/statistics/monthlySpending";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, query, type MutationCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { requireAuth } from "./lib/auth";
import { monthlyCaptureWindow } from "../domain/scheduling";
import { capturedMonth } from "./lib/monthlyCapture";
import { loadAccountPipes } from "./lib/pipes/snapshot";
import { projectPipeCatalog } from "./lib/pipes";
import { summarizeMonthlyEventSpending } from "../domain/statistics/eventSpending";
import { monthlyFundingEntries } from "../domain/statistics/monthlyFunding";
import { historyEventFromDocument } from "./lib/events/persistence";

const USER_PAGE_SIZE = 50;
const REPORT_PAGE_SIZE = 100;
const MAX_MONTHLY_REPORTS = 24;
const pipeSpendingValidator = v.object({
  pipeId: v.string(),
  netSpendingCents: v.number(),
  externallyPaidCents: v.optional(v.number()),
});
const titleSpendingValidator = v.object({ title: v.string(), count: v.number(), netSpendingCents: v.number() });
const largestSpendingTransactionValidator = v.object({ title: v.string(), amountCents: v.number() });
const offenderValidator = v.object({
  pipeId: v.string(),
  name: v.string(),
  netSpendingCents: v.number(),
  capacityCents: v.number(),
  overageCents: v.number(),
});

const summaryValidator = v.object({
  totalIncomeCents: v.optional(v.number()),
  grossSpendingCents: v.number(),
  refundCents: v.number(),
  spendingTransactionCount: v.number(),
  refundTransactionCount: v.number(),
  largestSpendingTransactionCents: v.number(),
  nextLargestSpendingCents: v.optional(v.array(v.number())),
  largestSpendingTransactions: v.optional(v.array(largestSpendingTransactionValidator)),
});

const monthlySpendingStatValidator = v.object({
  periodStart: v.number(),
  totalIncomeCents: v.optional(v.number()),
  grossSpendingCents: v.number(),
  refundCents: v.number(),
  spendingTransactionCount: v.number(),
  refundTransactionCount: v.number(),
  largestSpendingTransactionCents: v.number(),
  nextLargestSpendingCents: v.optional(v.array(v.number())),
  largestSpendingTransactions: v.optional(v.array(largestSpendingTransactionValidator)),
  mostRepeatedTransaction: v.optional(v.union(v.null(), titleSpendingValidator)),
  volumeCents: v.optional(v.number()),
  producedCents: v.optional(v.number()),
  offenders: v.optional(v.array(offenderValidator)),
});

function toPublicStat(stat: Doc<"monthlySpendingStats">) {
  return {
    periodStart: stat.periodStart,
    ...(stat.totalIncomeCents !== undefined
      ? { totalIncomeCents: stat.totalIncomeCents }
      : {}),
    grossSpendingCents: stat.grossSpendingCents,
    refundCents: stat.refundCents,
    spendingTransactionCount: stat.spendingTransactionCount,
    refundTransactionCount: stat.refundTransactionCount,
    largestSpendingTransactionCents: stat.largestSpendingTransactionCents,
    ...(stat.nextLargestSpendingCents !== undefined ? { nextLargestSpendingCents: stat.nextLargestSpendingCents } : {}),
    ...(stat.largestSpendingTransactions !== undefined ? { largestSpendingTransactions: stat.largestSpendingTransactions } : {}),
    ...(stat.mostRepeatedTransaction !== undefined ? { mostRepeatedTransaction: stat.mostRepeatedTransaction } : {}),
    ...(stat.volumeCents !== undefined ? { volumeCents: stat.volumeCents } : {}),
    ...(stat.producedCents !== undefined
      ? { producedCents: stat.producedCents }
      : {}),
    ...(stat.offenders !== undefined ? { offenders: stat.offenders } : {}),
  };
}

export const listMine = query({
  args: {},
  returns: v.array(monthlySpendingStatValidator),
  handler: async (ctx) => {
    const userId = await requireAuth(ctx);
    const stats = await ctx.db
      .query("monthlySpendingStats")
      .withIndex("by_userId_periodStart", (q) => q.eq("userId", userId))
      .order("desc")
      .take(MAX_MONTHLY_REPORTS);
    return stats.map(toPublicStat);
  },
});

export const eventMonthPage = query({
  args: { periodStart: v.number(), paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(v.object({
      summary: summaryValidator,
      pipeSpending: v.array(pipeSpendingValidator),
      titleSpending: v.array(titleSpendingValidator),
      funding: v.array(v.object({ pipeId: v.string(), targetPipeId: v.optional(v.string()), amountCents: v.number() })),
    })),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    const period = new Date(args.periodStart);
    if (!Number.isSafeInteger(args.periodStart) || period.getTime() !== args.periodStart ||
      period.getUTCDate() !== 1 || period.getUTCHours() !== 0 || period.getUTCMinutes() !== 0 ||
      period.getUTCSeconds() !== 0 || period.getUTCMilliseconds() !== 0) throw new Error("Invalid period start");
    if (!Number.isInteger(args.paginationOpts.numItems) || args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > REPORT_PAGE_SIZE) throw new Error("Invalid page size");
    const end = Date.UTC(period.getUTCFullYear(), period.getUTCMonth() + 1, 1);
    const events = await ctx.db.query("events")
      .withIndex("by_userId_occurredAt", q => q.eq("userId", userId).gte("occurredAt", args.periodStart).lt("occurredAt", end))
      .paginate(args.paginationOpts);
    const entries = events.page.map(historyEventFromDocument);
    return {
      page: [{ ...summarizeMonthlyEventSpending(entries), funding: monthlyFundingEntries(entries) }],
      isDone: events.isDone,
      continueCursor: events.continueCursor,
    };
  },
});

export const getMine = query({
  args: { periodStart: v.number() },
  returns: v.union(v.null(), monthlySpendingStatValidator),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    const period = new Date(args.periodStart);
    if (
      !Number.isSafeInteger(args.periodStart) ||
      period.getTime() !== args.periodStart ||
      period.getUTCDate() !== 1 ||
      period.getUTCHours() !== 0 ||
      period.getUTCMinutes() !== 0 ||
      period.getUTCSeconds() !== 0 ||
      period.getUTCMilliseconds() !== 0
    ) {
      throw new Error("Invalid period start");
    }

    const stat = await capturedMonth(ctx, userId, args.periodStart);
    return stat ? toPublicStat(stat) : null;
  },
});

export const capturePreviousMonth = internalMutation({
  args: {
    now: v.optional(v.number()),
    runRules: v.optional(v.boolean()),
    cursor: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const now = args.now ?? Date.now();
    const { periodStart, periodEnd, cutoff } = monthlyCaptureWindow(now);
    const accounts = ctx.db.query("users");
    const eligible = args.runRules
      ? accounts.withIndex("by_creation_time", q => q.lte("_creationTime", cutoff))
      : accounts;
    const users = await eligible.paginate({
      numItems: USER_PAGE_SIZE,
      cursor: args.cursor ?? null,
    });

    await Promise.all(
      users.page.map((user) =>
        ctx.scheduler.runAfter(0, internal.monthlySpendingStats.captureUserEventMonth,
          { userId: user._id, periodStart, periodEnd, rulesNow: args.runRules ? now : undefined }),
      ),
    );

    if (!users.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internal.monthlySpendingStats.capturePreviousMonth,
        { now, cursor: users.continueCursor, runRules: args.runRules },
      );
    }

    return null;
  },
});

const captureArgs = {
  rulesNow: v.optional(v.number()),
  userId: v.id("users"),
  periodStart: v.number(),
  periodEnd: v.number(),
  cursor: v.optional(v.string()),
  summary: v.optional(summaryValidator),
  pipeSpending: v.optional(v.array(pipeSpendingValidator)),
  titleSpending: v.optional(v.array(titleSpendingValidator)),
};
type CaptureArgs = ObjectType<typeof captureArgs>;

export const captureUserEventMonth = internalMutation({
  args: captureArgs,
  returns: v.null(),
  handler: captureMonth,
});

// Enqueue only after the immutable report exists. Standalone captures never run rules.
async function finishCapture(ctx: MutationCtx, { userId, rulesNow }: CaptureArgs): Promise<null> {
  if (rulesNow !== undefined) {
    await ctx.scheduler.runAfter(0, internal.pipes.runAccountRules, { userId, now: rulesNow });
  }
  return null;
}

async function captureMonth(ctx: MutationCtx, args: CaptureArgs): Promise<null> {
  // A different capture chain can finish while this paginated job is pending.
  const existing = await capturedMonth(ctx, args.userId, args.periodStart);
  if (existing) return finishCapture(ctx, args);

  const page = await ctx.db.query("events")
    .withIndex("by_userId_occurredAt", q => q.eq("userId", args.userId)
      .gte("occurredAt", args.periodStart).lt("occurredAt", args.periodEnd))
    .paginate({ numItems: REPORT_PAGE_SIZE, cursor: args.cursor ?? null });
  const contribution = summarizeMonthlyEventSpending(page.page.map(historyEventFromDocument));
  const previous = args.summary ?? {
    totalIncomeCents: 0,
    grossSpendingCents: 0,
    refundCents: 0,
    spendingTransactionCount: 0,
    refundTransactionCount: 0,
    largestSpendingTransactionCents: 0,
    nextLargestSpendingCents: [],
    largestSpendingTransactions: [],
  };
  const summary = mergeMonthlySpending({ ...previous, totalIncomeCents: previous.totalIncomeCents ?? 0 }, contribution.summary);
  const pipeSpending = mergePipeSpending(args.pipeSpending ?? [], contribution.pipeSpending);
  const titleSpending = mergeTitleSpending(args.titleSpending ?? [], contribution.titleSpending);

  if (!page.isDone) {
    await ctx.scheduler.runAfter(0, internal.monthlySpendingStats.captureUserEventMonth, {
      userId: args.userId,
      periodStart: args.periodStart,
      periodEnd: args.periodEnd,
      cursor: page.continueCursor,
      rulesNow: args.rulesNow,
      summary,
      pipeSpending,
      titleSpending,
    });
    return null;
  }

  const pipes = await loadAccountPipes(ctx, args.userId);
  const feedSnapshot = summarizeRootFeedSnapshot(projectPipeCatalog(pipes));

  await ctx.db.insert("monthlySpendingStats", {
    userId: args.userId,
    periodStart: args.periodStart,
    ...summary,
    mostRepeatedTransaction: mostRepeatedTransaction(titleSpending),
    ...feedSnapshot,
    offenders: rankMonthlyOffenders(pipes.map(pipe => ({
      id: pipe._id, parentId: pipe.parentId, name: pipe.name, capacity: pipe.capacity,
    })), pipeSpending),
  });
  return finishCapture(ctx, args);
}
