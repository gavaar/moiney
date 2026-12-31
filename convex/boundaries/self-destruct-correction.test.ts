// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { register } from "@convex-dev/migrations/test";
import { afterEach, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { insertHistoryOperation, replaceHistoryOperation } from "../lib/events/persistence";
import schema from "../schema";
import { modules } from "../test.setup";

const preview = internal.migrations.m20261222_130000_previewSelfDestructs;
const apply = internal.migrations.m20261222_130000_correctSelfDestruct;
const now = Date.UTC(2026, 11, 22, 12);
const due = Date.UTC(2027, 0, 1, 5);
const cutoff = Date.UTC(2026, 11, 1, 5);
afterEach(() => vi.useRealTimers());

async function setup({ duplicate = false, precedingJobs = 0, nested = false } = {}) {
  const occurredAt = cutoff;
  vi.useFakeTimers();
  vi.setSystemTime(occurredAt - 1000);
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, capacity: 0, fed: 0, spent: 0 };
    const root = nested ? await ctx.db.insert("pipes", { ...base, name: "Root" }) : undefined;
    const parentId = await ctx.db.insert("pipes", {
      ...base, name: "Home", rule: "cron", cronInterval: { interval: 1, unit: "months" }, cronNextDate: due,
      ...(root ? { parentId: root } : { sourceType: "boiler" as const, contributedFed: 500 }),
      spent: 30, pendingFedAdjustment: 5,
    });
    const sibling = await ctx.db.insert("pipes", { ...base, parentId, name: "Budget", capacity: 200, fed: 150 });
    const pipeId = await ctx.db.insert("pipes", { ...base, parentId, name: "Trip" });
    return { userId, parentId, sibling, pipeId, root };
  });
  const { userId, parentId, pipeId } = ids;
  vi.setSystemTime(occurredAt + 100);
  const { jobId, settlement } = await t.run(async ctx => {
    for (let i = 0; i < precedingJobs; i++) {
      await ctx.db.insert("pipeDeletionJobs", {
        userId, deleteTransactions: true, memberPipeIds: [], initialBalance: 0, phase: "complete", memberIndex: 0,
      });
    }
    const operation = await insertHistoryOperation(ctx, { canonicalEvent: {
      userId, pipeId, occurredAt, type: "settlement", cause: "self_destruct", name: "Trip", icon: "pipe",
      before: { capacity: 80, fed: 80, spent: 100, pendingFedAdjustment: 0 },
      after: { capacity: 80, fed: -20, spent: 0, pendingFedAdjustment: 0 },
    } });
    const job = {
      userId, parentPipeId: parentId, deleteTransactions: false, memberPipeIds: [pipeId], initialBalance: -20,
      phase: "complete" as const, historySource: "events" as const, memberIndex: 0,
    };
    const jobId = await ctx.db.insert("pipeDeletionJobs", job);
    if (duplicate) await ctx.db.insert("pipeDeletionJobs", job);
    return { jobId, settlement: operation.canonicalEvent.id };
  });
  vi.setSystemTime(occurredAt + 200);
  const deletion = await t.run(async ctx => {
    await ctx.db.delete("pipes", pipeId);
    const operation = await insertHistoryOperation(ctx, { canonicalEvent: {
      type: "pipe_deletion", pipeId, userId, ancestorIds: ids.root ? [ids.root, parentId] : [parentId],
      pipeType: "pipe", occurredAt: Date.now(),
      name: "Trip", icon: "pipe",
    } });
    return operation.canonicalEvent.id;
  });
  vi.setSystemTime(now);
  const snapshot = () => t.run(async ctx => ({
    pipes: await ctx.db.query("pipes").collect(),
    jobs: await ctx.db.query("pipeDeletionJobs").collect(),
    events: await ctx.db.query("events").collect(),
  }));
  return { ...ids, t, jobId, settlement, deletion, snapshot };
}

it("restores a legacy deletion once after repairing the live tree, without restating a captured month", async () => {
  const { t, userId, parentId, root, sibling, jobId, snapshot } = await setup({ nested: true });
  register(t);
  const reportId = await t.run(async ctx => {
    await ctx.db.patch("pipes", parentId, {
      capacity: -100, rule: undefined, cronInterval: undefined, cronNextDate: undefined,
    });
    return ctx.db.insert("monthlySpendingStats", {
      userId,
      periodStart: Date.UTC(2026, 10, 1),
      grossSpendingCents: 500,
      refundCents: 0,
      spendingTransactionCount: 1,
      refundTransactionCount: 0,
      largestSpendingTransactionCents: 500,
      volumeCents: 300,
    });
  });
  const report = () => t.run(ctx => ctx.db.get("monthlySpendingStats", reportId));
  const frozen = await report();
  const before = await snapshot();
  expect((await t.query(preview, {})).candidates).toEqual([]);

  const repairs = [
    internal.migrations.m20261222_120000_normalizePipeSchedules,
    internal.migrations.m20261227_140000_backfillFundingModes,
    internal.migrations.m20261230_120000_clearParentCapacity,
  ];
  for (const migration of repairs) {
    await t.mutation(migration, { dryRun: false, batchSize: 1 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  }
  const repaired = await snapshot();
  expect(repaired.pipes).toEqual(before.pipes.map(pipe => ({
    ...pipe,
    ...(pipe._id === root ? {} : { fundingMode: "automatic" }),
    ...(pipe._id === sibling ? {} : {
      capacity: 0, rule: "cron", cronInterval: { interval: 1, unit: "months" }, cronNextDate: due,
    }),
  })));
  expect(repaired.jobs).toEqual(before.jobs);
  const correction = { jobId, parentId, delta: { fed: 100, spent: 100, pendingFedAdjustment: 0 } };
  expect((await t.query(preview, {})).candidates).toEqual([correction]);
  expect(await t.mutation(apply, { jobId })).toEqual(correction);
  const after = await snapshot();
  expect(after.pipes.find(pipe => pipe._id === parentId)).toMatchObject({ fed: 0, spent: 130, pendingFedAdjustment: 5 });
  expect(after.pipes.find(pipe => pipe._id === sibling)?.fed).toBe(200);
  expect(after.pipes.find(pipe => pipe._id === root)?.fed).toBe(50);
  expect(after.events).toEqual(before.events);

  for (const migration of repairs) {
    await t.mutation(migration, { dryRun: false, reset: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  }
  expect(await t.mutation(apply, { jobId })).toBeNull();
  expect(await snapshot()).toEqual(after);
  expect(await report()).toEqual(frozen);
});

it("previews without writes, restores the missing split and redistributes once", async () => {
  const { t, parentId, sibling, jobId, snapshot } = await setup();
  const before = await snapshot();
  const correction = { jobId, parentId, delta: { fed: 100, spent: 100, pendingFedAdjustment: 0 } };
  expect(await t.query(preview, {})).toEqual({ candidates: [correction], nextCursor: null });
  expect(await snapshot()).toEqual(before);

  expect(await t.mutation(apply, { jobId })).toEqual(correction);
  const after = await snapshot();
  expect(after.events).toEqual(before.events);
  expect(after.pipes).toEqual(before.pipes.map(pipe => pipe._id === parentId
    ? { ...pipe, fed: 50, spent: 130 }
    : { ...pipe, fed: 200 }));
  expect(after.pipes.find(pipe => pipe._id === sibling)?.spent).toBe(0);
  const balance = (pipes: typeof before.pipes) => pipes.reduce((sum, pipe) =>
    sum + pipe.fed + (pipe.pendingFedAdjustment ?? 0) - pipe.spent, 0);
  expect(balance(after.pipes)).toBe(balance(before.pipes));
  expect(await t.mutation(apply, { jobId })).toBeNull();
  expect((await t.query(preview, {})).candidates).toEqual([]);
  expect(await snapshot()).toEqual(after);
});

it("restores pending adjustments and uncovered spending to a nested parent without charging the donor again", async () => {
  const { t, userId, pipeId, parentId, sibling, jobId, settlement, root, snapshot } = await setup({ nested: true });
  const donorId = await t.run(async ctx => {
    const donorId = await ctx.db.insert("pipes", {
      userId, name: "Reserve", icon: "pipe", priority: 1, capacity: 20, fed: 20, spent: 20,
    });
    const before = { capacity: 20, fed: 20, spent: 0, pendingFedAdjustment: 0 };
    const donor = { pipeId: donorId, name: "Reserve", icon: "pipe", before, after: { ...before, spent: 20 } };
    const source = {
      pipeId, name: "Trip", icon: "pipe",
      before: { capacity: 80, fed: 80, spent: 100, pendingFedAdjustment: 10 },
      after: { capacity: 80, fed: 10, spent: 0, pendingFedAdjustment: 0 },
    };
    const shared = { userId, occurredAt: cutoff, cause: "self_destruct" as const };
    await replaceHistoryOperation(ctx, userId, settlement, {
      canonicalEvent: { ...shared, ...source, type: "settlement", coverage: { ...donor, amountCents: 20 } },
      counterpart: { ...shared, ...donor, type: "settlement_coverage", coverage: { ...source, amountCents: 20 } },
    });
    await ctx.db.patch("pipeDeletionJobs", jobId, { initialBalance: 10 });
    return donorId;
  });
  const before = await snapshot();
  expect(await t.mutation(apply, { jobId })).toEqual({
    jobId, parentId, delta: { fed: 70, spent: 80, pendingFedAdjustment: 10 },
  });
  const after = await snapshot();
  expect(after.events).toEqual(before.events);
  expect(after.pipes.find(pipe => pipe._id === donorId)).toEqual(before.pipes.find(pipe => pipe._id === donorId));
  expect(after.pipes.find(pipe => pipe._id === parentId)).toMatchObject({ fed: 0, spent: 110, pendingFedAdjustment: 15 });
  expect(after.pipes.find(pipe => pipe._id === sibling)).toMatchObject({ fed: 200 });
  expect(after.pipes.find(pipe => pipe._id === root)).toMatchObject({ fed: 20 });
});

it("revalidates the open settlement month at the 05:00 UTC cutoff", async () => {
  const { t, jobId, snapshot } = await setup();
  vi.setSystemTime(due - 1);
  expect((await t.query(preview, {})).candidates).toHaveLength(1);
  vi.setSystemTime(due);
  const before = await snapshot();
  expect(await t.mutation(apply, { jobId })).toBeNull();
  expect((await t.query(preview, {})).candidates).toEqual([]);
  expect(await snapshot()).toEqual(before);
});

it("rejects two jobs between the same settlement and deletion archive", async () => {
  const { t, jobId, snapshot } = await setup({ duplicate: true });
  const before = await snapshot();
  expect((await t.query(preview, {})).candidates).toEqual([]);
  expect(await t.mutation(apply, { jobId })).toBeNull();
  expect(await snapshot()).toEqual(before);
});

it("continues the dry run past pages with no eligible jobs", async () => {
  const { t, jobId } = await setup({ precedingJobs: 5 });
  const first = await t.query(preview, {});
  expect(first).toEqual({ candidates: [], nextCursor: expect.any(String) });
  const last = await t.query(preview, { cursor: first.nextCursor! });
  expect(last.nextCursor).toBeNull();
  expect(last.candidates.map(item => item.jobId)).toEqual([jobId]);
});

it.each([
  "settlement missing", "manual settlement", "closed occurrence", "unpaired coverage", "missing deletion",
  "wrong ancestry", "invalid settlement date", "invalid deletion date", "invalid ancestor path",
  "net mismatch", "new job", "incomplete job", "deleted parent",
  "foreign parent", "frozen sibling", "last child", "changed schedule", "later settlement", "unsafe sum",
  "unsafe aggregate",
])("skips a previously previewed correction with %s", async reason => {
  const { t, parentId, sibling, jobId, settlement, deletion, userId, snapshot } = await setup();
  expect((await t.query(preview, {})).candidates).toHaveLength(1);
  await t.run(async ctx => {
    switch (reason) {
      case "settlement missing": return ctx.db.delete("events", settlement);
      case "manual settlement": return ctx.db.patch("events", settlement, { cause: "manual" });
      case "closed occurrence": return ctx.db.patch("events", settlement, { occurredAt: cutoff - 1 });
      case "unpaired coverage": {
        const before = { capacity: 20, fed: 20, spent: 0, pendingFedAdjustment: 0 };
        await ctx.db.patch("events", settlement, {
          coverage: { amountCents: 20, pipeId: sibling, name: "Budget", icon: "pipe", before, after: { ...before, spent: 20 } },
          after: { ...before, capacity: 80, fed: 0 },
        });
        return ctx.db.patch("pipeDeletionJobs", jobId, { initialBalance: 0 });
      }
      case "missing deletion": return ctx.db.delete("events", deletion);
      case "invalid settlement date": return ctx.db.patch("events", settlement, { occurredAt: NaN });
      case "invalid deletion date": return ctx.db.patch("events", deletion, { occurredAt: NaN });
      case "invalid ancestor path": return ctx.db.patch("events", deletion, { ancestorIds: [sibling, parentId] });
      case "wrong ancestry": return ctx.db.patch("events", deletion, { ancestorIds: [sibling] });
      case "net mismatch": return ctx.db.patch("pipeDeletionJobs", jobId, { initialBalance: -21 });
      case "new job": return ctx.db.patch("pipeDeletionJobs", jobId, {
        initialBalance: { fed: 80, spent: 100, pendingFedAdjustment: 0 },
      });
      case "incomplete job": return ctx.db.patch("pipeDeletionJobs", jobId, { phase: "readyToFinalize" });
      case "deleted parent": return ctx.db.delete("pipes", parentId);
      case "foreign parent": {
        const other = await ctx.db.insert("users", { username: "other", email: "other@example.com", password: "hash" });
        return ctx.db.patch("pipes", parentId, { userId: other });
      }
      case "frozen sibling": return ctx.db.patch("pipes", sibling, { deletionJobId: jobId });
      case "last child": return ctx.db.delete("pipes", sibling);
      case "changed schedule": return ctx.db.patch("pipes", parentId, { rule: "instant_settlement" });
      case "later settlement": {
        const before = { capacity: 0, fed: 0, spent: 0, pendingFedAdjustment: 0 };
        await insertHistoryOperation(ctx, { canonicalEvent: {
          type: "settlement", cause: "manual", pipeId: parentId, userId, occurredAt: now,
          name: "Home", icon: "pipe", before, after: before,
        } });
        return;
      }
      case "unsafe aggregate": return ctx.db.patch("pipes", sibling, { spent: Number.MAX_SAFE_INTEGER - 30 });
      case "unsafe sum": return ctx.db.patch("pipes", parentId, { spent: Number.MAX_SAFE_INTEGER });
    }
  });
  const before = await snapshot();
  expect(await t.mutation(apply, { jobId })).toBeNull();
  expect((await t.query(preview, {})).candidates).toEqual([]);
  expect(await snapshot()).toEqual(before);
});
