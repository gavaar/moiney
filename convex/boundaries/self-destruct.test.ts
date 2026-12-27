// @vitest-environment edge-runtime
import { readOperations } from "./financialFixtures.helpers";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";
import { api, internal } from "../_generated/api";

const now = Date.UTC(2026, 8, 20, 17);
const deadline = Date.UTC(2026, 8, 21, 5);
async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const t = convexTest(schema, modules);
  const userId = await t.run((ctx) => ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" }));
  const client = t.withIdentity({ subject: userId });
  const parentId = await client.mutation(api.pipes.addFeed, { name: "Travel", icon: "wallet", initialFed: 10000 });
  return { t, client, userId, parentId };
}
afterEach(() => vi.useRealTimers());

describe("creation-time rules", () => {
  it("creates the pipe, rule, and history event together and replaces the parent's deletion deadline with monthly settlement", async () => {
    const { t, client, userId, parentId } = await setup();
    const child = await client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Madrid",
      icon: "airplane",
      priority: 0,
      fundingMode: "automatic",
      capacity: 10000,
      ruleConfig: { rule: "self_destruct", starting: deadline },
    });
    const created = await t.run((ctx) => ctx.db.get("pipes", child));
    expect(created).toMatchObject({
      rule: "self_destruct", cronNextDate: deadline,
      cronInterval: { interval: (deadline - created!._creationTime) / 86400000, unit: "days" }, fed: 10000,
    });
    expect(await t.run((ctx) => ctx.db.query("events").withIndex("by_userId_pipeId_type", (q) =>
      q.eq("userId", userId).eq("pipeId", child).eq("type", "pipe_creation")).unique())).not.toBeNull();
    await client.mutation(api.pipes.addPipe, { parentId: child, name: "Meals", icon: "food", priority: 0, capacity: 1000 });
    const formerLeaf = await t.run((ctx) => ctx.db.get("pipes", child));
    expect(formerLeaf).toMatchObject({
      rule: "cron", cronNextDate: Date.UTC(2026, 9, 1, 5), cronInterval: { interval: 1, unit: "months" },
    });
  });

  it("rolls back creation and owner changes when the deadline is not in the future", async () => {
    const { t, client, parentId } = await setup();
    await expect(client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Madrid",
      icon: "airplane",
      priority: 0,
      capacity: 10000,
      ruleConfig: { rule: "self_destruct", starting: now },
    })).rejects.toThrow("INVALID_SELF_DESTRUCT_DATE");
    expect(await t.run((ctx) => ctx.db.query("pipes").collect())).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.query("events").collect())).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.get("pipes", parentId))).toMatchObject({ fed: 10000, rule: "instant_settlement" });
  });

  it("applies existing settlement and cron configurations at creation", async () => {
    const { t, client, parentId } = await setup();
    const child = await client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Budget",
      icon: "wallet",
      priority: 0,
      capacity: 1000,
      ruleConfig: { rule: "cron", starting: deadline, interval: 1, unit: "months", capUpdateValue: 500 },
    });
    expect(await t.run((ctx) => ctx.db.get("pipes", child))).toMatchObject({
      rule: "cron", capUpdateValue: 500, capacity: 1000, cronInterval: { interval: 1, unit: "months" },
    });
    await expect(client.mutation(api.pipes.updatePipeRule, { pipeId: parentId, rule: "self_destruct", starting: deadline }))
      .rejects.toThrow("SELF_DESTRUCT_REQUIRES_CHILD_LEAF");
    await client.mutation(api.pipes.updatePipeRule, { pipeId: child, rule: "self_destruct", starting: deadline });
    await expect(client.mutation(api.pipes.executePipeRuleNow, { pipeId: child })).rejects.toThrow("SELF_DESTRUCT_CANNOT_RUN_MANUALLY");
  });
});

describe("scheduled self-destruct", () => {
  it.each([
    { capacity: 100, fed: 200, spent: 400, available: 100, covered: 100 },
    { capacity: 100, fed: 200, spent: 400, available: 0, covered: 0 },
    { capacity: -100, fed: 200, spent: 0, available: 100, covered: 0 },
    { capacity: -100, fed: -75, spent: 0, available: 100, covered: 75 },
    { capacity: 500, fed: 200, spent: 250, available: 100, covered: 50 },
  ])("freezes the separate amounts after coverage without settling: %j", async ({ capacity, fed, spent, available, covered }) => {
    const { t, client, userId, parentId } = await setup();
    const donor = await client.mutation(api.pipes.addPipe, {
      parentId, name: "Reserve", icon: "pipe", priority: 1, capacity: 5000,
    });
    const source = await client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Trip",
      icon: "pipe",
      priority: 0,
      capacity,
      ruleConfig: { rule: "self_destruct", starting: deadline },
      contingencyPipeId: donor,
    });
    await t.run(async ctx => {
      await ctx.db.patch("pipes", parentId, { fed: 0 });
      await ctx.db.patch("pipes", source, { fed, spent });
      await ctx.db.patch("pipes", donor, { fed: available + 50, spent: 50 });
    });
    vi.setSystemTime(deadline);
    await t.mutation(internal.pipes.processDueSelfDestructForUser, { userId, now: deadline });
    const planned = await t.run(ctx => ctx.db.get("pipes", source));
    expect(planned).toMatchObject({ spent: spent - covered, fed });
    const job = await t.run(ctx => ctx.db.get("pipeDeletionJobs", planned!.deletionJobId!));
    expect(job?.initialBalance).toEqual({ fed, spent: spent - covered, pendingFedAdjustment: 0 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(ctx => ctx.db.get("pipes", source))).toBeNull();
    const remaining = await t.run(ctx => ctx.db.query("pipes").collect());
    expect(remaining.reduce((sum, pipe) => sum + pipe.fed - pipe.spent, 0)).toBe(fed - spent + available);
    const settlements = await t.run(ctx => ctx.db.query("events").collect());
    const settlement = settlements.find(event => event.type === "settlement");
    expect(remaining.find(pipe => pipe._id === parentId)?.spent).toBe(spent - covered);
    expect(remaining.find(pipe => pipe._id === donor)?.spent).toBe(50 + covered);
    if (covered) {
      expect(settlement).toMatchObject({
        cause: "self_destruct", before: { spent }, after: { spent: spent - covered, fed },
        coverage: { amountCents: covered, pipeId: donor },
      });
    } else {
      expect(settlement).toBeUndefined();
    }
    await t.mutation(internal.pipes.processDueSelfDestructForUser, { userId, now: deadline });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(ctx => ctx.db.query("events").collect())).toEqual(settlements);
  });

  it("continues to due self-destruct rules when a legacy cron schedule is invalid", async () => {
    const { t, client, parentId } = await setup();
    const child = await client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Madrid",
      icon: "airplane",
      priority: 0,
      capacity: 10000,
      ruleConfig: { rule: "self_destruct", starting: deadline },
    });
    const legacyCron = await client.mutation(api.pipes.addFeed, {
      name: "Legacy cron",
      icon: "clock",
    });
    await t.run((ctx) => ctx.db.patch("pipes", legacyCron, {
      rule: "cron",
      cronNextDate: deadline - 1000,
      cronInterval: { interval: 0, unit: "days" },
      capUpdateValue: 100,
    }));

    vi.setSystemTime(deadline);
    await t.mutation(internal.pipes.runDueCronRules, { now: deadline });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(await t.run((ctx) => ctx.db.get("pipes", child))).toBeNull();
    expect(await t.run((ctx) => ctx.db.get("pipes", legacyCron))).toMatchObject({
      capacity: 0,
      cronNextDate: deadline - 1000,
    });
  });

  it.each([false, true])("conserves overdrafts and externally paid spending on automatic deletion (external=%s)", async (external) => {
    const { t, client } = await setup();
    const parentId = await client.mutation(api.pipes.addFeed, { name: "Trip owner", icon: "wallet", initialFed: 0 });
    const payer = await client.mutation(api.pipes.addFeed, { name: "Main", icon: "wallet", initialFed: 10000 });
    const child = await client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Madrid",
      icon: "airplane",
      priority: 0,
      capacity: 10000,
      ruleConfig: { rule: "self_destruct", starting: deadline },
    });
    await client.mutation(api.financialOperations.create, {
      from: child, title: "hotel", value: -1000, date: now, ...(external ? { paidFrom: payer } : {}),
    });
    await client.mutation(api.financialOperations.create, {
      from: child, title: "refund", value: 200, date: now, ...(external ? { paidFrom: payer } : {}),
    });
    vi.setSystemTime(deadline);
    await t.mutation(internal.pipes.runDueCronRules, { now: deadline });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.get("pipes", child))).toBeNull();
    expect(await t.run((ctx) => ctx.db.get("pipes", parentId))).toMatchObject({
      fed: external ? 0 : -800, spent: 0, pendingFedAdjustment: 0, rule: "instant_settlement",
    });
    expect(await t.run((ctx) => ctx.db.get("pipes", payer))).toMatchObject({ fed: external ? 9200 : 10000 });
  });
  it("blocks automatic funding and competing deletion across manual branches while a deletion is frozen", async () => {
    const { t, client, parentId } = await setup();
    await client.mutation(api.pipes.addPipe, {
      parentId,
      name: "Madrid",
      icon: "airplane",
      priority: 0,
      capacity: 10000,
      ruleConfig: { rule: "self_destruct", starting: deadline },
    });
    const sibling = await client.mutation(api.pipes.addPipe, { parentId, name: "Paris", icon: "airplane", priority: 0, capacity: 10000 });
    vi.setSystemTime(deadline);
    const parent = await t.run((ctx) => ctx.db.get("pipes", parentId));
    await t.mutation(internal.pipes.processDueSelfDestructForUser, { userId: parent!.userId, now: deadline });
    await expect(client.mutation(api.pipes.updatePipe, { pipeId: sibling, fundingMode: "automatic" }))
      .rejects.toThrow("Pipe is being deleted");
    expect(await t.run(ctx => ctx.db.get("pipes", sibling))).toMatchObject({ fundingMode: "manual", fed: 0 });
    await expect(client.mutation(api.pipes.startPipeDeletion, { pipeId: sibling, deleteTransactions: false }))
      .rejects.toThrow("Pipe is being deleted");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });
  it("waits until the deadline, deletes due siblings sequentially, preserves history and settles the root once", async () => {
    const { t, client, parentId } = await setup();
    const children = [];
    for (const name of ["Madrid", "Paris"]) children.push(await client.mutation(api.pipes.addPipe, {
      parentId,
      name,
      icon: "airplane",
      priority: 0,
      capacity: 10000,
      ruleConfig: { rule: "self_destruct", starting: deadline },
    }));
    await client.mutation(api.financialOperations.create, { from: children[0], title: "hotel", value: -2000, date: now });
    await client.mutation(api.financialOperations.create, { from: children[1], title: "train", value: -1000, date: now });
    await t.mutation(internal.pipes.runDueCronRules, { now: deadline - 1 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("pipes").collect())).toHaveLength(3);
    vi.setSystemTime(deadline);
    await t.mutation(internal.pipes.runDueCronRules, { now: deadline });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("pipes").collect())).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.get("pipes", parentId))).toMatchObject({ fed: 7000, spent: 0 });
    expect(await t.run((ctx) => readOperations(ctx))).toHaveLength(2);
    const unified = await t.run(ctx => ctx.db.query("events").collect());
    expect(unified.filter(event => event.type === "pipe_creation")).toHaveLength(3);
    expect(unified.filter(event => event.type === "pipe_deletion").map(event => event.pipeId).sort()).toEqual([...children].sort());
    expect(unified.filter(event => event.type === "transaction")).toHaveLength(2);
    await t.mutation(internal.pipes.runDueCronRules, { now: deadline });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.get("pipes", parentId))).toMatchObject({ fed: 7000, spent: 0 });
    expect(await t.run(ctx => ctx.db.query("events").collect())).toEqual(unified);
  });
});
