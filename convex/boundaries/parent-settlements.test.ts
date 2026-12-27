// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { startPipeDeletionOperation } from "../lib/pipes/delete/operations";
import schema from "../schema";
import { modules } from "../test.setup";

const due = Date.UTC(2027, 0, 1, 5);
const next = Date.UTC(2027, 1, 1, 5);
const monthly = { interval: 1, unit: "months" } as const;

afterEach(() => vi.useRealTimers());

async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 15, 12));
  const t = convexTest(schema, modules);
  const userId = await t.run(ctx => ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" }));
  const auth = t.withIdentity({ subject: userId });
  const root = await auth.mutation(api.pipes.addFeed, { name: "Main", icon: "wallet", sourceType: "boiler", contributedFed: 500 });
  const parent = await auth.mutation(api.pipes.addPipe, {
    parentId: root, name: "Home", icon: "home", priority: 1, capacity: 100,
    fundingMode: "automatic",
    ruleConfig: { rule: "instant_settlement", capUpdateValue: 25 },
  });
  const leaf = await auth.mutation(api.pipes.addPipe, {
    parentId: parent, name: "Coffee", icon: "cafe", priority: 2, capacity: 100,
    fundingMode: "automatic",
    ruleConfig: { rule: "cron", ...monthly, starting: due },
  });
  return { t, auth, userId, root, parent, leaf };
}

it("schedules roots and intermediate parents on the first of the month without restarting a due schedule for another child", async () => {
  const { t, auth, root, parent, leaf } = await setup();
  expect(await t.run(ctx => ctx.db.get("pipes", leaf))).toMatchObject({ parentId: parent, capacity: 100 });
  const formerLeaf = await t.run(ctx => ctx.db.get("pipes", parent));
  expect(formerLeaf).toMatchObject({ capacity: 0, rule: "cron", cronInterval: monthly, cronNextDate: due });
  expect(formerLeaf?.capUpdateValue).toBeUndefined();

  vi.setSystemTime(due + 1);
  await auth.mutation(api.pipes.addPipe, { parentId: parent, name: "Tea", icon: "cafe", priority: 0, capacity: 50 });
  for (const id of [root, parent]) {
    const pipe = await t.run(ctx => ctx.db.get("pipes", id));
    expect(pipe).toMatchObject({ rule: "cron", cronInterval: monthly, cronNextDate: due });
    expect(pipe?.capUpdateValue).toBeUndefined();
    await expect(auth.mutation(api.pipes.executePipeRuleNow, { pipeId: id })).rejects.toThrow("RULE_REQUIRES_LEAF");
  }
});

it.each([
  { spent: 30, pendingFedAdjustment: 10, transfer: -20 },
  { spent: -30, pendingFedAdjustment: -10, transfer: 20 },
])("redistributes funding when adding a first child but keeps $spent cents on the owner until month start", async ({
  spent, pendingFedAdjustment, transfer,
}) => {
  const { t, auth, parent, leaf } = await setup();
  const sibling = await auth.mutation(api.pipes.addPipe, {
    parentId: parent, name: "Tea", icon: "cafe", priority: 3, capacity: 100,
    fundingMode: "automatic",
  });
  await t.run(ctx => ctx.db.patch("pipes", leaf, { fed: 100, spent, pendingFedAdjustment }));
  const child = await auth.mutation(api.pipes.addPipe, {
    parentId: leaf, name: "Beans", icon: "cafe", priority: 1, capacity: 40,
    fundingMode: "automatic",
  });

  expect(await t.run(ctx => ctx.db.get("pipes", leaf))).toMatchObject({
    capacity: 0, fed: 0, spent, pendingFedAdjustment, cronNextDate: due,
  });
  expect(await t.run(ctx => ctx.db.get("pipes", child))).toMatchObject({ fed: 40, spent: 0 });
  expect(await t.run(ctx => ctx.db.get("pipes", sibling))).toMatchObject({ fed: 60 });
  const catalog = await auth.query(api.pipes.getPipes, {});
  expect(catalog.find(pipe => pipe._id === parent)).toMatchObject({
    capacity: 140, fed: 100, spent, pendingFedAdjustment,
  });

  await t.mutation(internal.pipes.runDailyAccounting, { now: due });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const history = await auth.query(api.events.latest, {});
  expect(history.filter(e => e.type === "settlement" && e.pipeId === leaf)).toMatchObject([{
    occurredAt: due, before: { spent, pendingFedAdjustment },
    parentTransfer: { pipeId: parent, amountCents: transfer },
  }]);
  expect(await t.run(ctx => ctx.db.get("pipes", leaf))).toMatchObject({
    spent: 0, pendingFedAdjustment: 0, cronNextDate: next,
  });
});

it.each([
  { spent: -70, retained: 100, childTransfer: 80, parentTransfer: 40, balance: 30 },
  { spent: 130, retained: 0, childTransfer: -20, parentTransfer: -60, balance: -70 },
])("settles the deepest pipe first and settles a root balance of $balance cents exactly once", async ({
  spent, retained, childTransfer, parentTransfer, balance,
}) => {
  const { t, auth, root, parent, leaf } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", root, { spent: 15, pendingFedAdjustment: 5 });
    await ctx.db.patch("pipes", parent, { spent: 50, pendingFedAdjustment: 10 });
    await ctx.db.patch("pipes", leaf, { fed: 100, spent, pendingFedAdjustment: 10 });
  });
  const run = (now: number) => t.mutation(internal.pipes.runDueCronRules, { now, pendingPipeIds: [root] });
  await run(due - 1);
  expect((await auth.query(api.events.latest, {})).filter(e => e.type === "settlement")).toHaveLength(0);
  await run(due);
  await run(due);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const settlements = (await auth.query(api.events.latest, {})).filter(e => e.type === "settlement");
  expect(settlements).toHaveLength(3);
  expect(settlements.find(e => e.pipeId === leaf)).toMatchObject({
    after: { fed: retained },
    parentTransfer: { pipeId: parent, amountCents: childTransfer },
  });
  expect(settlements.find(e => e.pipeId === parent)).toMatchObject({
    before: { fed: childTransfer, spent: 50, pendingFedAdjustment: 10 },
    parentTransfer: { pipeId: root, amountCents: parentTransfer },
  });
  expect(settlements.find(e => e.pipeId === root)).toMatchObject({
    before: { fed: parentTransfer, spent: 15, pendingFedAdjustment: 5 },
    after: { fed: balance, spent: 0, pendingFedAdjustment: 0 },
  });
  const pipes = await t.run(ctx => ctx.db.query("pipes").collect());
  for (const pipe of pipes) expect(pipe).toMatchObject({ spent: 0, pendingFedAdjustment: 0, cronNextDate: next });
  expect(pipes.reduce((total, pipe) => total + pipe.fed, 0)).toBe(balance + retained);
  expect(pipes.find(pipe => pipe._id === root)?.contributedFed).toBe(500);
});

it("waits for all due self-destructs in a tree, then settles once using the original clock and redistributed balances", async () => {
  const { t, auth, userId, root, parent, leaf } = await setup();
  const { first, second, unrelated } = await t.run(async ctx => {
    await ctx.db.patch("pipes", root, { spent: 5 });
    await ctx.db.patch("pipes", parent, { spent: 5 });
    await ctx.db.patch("pipes", leaf, { spent: 10 });
    const expiring = {
      userId, parentId: parent, icon: "wallet", capacity: 100, spent: 10,
      rule: "self_destruct", cronNextDate: due, cronInterval: { interval: 1, unit: "days" },
    } as const;
    const second = await ctx.db.insert("pipes", { ...expiring, name: "Second", priority: 4, fed: 40 });
    const first = await ctx.db.insert("pipes", { ...expiring, name: "First", priority: 3, fed: 30 });
    const unrelated = await ctx.db.insert("pipes", {
      userId, name: "Other", icon: "wallet", priority: 0, capacity: 0, fed: 10, spent: 5,
      rule: "cron", cronNextDate: due, cronInterval: monthly,
    });
    return { first, second, unrelated };
  });

  // Isolate rule ordering after this account's monthly report has been frozen.
  await t.mutation(internal.monthlySpendingStats.capturePreviousMonth, { now: due });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  // The execution clock and the scheduler's wall clock deliberately differ.
  await t.mutation(internal.pipes.runDueCronRules, { now: due });
  expect(await t.run(ctx => ctx.db.get("pipes", unrelated))).toMatchObject({ fed: 5, spent: 0, cronNextDate: next });
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ spent: 5, cronNextDate: due });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  for (const id of [first, second]) expect(await t.run(ctx => ctx.db.get("pipes", id))).toBeNull();
  const history = await auth.query(api.events.latest, {});
  const settlements = history.filter(e => e.type === "settlement" && e.pipeId !== unrelated).reverse();
  expect(history.filter(e => e.type === "pipe_deletion").reverse().map(e => e.pipeId)).toEqual([first, second]);
  expect(settlements.map(e => e.pipeId)).toEqual([leaf, parent, root]);
  expect(settlements.every(e => e.occurredAt === due)).toBe(true);
  expect(settlements[0]).toMatchObject({ before: { fed: 70, spent: 10 }, after: { fed: 60 } });
  expect(settlements[0]).not.toHaveProperty("parentTransfer");
  expect(settlements[1]).toMatchObject({ before: { fed: 0, spent: 25 }, parentTransfer: { amountCents: -25 } });
  expect(settlements[2]).toMatchObject({ after: { fed: -30 } });
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ fed: -30 });
  expect(await t.run(ctx => ctx.db.get("pipes", leaf))).toMatchObject({ fed: 60, spent: 0, cronNextDate: next });
  await t.mutation(internal.pipes.runDueCronRules, { now: due });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await auth.query(api.events.latest, {})).toEqual(history);
});

it("settles a surviving tree on the original clock while a manual deletion keeps another tree frozen", async () => {
  const { t, auth, userId, parent, leaf } = await setup();
  const expiring = await auth.mutation(api.pipes.addPipe, {
    parentId: parent, name: "Trip", icon: "wallet", priority: 3, capacity: 100,
    ruleConfig: { rule: "self_destruct", starting: due },
  });
  const other = await auth.mutation(api.pipes.addFeed, { name: "Other", icon: "wallet" });
  const manual = await auth.mutation(api.pipes.addPipe, {
    parentId: other, name: "Manual", icon: "wallet", priority: 1, capacity: 100,
  });
  await t.run(ctx => ctx.db.patch("pipes", leaf, { spent: 10 }));
  await t.mutation(internal.monthlySpendingStats.capturePreviousMonth, { now: due });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await t.mutation(internal.pipes.processDueSelfDestructForUser, { userId, now: due });

  // Hold the manual job's first page until the automatic job and its callback finish.
  const { jobId } = await t.run(ctx => startPipeDeletionOperation(ctx, userId, {
    pipeId: manual, deleteTransactions: false,
  }, async () => {}));
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run(ctx => ctx.db.get("pipes", expiring))).toBeNull();
  expect(await t.run(ctx => ctx.db.get("pipes", other))).toMatchObject({ cronNextDate: due });
  expect(await t.run(ctx => ctx.db.get("pipes", leaf))).toMatchObject({ spent: 0, cronNextDate: next });

  await t.mutation(internal.pipes.processPipeDeletion, { jobId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const history = await auth.query(api.events.latest, {});
  expect(history.filter(e => e.type === "settlement" && e.pipeId === leaf)).toMatchObject([
    { occurredAt: due, before: { spent: 10 } },
  ]);
});

it("keeps the due monthly rule and separate amounts when a non-root loses its last child", async () => {
  const { t, auth, parent, leaf } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", parent, { spent: 5, pendingFedAdjustment: 2 });
    await ctx.db.patch("pipes", leaf, { spent: 20, pendingFedAdjustment: 3 });
  });
  vi.setSystemTime(due);
  await auth.mutation(api.pipes.startPipeDeletion, { pipeId: leaf, deleteTransactions: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({
    spent: 25, pendingFedAdjustment: 5, rule: "cron", cronInterval: monthly, cronNextDate: due,
  });
  expect(await t.run(ctx => ctx.db.get("pipes", leaf))).toBeNull();
});
