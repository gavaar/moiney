// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import { recascadeTree } from "../lib/pipes/pipes";

afterEach(() => vi.useRealTimers());
const now = Date.UTC(2030, 5, 15, 12);

async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const t = convexTest(schema, modules);
  const userId = await t.run(ctx => ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" }));
  const auth = t.withIdentity({ subject: userId });
  const root = await auth.mutation(api.pipes.addFeed, { name: "Main", icon: "wallet", sourceType: "boiler" });
  const child = (parentId: Id<"pipes">, name: string) => auth.mutation(api.pipes.addPipe, {
    parentId, name, icon: "pipe", priority: 1, capacity: 100, fundingMode: "automatic",
  });
  const parent = await child(root, "Travel");
  const leaf = await child(parent, "Flights");
  const automatic = async (pipeId?: Id<"pipes">) =>
    (await auth.query(api.events.latest, { pipeId })).filter(entry => entry.type === "automatic_allocation");
  const feed = (value: number) => auth.mutation(api.financialOperations.create, { to: root, value, title: "Income", date: 1 });
  return { t, auth, userId, root, parent, leaf, automatic, feed, child };
}

it("groups actual movements per run, keeps both perspectives and uses execution time for backdated feeds", async () => {
  const { auth, root, parent, leaf, automatic, feed } = await setup();
  expect(await automatic()).toEqual([]);
  vi.setSystemTime(now + 1000);
  await feed(60);
  const entries = await automatic();
  expect(entries).toHaveLength(4);
  const first = entries.find(entry => entry.pipeId === root)!;
  const last = entries.find(entry => entry.pipeId === leaf)!;
  expect(first).toMatchObject({ name: "Main", targetName: "Travel", targetPipeId: parent, sequence: 0, amountCents: -60, occurredAt: now + 1000 });
  expect(last).toMatchObject({ name: "Flights", targetName: "Travel", targetPipeId: parent, sequence: 1, reconciliationId: first.id, amountCents: 60, occurredAt: now + 1000 });
  expect(last.operationId).not.toBe(first.operationId);
  expect(await automatic(parent)).toEqual(expect.arrayContaining([
    expect.objectContaining({ amountCents: 60, operationId: first.id, sequence: 0 }),
    expect.objectContaining({ amountCents: -60, operationId: last.operationId, sequence: 1, reconciliationId: first.id }),
  ]));
  for (const entry of entries) {
    for (const field of ["userId", "title", "value", "description", "editedAt"]) expect(entry).not.toHaveProperty(field);
    expect(await auth.query(api.financialOperations.get, { operationId: entry.id })).toBeNull();
  }
  await expect(auth.mutation(api.financialOperations.remove, { operationId: first.id }))
    .rejects.toMatchObject({ data: { code: "OPERATION_NOT_FOUND" } });
  await feed(40);
  expect(new Set((await automatic()).map(entry => entry.reconciliationId ?? entry.operationId)).size).toBe(2);
  await feed(20);
  expect(await automatic()).toHaveLength(8);
  const report = await auth.query(api.monthlySpendingStats.eventMonthPage, {
    periodStart: Date.UTC(2030, 5, 1), paginationOpts: { numItems: 100, cursor: null },
  });
  expect(report.page[0].summary).toMatchObject({ totalIncomeCents: 0, grossSpendingCents: 0, spendingTransactionCount: 0 });
});

it("separates the two accounting trees of a transfer even at one timestamp", async () => {
  const { auth, root, leaf, automatic, child } = await setup();
  const destination = await auth.mutation(api.pipes.addFeed, { name: "Other", icon: "wallet" });
  const budget = await child(destination, "Food");
  await auth.mutation(api.financialOperations.contributeToBoiler, { pipeId: root, title: "Savings", value: 150, date: now });
  await auth.mutation(api.financialOperations.create, { from: leaf, to: destination, title: "Transfer", value: -30, date: now });
  const incoming = (await automatic(budget))[0];
  const refill = (await automatic(leaf))[0];
  expect(incoming).toMatchObject({ targetPipeId: destination, amountCents: 30 });
  expect(refill).toMatchObject({ amountCents: 30, sequence: 1 });
  expect(refill.reconciliationId).not.toBe(incoming.operationId);
});

it("signals history changes only when correcting a boiler causes redistribution", async () => {
  const { auth, root, automatic } = await setup();
  const correct = (currentFed: number) => auth.mutation(api.financialOperations.contributeToBoiler, {
    pipeId: root, title: "", value: 0, date: now, currentFed,
  });
  expect(await correct(120)).toBe(true);
  expect(await automatic()).toHaveLength(4);
  expect(await correct(130)).toBe(false);
  expect(await automatic()).toHaveLength(4);
});

it("records scheduled reconciliation once at the supplied clock even when retried", async () => {
  const { t, root, leaf, automatic } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", root, { fed: 40 });
    await ctx.db.patch("pipes", leaf, {
      rule: "cron", cronNextDate: now, cronInterval: { interval: 1, unit: "months" }, spent: 10, fed: 10,
    });
  });
  const args = { now: now + 100, pendingPipeIds: [leaf] };
  await t.mutation(internal.pipes.runDueCronRules, args);
  const entries = await automatic();
  expect(entries).toHaveLength(4);
  expect(entries.every(entry => entry.occurredAt === args.now)).toBe(true);
  await t.mutation(internal.pipes.runDueCronRules, args);
  expect(await automatic()).toEqual(entries);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
});

it("keeps surviving pairs, removes orphaned movements and records redistribution after deletion", async () => {
  const { t, auth, root, parent, leaf, automatic, feed, child } = await setup();
  await feed(60);
  const sibling = await child(root, "Meals");
  await auth.mutation(api.pipes.startPipeDeletion, { pipeId: parent, deleteTransactions: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await automatic(leaf)).toEqual([]);
  expect(await automatic(parent)).toMatchObject([{ targetPipeId: root, amountCents: 60 }]);
  expect(await automatic(sibling)).toMatchObject([{ targetPipeId: root, amountCents: 60 }]);
  expect(await automatic()).toHaveLength(4);
});

it("keeps independent roots separate in account-wide reconciliation", async () => {
  const { t, auth, userId, root, leaf, automatic, child } = await setup();
  const other = await auth.mutation(api.pipes.addFeed, { name: "Other", icon: "wallet" });
  const budget = await child(other, "Food");
  await t.run(async ctx => {
    await ctx.db.patch("pipes", root, { fed: 40 });
    await ctx.db.patch("pipes", other, { fed: 80 });
    await recascadeTree(ctx, userId);
  });
  const first = (await automatic(root))[0];
  const last = (await automatic(leaf))[0];
  const separate = (await automatic(budget))[0];
  expect(first).toMatchObject({ amountCents: -40, sequence: 0 });
  expect(last).toMatchObject({ amountCents: 40, sequence: 1, reconciliationId: first.id });
  expect(separate).toMatchObject({ amountCents: 80, sequence: 0 });
  expect(separate.operationId).not.toBe(first.operationId);
});

it("filters allocation activity within each stored page, combining mode, endpoint, text and date", async () => {
  const { auth, root, leaf, feed } = await setup();
  vi.setSystemTime(now + 1000);
  await feed(60);
  await auth.mutation(api.pipes.allocateFunding, { from: leaf, to: root, amountCents: 20, description: "Return" });
  const scope = { pipeId: leaf, fromDate: now, toDate: now + 1000 };
  const page = await auth.query(api.events.list, { ...scope, allocations: "all" });
  expect(page.events.map(entry => entry.type)).toEqual(["automatic_allocation", "allocation", "automatic_allocation"]);
  const automatic = await auth.query(api.events.list, { ...scope, allocations: "automatic", title: "TRAVEL" });
  expect(automatic.events).toMatchObject([
    { type: "automatic_allocation", amountCents: 20 },
    { type: "automatic_allocation", amountCents: 60 },
  ]);
  const first = await auth.query(api.events.list, { ...scope, allocations: "manual", limit: 1 });
  expect(first).toMatchObject({ events: [], isDone: false });
  const second = await auth.query(api.events.list, {
    ...scope, allocations: "manual", cursor: first.cursor!, limit: 1, title: "return",
  });
  expect(second.events).toMatchObject([{ type: "allocation", amountCents: -20 }]);
  expect((await auth.query(api.events.list, { ...scope, allocations: "automatic", title: "return" })).events).toEqual([]);
});
