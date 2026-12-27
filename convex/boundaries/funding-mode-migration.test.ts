// @vitest-environment edge-runtime
import { register } from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

afterEach(() => vi.useRealTimers());

const migrate = internal.migrations.m20261227_140000_backfillFundingModes;

it("backfills only missing inner modes across batches without moving money or restarting schedules", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  register(t);
  const { parent, leaf } = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "owner", email: "owner@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, capacity: 0, fed: 400, spent: 30, pendingFedAdjustment: -5 };
    const root = await ctx.db.insert("pipes", { ...base, name: "Root", sourceType: "boiler", contributedFed: 700 });
    const parent = await ctx.db.insert("pipes", {
      ...base, name: "Parent", parentId: root, rule: "cron", cronNextDate: 1000, cronInterval: { interval: 1, unit: "months" },
    });
    const leaf = await ctx.db.insert("pipes", { ...base, name: "Loan", parentId: parent, capacity: -500, fed: -20 });
    await ctx.db.insert("pipes", { ...base, name: "Trip", parentId: parent, fundingMode: "manual" });
    await ctx.db.insert("pipes", { ...base, name: "Food", parentId: root, fundingMode: "automatic" });
    return { parent, leaf };
  });
  const read = () => t.run(ctx => ctx.db.query("pipes").collect());
  const before = await read();
  await t.mutation(migrate, { dryRun: true });
  expect(await read()).toEqual(before);

  await t.mutation(migrate, { dryRun: false, batchSize: 2 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const after = await read();
  expect(after).toEqual(before.map(pipe => pipe._id === parent || pipe._id === leaf
    ? { ...pipe, fundingMode: "automatic" }
    : pipe));

  await t.mutation(migrate, { dryRun: false, reset: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await read()).toEqual(after);
  expect(await t.run(ctx => ctx.db.query("events").collect())).toEqual([]);
});

it("refuses to write a missing mode while the pipe is frozen for deletion", async () => {
  const t = convexTest(schema, modules);
  register(t);
  const child = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "owner", email: "owner@example.com", password: "hash" });
    const base = { userId, icon: "pipe", priority: 1, capacity: 0, fed: 0, spent: 0 };
    const parentId = await ctx.db.insert("pipes", { ...base, name: "Root" });
    const id = await ctx.db.insert("pipes", { ...base, name: "Trip", parentId });
    const deletionJobId = await ctx.db.insert("pipeDeletionJobs", {
      userId, parentPipeId: parentId, deleteTransactions: false, memberPipeIds: [id],
      initialBalance: 0, phase: "readyToFinalize", memberIndex: 1,
    });
    await ctx.db.patch("pipes", id, { deletionJobId });
    return id;
  });
  await expect(t.mutation(migrate, { oneBatchOnly: true, cursor: null, dryRun: false }))
    .rejects.toThrow("Finish pipe deletion");
  expect(await t.run(ctx => ctx.db.get("pipes", child))).not.toHaveProperty("fundingMode");
});
