// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { monthlyFundingForScope } from "../../domain/statistics/monthlyFunding";

afterEach(() => vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run(ctx => ctx.db.insert("users", {
    username: "alice", email: "alice@example.com", password: "hash",
  }));
  const auth = t.withIdentity({ subject: userId });
  const root = await auth.mutation(api.pipes.addFeed, {
    name: "Savings", icon: "wallet", sourceType: "boiler", initialFed: 200, contributedFed: 150,
  });
  const child = (parentId: typeof root, name: string) => auth.mutation(api.pipes.addPipe, {
    parentId, name, icon: "wallet", priority: 1, capacity: 100,
  });
  const parent = await child(root, "Travel");
  const leaf = await child(parent, "Flights");
  const sibling = await child(root, "Meals");
  const read = (id: typeof root) => t.run(ctx => ctx.db.get("pipes", id));
  return { t, auth, userId, root, parent, leaf, sibling, read };
}

it("only accepts external funding at a root", async () => {
  const { auth, root, parent, leaf, read } = await setup();
  const feed = { title: "Income", value: 100, date: 1 };
  const history = await auth.query(api.events.latest, {});
  for (const to of [parent, leaf]) {
    await expect(auth.mutation(api.financialOperations.create, { ...feed, to }))
      .rejects.toMatchObject({ data: { code: "FEED_DESTINATION_NOT_ROOT" } });
    expect(await read(to)).toMatchObject({ fed: 0 });
  }
  expect(await auth.query(api.events.latest, {})).toEqual(history);
  await auth.mutation(api.financialOperations.create, { ...feed, to: root });
  expect(await read(root)).toMatchObject({ fed: 300, contributedFed: 250 });
});

it("moves capacity when borrowing fills a budget or exceeds a lowered limit", async () => {
  const { auth, root, sibling, read } = await setup();
  const card = await auth.mutation(api.pipes.addPipe, {
    parentId: root, name: "Card", icon: "card", priority: 1, capacity: -100_000,
  });
  const allocations = async () => (await auth.query(api.events.list, { pipeId: card, allocations: "all" })).events;
  expect(await read(card)).toMatchObject({ fundingMode: "manual", capacity: -100_000, fed: 0, spent: 0 });
  expect(await allocations()).toEqual([]);

  const borrow = (amountCents: number) => auth.mutation(api.pipes.allocateFunding, { from: card, to: sibling, amountCents });
  await borrow(10_000);
  expect(await read(card)).toMatchObject({ capacity: -109_900, fed: -10_000, spent: 0 });
  expect(await read(sibling)).toMatchObject({ fed: 10_000, capacity: 10_000, spent: 0 });
  for (const capacity of [-120_000, -5_000, -10_000]) {
    await auth.mutation(api.pipes.updatePipe, { pipeId: card, capacity });
    expect(await read(card)).toMatchObject({ capacity, fed: -10_000, spent: 0 });
  }
  expect(await allocations()).toMatchObject([{ type: "allocation", amountCents: -10_000 }]);

  await borrow(1);
  expect(await read(card)).toMatchObject({ capacity: -10_001, fed: -10_001, spent: 0 });
  expect(await read(sibling)).toMatchObject({ fed: 10_001, spent: 0 });
  expect(await read(root)).toMatchObject({ fed: 200, contributedFed: 150 });
  const catalog = await auth.query(api.pipes.getPipes, {});
  expect(catalog.find(pipe => pipe._id === root)).toMatchObject({ fed: 200, spent: 0 });
  expect(await allocations()).toMatchObject([
    { type: "allocation", amountCents: -1 },
    { type: "allocation", amountCents: -10_000 },
  ]);
});

it("saves both capacity changes and both history perspectives without settling an overspent budget", async () => {
  const { t, auth, leaf, sibling, read } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", leaf, { fed: 100, spent: 90, rule: "spend_overflow", pendingFedAdjustment: 5 });
    await ctx.db.patch("pipes", sibling, { fed: 80 });
  });
  const before = await read(leaf);
  await auth.mutation(api.pipes.allocateFunding, { from: leaf, to: sibling, amountCents: 50, expectedCapacityMovedCents: 30 });
  expect(await read(leaf)).toEqual({ ...before, fed: 50, capacity: 70 });
  expect(await read(sibling)).toMatchObject({ fed: 130, capacity: 130 });
  for (const [pipeId, amountCents] of [[leaf, -50], [sibling, 50]] as const) {
    const history = await auth.query(api.events.latest, { pipeId });
    expect(history[0]).toMatchObject({ type: "allocation", amountCents, capacityMovedCents: 30 });
  }
});

it("rejects a stale capacity preview or a newly reversed allocation without recording history", async () => {
  const { auth, leaf, sibling, root, read } = await setup();
  await auth.mutation(api.pipes.updatePipe, { pipeId: sibling, fundingMode: "automatic" });
  const before = await Promise.all([read(leaf), read(sibling)]);
  const history = await auth.query(api.events.latest, {});
  for (const from of [leaf, root]) {
    await expect(auth.mutation(api.pipes.allocateFunding, {
      from, to: sibling, amountCents: 50, expectedCapacityMovedCents: 0,
    })).rejects.toMatchObject({ data: { code: "ALLOCATION_CHANGED" } });
  }
  expect(await Promise.all([read(leaf), read(sibling)])).toEqual(before);
  expect(await auth.query(api.events.latest, {})).toEqual(history);
});

it("draws only the unused credit on automatic opt-in and keeps the balance on opt-out", async () => {
  const { auth, root, read } = await setup();
  const card = await auth.mutation(api.pipes.addPipe, {
    parentId: root, name: "Card", icon: "card", priority: 1, capacity: -100_000,
  });
  await auth.mutation(api.pipes.allocateFunding, { from: card, to: root, amountCents: 10_000 });
  await auth.mutation(api.pipes.updatePipe, { pipeId: card, fundingMode: "automatic" });
  expect(await read(card)).toMatchObject({ fed: -100_000, spent: 0 });
  await auth.mutation(api.pipes.updatePipe, { pipeId: card, capacity: -110_000 });
  expect(await read(card)).toMatchObject({ fed: -110_000, spent: 0 });
  await auth.mutation(api.pipes.updatePipe, { pipeId: card, fundingMode: "manual", capacity: -150_000 });
  expect(await read(card)).toMatchObject({ fed: -110_000, capacity: -150_000, fundingMode: "manual" });
  expect(await read(root)).toMatchObject({ fed: 110_200, contributedFed: 150 });
  const history = await auth.query(api.events.list, { pipeId: card, allocations: "all" });
  expect(history.events).toMatchObject([
    { type: "automatic_allocation", amountCents: -10_000 },
    { type: "automatic_allocation", amountCents: -90_000 },
    { type: "allocation", amountCents: -10_000 },
  ]);
});

it("moves own funding between a boiler, intermediate pipes and leaves without spending or settling", async () => {
  const { t, auth, root, parent, leaf, sibling, read } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", parent, { spent: 30, pendingFedAdjustment: 5 });
    await ctx.db.patch("pipes", leaf, { fed: 80, spent: -10, rule: "instant_settlement" });
    await ctx.db.patch("pipes", sibling, { capacity: -100, fed: -50, spent: 15, rule: "spend_overflow" });
  });
  const allocate = (from: typeof root, to: typeof root, amountCents: number) =>
    auth.mutation(api.pipes.allocateFunding, { from, to, amountCents });
  const before = await read(parent);
  await allocate(parent, leaf, 50);
  expect(await read(parent)).toEqual({ ...before, fed: -50 });
  expect(await read(leaf)).toMatchObject({ fed: 130, spent: -10, capacity: 100 });
  await allocate(root, parent, 30);
  await allocate(leaf, sibling, 25);
  await allocate(sibling, root, 100);
  expect(await read(parent)).toEqual({ ...before, fed: -20 });
  expect(await read(root)).toMatchObject({ fed: 270, contributedFed: 150 });
  expect(await read(leaf)).toMatchObject({ fed: 105, spent: -10, capacity: 75 });
  expect(await read(sibling)).toMatchObject({ fed: -125, spent: 15, capacity: -75 });
  const catalog = await auth.query(api.pipes.getPipes, {});
  expect(catalog.find(pipe => pipe._id === root)).toMatchObject({
    fed: 230, contributedFed: 150, spent: 35, pendingFedAdjustment: 5,
  });
  expect(catalog.find(pipe => pipe._id === parent)).toMatchObject({ fed: 85, spent: 20 });
});

it("reconciles an automatic destination and lets automatic siblings cover a root deficit", async () => {
  const { t, auth, root, parent, leaf, sibling, read } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", sibling, { fundingMode: "automatic", fed: 70 });
    await ctx.db.patch("pipes", leaf, { fundingMode: "automatic" });
  });
  await auth.mutation(api.pipes.allocateFunding, { from: root, to: leaf, amountCents: 220 });
  expect(await read(root)).toMatchObject({ fed: 0, contributedFed: 150 });
  expect(await read(sibling)).toMatchObject({ fed: 50 });
  expect(await read(leaf)).toMatchObject({ fed: 100 });
  expect(await read(parent)).toMatchObject({ fed: 120 });
});

it("requires authentication and hides missing and foreign endpoints in either direction", async () => {
  const { t, auth, root, leaf, read } = await setup();
  await expect(t.mutation(api.pipes.allocateFunding, { from: root, to: leaf, amountCents: 1 }))
    .rejects.toThrow("Not authenticated");
  const { foreign, missing } = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "bob", email: "bob@example.com", password: "hash" });
    const fields = { userId, name: "Other", icon: "wallet", fed: 20, spent: 0, capacity: 0, priority: 1 };
    const foreign = await ctx.db.insert("pipes", fields);
    const missing = await ctx.db.insert("pipes", fields);
    await ctx.db.delete("pipes", missing);
    return { foreign, missing };
  });
  for (const id of [foreign, missing]) {
    for (const [from, to] of [[id, root], [root, id]]) {
      await expect(auth.mutation(api.pipes.allocateFunding, { from, to, amountCents: 1 }))
        .rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
    }
  }
  expect(await read(root)).toMatchObject({ fed: 200 });
  expect(await read(foreign)).toMatchObject({ fed: 20 });
});

it("rejects self allocations, cross-tree moves and invalid cents before any writes", async () => {
  const { auth, root, leaf } = await setup();
  const other = await auth.mutation(api.pipes.addFeed, { name: "Other", icon: "wallet" });
  const history = await auth.query(api.events.latest, {});
  const before = await auth.query(api.pipes.getPipes, {});
  for (const [to, amountCents, code] of [
    [root, 1, "ALLOCATION_SAME_PIPE"],
    [other, 1, "ALLOCATION_DIFFERENT_TREE"],
    [leaf, 0, "INVALID_ALLOCATION_AMOUNT"],
    [leaf, -1, "INVALID_ALLOCATION_AMOUNT"],
    [leaf, 1.5, "INVALID_ALLOCATION_AMOUNT"],
  ] as const) {
    await expect(auth.mutation(api.pipes.allocateFunding, { from: root, to, amountCents }))
      .rejects.toMatchObject({ data: { code } });
  }
  expect(await auth.query(api.pipes.getPipes, {})).toEqual(before);
  expect(await auth.query(api.events.latest, {})).toEqual(history);
});

it("blocks the whole tree during deletion but allows allocations in other trees", async () => {
  const { t, auth, userId, root, leaf, sibling, read } = await setup();
  const other = await auth.mutation(api.pipes.addFeed, { name: "Other", icon: "wallet" });
  const budget = await auth.mutation(api.pipes.addPipe, {
    parentId: other, name: "Budget", icon: "wallet", priority: 0, capacity: 100,
  });
  await t.run(async ctx => {
    const deletionJobId = await ctx.db.insert("pipeDeletionJobs", {
      userId,
      deleteTransactions: false,
      memberPipeIds: [sibling],
      initialBalance: 0,
      phase: "processingTransactions",
      memberIndex: 0,
      historySource: "events",
    });
    await ctx.db.patch("pipes", sibling, { deletionJobId });
  });
  for (const to of [sibling, leaf]) {
    await expect(auth.mutation(api.pipes.allocateFunding, { from: root, to, amountCents: 10 }))
      .rejects.toMatchObject({ data: { code: "ALLOCATION_TREE_FROZEN" } });
  }
  await auth.mutation(api.pipes.allocateFunding, { from: other, to: budget, amountCents: 10 });
  expect(await read(other)).toMatchObject({ fed: -10 });
  expect(await read(budget)).toMatchObject({ fed: 10 });
  expect(await read(root)).toMatchObject({ fed: 200 });
  expect(await read(leaf)).toMatchObject({ fed: 0 });
});

it("leaves both endpoints untouched when the new subtree balance would lose a cent", async () => {
  const { t, auth, root, parent, leaf, read } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", root, { fed: -100 });
    await ctx.db.patch("pipes", parent, { fed: Number.MAX_SAFE_INTEGER });
  });
  await expect(auth.mutation(api.pipes.allocateFunding, { from: root, to: leaf, amountCents: 1 }))
    .rejects.toThrow("safe integer");
  expect(await read(root)).toMatchObject({ fed: -100 });
  expect(await read(leaf)).toMatchObject({ fed: 0 });
});

it("records the requested allocation at execution time even when automatic funding returns it all", async () => {
  vi.useFakeTimers();
  const { t, auth, root, sibling, read } = await setup();
  await auth.mutation(api.pipes.updatePipe, { pipeId: sibling, fundingMode: "automatic" });
  const before = await Promise.all([read(root), read(sibling)]);
  const now = Date.UTC(2030, 5, 15, 12);
  vi.setSystemTime(now);
  await auth.mutation(api.pipes.allocateFunding, { from: root, to: sibling, amountCents: 90, description: "  Summer trip  " });
  expect(await Promise.all([read(root), read(sibling)])).toEqual(before);
  await t.run(ctx => ctx.db.patch("pipes", sibling, { name: "Renamed" }));

  const [returned, outgoing] = await auth.query(api.events.latest, { pipeId: root });
  const [released, incoming] = await auth.query(api.events.latest, { pipeId: sibling });
  expect(returned).toMatchObject({ type: "automatic_allocation", amountCents: 90, operationId: released.id, occurredAt: now });
  expect(released).toMatchObject({ type: "automatic_allocation", amountCents: -90, occurredAt: now });
  expect(outgoing).toMatchObject({
    type: "allocation",
    name: "Savings",
    icon: "wallet",
    pipeId: root,
    targetPipeId: sibling,
    targetName: "Meals",
    targetIcon: "wallet",
    occurredAt: now,
    description: "Summer trip",
    amountCents: -90,
  });
  expect(incoming).toMatchObject({
    type: "allocation",
    name: "Meals",
    icon: "wallet",
    pipeId: sibling,
    targetPipeId: root,
    targetName: "Savings",
    targetIcon: "wallet",
    occurredAt: now,
    description: "Summer trip",
    amountCents: 90,
  });
  expect(outgoing.operationId).toBe(outgoing.id);
  expect(incoming.operationId).toBe(outgoing.id);
  expect(incoming.id).not.toBe(outgoing.id);
  for (const entry of [outgoing, incoming]) {
    for (const field of ["userId", "title", "value", "editedAt"]) expect(entry).not.toHaveProperty(field);
  }
  for (const title of ["SUMMER", "Meals", "Savings"]) {
    const page = await auth.query(api.events.list, { title, fromDate: now, toDate: now });
    expect(page.events).toEqual(title === "SUMMER" ? [incoming, outgoing] : [returned, released, incoming, outgoing]);
  }
  const report = await auth.query(api.monthlySpendingStats.eventMonthPage, {
    periodStart: Date.UTC(2030, 5, 1), paginationOpts: { numItems: 100, cursor: null },
  });
  expect(report.page[0].summary).toMatchObject({ grossSpendingCents: 0, spendingTransactionCount: 0, totalIncomeCents: 0 });
  expect(report.page[0].pipeSpending).toEqual([]);
  const { funding } = report.page[0];
  expect(monthlyFundingForScope(funding, new Set([sibling]))).toEqual({ receivedCents: 90, releasedCents: 90, netCents: 0 });
  expect(monthlyFundingForScope(funding, new Set([root, sibling]))).toEqual({ receivedCents: 0, releasedCents: 0, netCents: 0 });
});

it("keeps allocations immutable and separate from transaction actions and corrections", async () => {
  const { auth, root, leaf } = await setup();
  await auth.mutation(api.pipes.allocateFunding, { from: root, to: leaf, amountCents: 50, description: "   " });
  const before = await auth.query(api.events.latest, {});
  const entries = before.filter(entry => entry.type === "allocation");
  expect(entries).toHaveLength(2);
  for (const entry of entries) {
    expect(entry).not.toHaveProperty("description");
    const operationId = entry.id;
    expect(await auth.query(api.financialOperations.get, { operationId })).toBeNull();
    const failure = { data: { code: "OPERATION_NOT_FOUND" } };
    await expect(auth.mutation(api.financialOperations.edit, { operationId, title: "Test", value: 10, date: 1 })).rejects.toMatchObject(failure);
    await expect(auth.mutation(api.financialOperations.remove, { operationId })).rejects.toMatchObject(failure);
    await expect(auth.query(api.operationCorrections.list, { operationId, paginationOpts: { numItems: 20, cursor: null } }))
      .rejects.toMatchObject(failure);
  }
  expect(await auth.query(api.events.latest, {})).toEqual(before);
});

it.each([false, true])("preserves both perspectives until an allocation is orphaned (discard: %s)", async deleteTransactions => {
  vi.useFakeTimers();
  const { t, auth, leaf, parent, sibling, read } = await setup();
  await auth.mutation(api.pipes.allocateFunding, { from: leaf, to: sibling, amountCents: 70 });
  const allocations = async () => (await auth.query(api.events.latest, {})).filter(entry => entry.type === "allocation");
  const pair = await allocations();
  expect(pair).toHaveLength(2);
  for (const pipeId of [sibling, leaf]) {
    await auth.mutation(api.pipes.startPipeDeletion, { pipeId, deleteTransactions });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await allocations()).toEqual(pipeId === leaf && deleteTransactions ? [] : pair);
    if (pipeId === sibling) {
      expect(await auth.query(api.events.latest, { pipeId })).toContainEqual(expect.objectContaining({ type: "pipe_deletion" }));
    }
  }
  expect(await read(parent)).toMatchObject({ fed: -70 });
});

it("discards the pair when both endpoints are in the same deleted subtree", async () => {
  vi.useFakeTimers();
  const { t, auth, parent, leaf, root, read } = await setup();
  await auth.mutation(api.pipes.allocateFunding, { from: parent, to: leaf, amountCents: 70 });
  await auth.mutation(api.pipes.startPipeDeletion, { pipeId: parent, deleteTransactions: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  for (const pipeId of [parent, leaf]) {
    expect(await read(pipeId)).toBeNull();
    expect(await auth.query(api.events.latest, { pipeId })).toEqual([]);
  }
  expect(await read(root)).toMatchObject({ fed: 200 });
});

it("commits an approved distribution and its automatic history once, preserving manual settings and principal", async () => {
  const { auth, root, leaf, parent, sibling, read } = await setup();
  const command = { pipeId: root, movements: [{ from: root, to: sibling, amountCents: 100 }] };
  await auth.mutation(api.pipes.distributeFunding, command);
  expect(await read(root)).toMatchObject({ fed: 100, contributedFed: 150 });
  expect(await read(sibling)).toMatchObject({ fed: 100, fundingMode: "manual", spent: 0 });
  for (const id of [parent, leaf]) expect(await read(id)).toMatchObject({ fed: 0, fundingMode: "manual" });
  await expect(auth.mutation(api.pipes.distributeFunding, command))
    .rejects.toMatchObject({ data: { code: "DISTRIBUTION_CHANGED" } });
  const result = await auth.query(api.events.list, { allocations: "all" });
  expect(result.events).toHaveLength(2);
  expect(result.events).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: "automatic_allocation", pipeId: root, amountCents: -100 }),
    expect.objectContaining({ type: "automatic_allocation", pipeId: sibling, amountCents: 100 }),
  ]));
  expect(result.events[0].operationId).toBe(result.events[1].operationId);
});

it("rejects foreign, frozen, childless or changed distribution plans before any movement", async () => {
  const { t, auth, userId, root, sibling, leaf, read } = await setup();
  const command = { pipeId: root, movements: [{ from: root, to: sibling, amountCents: 100 }] };
  await expect(t.mutation(api.pipes.distributeFunding, command)).rejects.toThrow("Not authenticated");
  const other = await t.run(ctx => ctx.db.insert("users", { username: "other", email: "other@example.com", password: "hash" }));
  await expect(t.withIdentity({ subject: other }).mutation(api.pipes.distributeFunding, command))
    .rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
  await expect(auth.mutation(api.pipes.distributeFunding, { pipeId: sibling, movements: [] }))
    .rejects.toMatchObject({ data: { code: "DISTRIBUTION_REQUIRES_CHILDREN" } });
  await t.run(ctx => ctx.db.patch("pipes", sibling, { fed: 10 }));
  await expect(auth.mutation(api.pipes.distributeFunding, command))
    .rejects.toMatchObject({ data: { code: "DISTRIBUTION_CHANGED" } });
  await t.run(async ctx => {
    const deletionJobId = await ctx.db.insert("pipeDeletionJobs", {
      userId,
      deleteTransactions: false,
      memberPipeIds: [leaf],
      initialBalance: 0,
      phase: "processingTransactions",
      memberIndex: 0,
      historySource: "events",
    });
    await ctx.db.patch("pipes", leaf, { deletionJobId });
  });
  await expect(auth.mutation(api.pipes.distributeFunding, command))
    .rejects.toMatchObject({ data: { code: "ALLOCATION_TREE_FROZEN" } });
  expect(await read(root)).toMatchObject({ fed: 200 });
  expect(await read(sibling)).toMatchObject({ fed: 10 });
  expect((await auth.query(api.events.list, { allocations: "all" })).events).toEqual([]);
});
