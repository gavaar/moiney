// @vitest-environment edge-runtime
import { register } from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

afterEach(() => vi.useRealTimers());

const repair = internal.migrations.m20261230_120000_clearParentCapacity;

it("removes stale signed parent capacities across batches without changing leaf limits or moving money", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 30, 12));
  const t = convexTest(schema, modules);
  register(t);
  const { userId, root, parent } = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, spent: 0 };
    const root = await ctx.db.insert("pipes", {
      ...base, name: "Savings", sourceType: "boiler", contributedFed: 700, capacity: 300, fed: 40,
    });
    await ctx.db.insert("pipes", { ...base, name: "Separate", capacity: 60, fed: 10 });
    const parent = await ctx.db.insert("pipes", {
      ...base,
      parentId: root,
      name: "Travel",
      capacity: -100,
      fed: -20,
      spent: 30,
      pendingFedAdjustment: -5,
      rule: "cron",
      cronInterval: { interval: 1, unit: "months" },
      cronNextDate: Date.UTC(2026, 11, 1, 5),
    });
    await ctx.db.insert("pipes", { ...base, parentId: parent, name: "Trip", capacity: 500, fed: 250, spent: -10 });
    await ctx.db.insert("pipes", {
      ...base, parentId: parent, name: "Loan", capacity: -150, fed: -50, fundingMode: "manual",
    });
    return { userId, root, parent };
  });
  const read = () => t.run(ctx => ctx.db.query("pipes").collect());
  const auth = t.withIdentity({ subject: userId });
  const before = await read();
  await t.mutation(repair, { dryRun: true });
  expect(await read()).toEqual(before);

  await t.mutation(repair, { dryRun: false, batchSize: 2 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const catalog = await auth.query(api.pipes.getPipes, {});
  expect(catalog.find(pipe => pipe._id === root)).toMatchObject({
    capacity: 350, fed: 220, spent: 20, pendingFedAdjustment: -5,
  });
  expect(catalog.find(pipe => pipe._id === parent)).toMatchObject({ capacity: 350, fed: 180, spent: 20 });
  const after = await read();
  expect(after).toEqual(before.map(pipe => pipe._id === root || pipe._id === parent
    ? { ...pipe, capacity: 0 }
    : pipe));

  await t.mutation(repair, { dryRun: false, reset: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await read()).toEqual(after);
  expect(await t.run(ctx => ctx.db.query("events").first())).toBeNull();
});

it("rolls back the batch if a parent needing repair is frozen for deletion", async () => {
  const t = convexTest(schema, modules);
  register(t);
  await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, capacity: 100, fed: 0, spent: 0 };
    const root = await ctx.db.insert("pipes", { ...base, name: "Root" });
    const parent = await ctx.db.insert("pipes", { ...base, name: "Parent", parentId: root });
    const leaf = await ctx.db.insert("pipes", { ...base, name: "Leaf", parentId: parent });
    const deletionJobId = await ctx.db.insert("pipeDeletionJobs", {
      userId,
      parentPipeId: root,
      deleteTransactions: false,
      memberPipeIds: [parent, leaf],
      initialBalance: 0,
      historySource: "events",
      phase: "readyToFinalize",
      memberIndex: 2,
    });
    await ctx.db.patch("pipes", parent, { deletionJobId });
    await ctx.db.patch("pipes", leaf, { deletionJobId });
  });
  const read = () => t.run(ctx => ctx.db.query("pipes").collect());
  const before = await read();
  await expect(t.mutation(repair, { oneBatchOnly: true, cursor: null, dryRun: false }))
    .rejects.toThrow("Finish pipe deletion");
  expect(await read()).toEqual(before);
});
