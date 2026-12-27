// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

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
  expect(await read(leaf)).toMatchObject({ fed: 105, spent: -10 });
  expect(await read(sibling)).toMatchObject({ fed: -125, spent: 15, capacity: -100 });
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
});

it("blocks the whole tree during deletion but allows allocations in other trees", async () => {
  const { t, auth, userId, root, leaf, sibling, read } = await setup();
  const other = await auth.mutation(api.pipes.addFeed, { name: "Other", icon: "wallet" });
  const budget = await auth.mutation(api.pipes.addPipe, {
    parentId: other, name: "Budget", icon: "wallet", priority: 0, capacity: 100,
  });
  await t.run(async ctx => {
    const deletionJobId = await ctx.db.insert("pipeDeletionJobs", {
      userId, deleteTransactions: false, memberPipeIds: [sibling], initialBalance: 0,
      phase: "processingTransactions", memberIndex: 0, historySource: "events",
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
