// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { register } from "@convex-dev/migrations/test";
import { afterEach, expect, it, vi } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";
import { internal } from "../_generated/api";

afterEach(() => vi.useRealTimers());

it("normalizes root rules without settlement, money changes, or changes to inner rules", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  register(t);
  const ids = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "owner", email: "owner@example.com", password: "hash" });
    const values = {
      userId,
      icon: "pipe",
      priority: 0,
      capacity: 500,
      fed: 400,
      spent: 300,
      pendingFedAdjustment: 100,
      rule: "cron" as const,
      capUpdateValue: 100,
      cronNextDate: 1000,
      cronInterval: { interval: 1, unit: "days" as const },
    };
    const feed = await ctx.db.insert("pipes", { ...values, name: "Feed" });
    const boiler = await ctx.db.insert("pipes", { ...values, name: "Boiler", sourceType: "boiler", contributedFed: 700 });
    const parent = await ctx.db.insert("pipes", { ...values, name: "Parent" });
    const child = await ctx.db.insert("pipes", { ...values, name: "Child", parentId: parent });
    return { feed, boiler, parent, child };
  });
  const before = await t.run(ctx => ctx.db.query("pipes").collect());
  await t.mutation(internal.migrations.m20261025NormalizeRootRules, { dryRun: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const after = await t.run(ctx => ctx.db.query("pipes").collect());
  for (const pipe of after) {
    const old = before.find(item => item._id === pipe._id)!;
    expect(pipe).toMatchObject({ capacity: old.capacity, fed: old.fed, spent: old.spent, pendingFedAdjustment: old.pendingFedAdjustment });
    if (pipe._id === ids.child) expect(pipe).toEqual(old);
    else {
      expect(pipe.rule).toBe(pipe._id === ids.parent ? undefined : "instant_settlement");
      expect(pipe.capUpdateValue).toBeUndefined();
      expect(pipe.cronNextDate).toBeUndefined();
      expect(pipe.cronInterval).toBeUndefined();
    }
  }
  expect(after.find(pipe => pipe._id === ids.boiler)?.contributedFed).toBe(700);
  expect(await t.run(ctx => ctx.db.query("events").collect())).toEqual([]);
  await t.mutation(internal.migrations.m20261025NormalizeRootRules, { dryRun: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run(ctx => ctx.db.query("pipes").collect())).toEqual(after);
});

it("schedules legacy parents without resetting balances, overdue schedules or manual leaves", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 19, 12));
  const t = convexTest(schema, modules);
  register(t);
  const { root, parent } = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "owner", email: "owner@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, capacity: 0, fed: -100, spent: 30, pendingFedAdjustment: 5 };
    const root = await ctx.db.insert("pipes", { ...base, name: "Root", sourceType: "boiler", contributedFed: 700 });
    const parent = await ctx.db.insert("pipes", { ...base, name: "Parent", parentId: root });
    const overdue = await ctx.db.insert("pipes", {
      ...base, name: "Scheduled", parentId: parent,
      rule: "cron", cronInterval: { interval: 1, unit: "months" }, cronNextDate: Date.UTC(2026, 11, 1, 5),
    });
    await ctx.db.insert("pipes", { ...base, name: "Manual", parentId: overdue });
    return { root, parent };
  });
  const read = () => t.run(ctx => ctx.db.query("pipes").collect());
  const before = await read();
  await t.mutation(internal.migrations.m20261219_170000_scheduleParentRules, { dryRun: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await read()).toEqual(before.map(pipe => pipe._id === root || pipe._id === parent ? {
    ...pipe, rule: "cron", cronInterval: { interval: 1, unit: "months" }, cronNextDate: Date.UTC(2027, 0, 1, 5),
  } : pipe));
  expect(await t.run(ctx => ctx.db.query("events").collect())).toEqual([]);
});

const normalize = internal.migrations.m20261222_120000_normalizePipeSchedules;

it("repairs schedules across batches without settling balances or restarting valid deadlines", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 22, 12));
  const t = convexTest(schema, modules);
  register(t);
  const monthly = { interval: 1, unit: "months" } as const;
  const { root, parent, lone } = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "owner", email: "owner@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, capacity: 0, fed: -100, spent: 30 };
    const root = await ctx.db.insert("pipes", {
      ...base, name: "Root", sourceType: "boiler", contributedFed: 700, rule: "instant_settlement",
    });
    const parent = await ctx.db.insert("pipes", {
      ...base, name: "Parent", parentId: root, rule: "self_destruct", cronNextDate: 1000, pendingFedAdjustment: -5,
    });
    const overdue = await ctx.db.insert("pipes", {
      ...base, name: "Overdue", parentId: parent, rule: "cron", cronInterval: monthly, cronNextDate: Date.UTC(2026, 11, 1, 5),
    });
    await ctx.db.insert("pipes", { ...base, name: "Manual", parentId: overdue });
    await ctx.db.insert("pipes", {
      ...base, name: "Trip", parentId: overdue, capacity: 200, rule: "self_destruct", cronNextDate: Date.UTC(2027, 0, 5, 5),
    });
    const lone = await ctx.db.insert("pipes", { ...base, name: "Lone", capUpdateValue: 25, contingencyPipeId: root });
    return { root, parent, lone };
  });
  const read = () => t.run(ctx => ctx.db.query("pipes").collect());
  const before = await read();
  await t.mutation(normalize, { dryRun: true });
  expect(await read()).toEqual(before);

  await t.mutation(normalize, { dryRun: false, batchSize: 2 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const after = await read();
  expect(after).toEqual(before.map(pipe => {
    if (pipe._id === root || pipe._id === parent) {
      return { ...pipe, rule: "cron", cronInterval: monthly, cronNextDate: Date.UTC(2027, 0, 1, 5) };
    }
    if (pipe._id === lone) {
      return { ...pipe, rule: "instant_settlement", capUpdateValue: undefined, contingencyPipeId: undefined };
    }
    return pipe;
  }));

  vi.setSystemTime(Date.UTC(2027, 1, 22, 12));
  await t.mutation(normalize, { dryRun: false, reset: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await read()).toEqual(after);
  expect(await t.run(ctx => ctx.db.query("events").collect())).toEqual([]);
});

it("refuses to normalize a pipe frozen for deletion", async () => {
  const t = convexTest(schema, modules);
  register(t);
  const id = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "owner", email: "owner@example.com", password: "hash" });
    const id = await ctx.db.insert("pipes", { userId, name: "Root", icon: "pipe", priority: 0, capacity: 0, fed: 0, spent: 0 });
    const deletionJobId = await ctx.db.insert("pipeDeletionJobs", {
      userId, deleteTransactions: false, memberPipeIds: [id], initialBalance: 0, phase: "readyToFinalize", memberIndex: 1,
    });
    await ctx.db.patch("pipes", id, { deletionJobId });
    return id;
  });
  await expect(t.mutation(normalize, { oneBatchOnly: true, cursor: null, dryRun: false }))
    .rejects.toThrow("Finish pipe deletion");
  expect((await t.run(ctx => ctx.db.get("pipes", id)))?.rule).toBeUndefined();
});
