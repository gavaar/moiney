// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup(fundingMode: "manual" | "automatic" = "manual") {
  const t = convexTest(schema, modules);
  const userId = await t.run(ctx => ctx.db.insert("users", {
    username: "alice", email: "alice@example.com", password: "hash",
  }));
  const auth = t.withIdentity({ subject: userId });
  const root = await auth.mutation(api.pipes.addFeed, {
    name: "Savings", icon: "wallet", sourceType: "boiler", initialFed: 20_000, contributedFed: 15_000,
  });
  const card = await auth.mutation(api.pipes.addPipe, {
    parentId: root, name: "Card", icon: "card", priority: 1, capacity: -10_000, fundingMode,
  });
  const allocate = (from: typeof root, to: typeof root, amountCents: number) =>
    auth.mutation(api.pipes.allocateFunding, { from, to, amountCents });
  if (fundingMode === "manual") await allocate(card, root, 10_000);

  const read = (id: typeof root) => t.run(ctx => ctx.db.get("pipes", id));
  const repay = (amountCents: number) => allocate(root, card, amountCents);
  const settle = async () => {
    await auth.mutation(api.pipes.executePipeRuleNow, { pipeId: card });
    const history = await auth.query(api.events.latest, { pipeId: card });
    return history.find(event => event.type === "settlement");
  };
  return { auth, root, card, allocate, read, repay, settle };
}

it.each([
  { payment: 3_000, balance: -7_000, retained: -7_000 },
  { payment: 10_000, balance: 0, retained: 0 },
  { payment: 10_001, balance: 1, retained: 0 },
])("repays $payment cents and returns only the surplus at settlement", async ({ payment, balance, retained }) => {
  const { root, card, read, repay, settle } = await setup();
  await repay(payment);
  expect(await read(card)).toMatchObject({ capacity: -10_000, fed: balance, spent: 0 });
  expect(await read(root)).toMatchObject({ fed: 20_000 - balance, spent: 0, contributedFed: 15_000 });

  const event = await settle();
  expect(event?.parentTransfer?.amountCents ?? 0).toBe(balance - retained);
  expect(await read(card)).toMatchObject({ capacity: -10_000, fed: retained, spent: 0 });
  expect(await read(root)).toMatchObject({ fed: 20_000 - retained, spent: 0, contributedFed: 15_000 });
});

it.each([0, 10_000])("repays debt after capacity changes to %i and passes the rest to the parent at settlement", async capacity => {
  const { auth, root, card, read, repay, settle } = await setup();
  await auth.mutation(api.pipes.updatePipe, { pipeId: card, capacity });
  await repay(3_000);
  expect(await read(card)).toMatchObject({ capacity, fed: -7_000, spent: 0 });
  expect(await settle()).toMatchObject({ parentTransfer: { pipeId: root, amountCents: -7_000 } });
  expect(await read(card)).toMatchObject({ capacity, fed: 0, spent: 0 });
  expect(await read(root)).toMatchObject({ fed: 20_000, spent: 0, contributedFed: 15_000 });
});

it.each([
  { value: -2_000, retained: -9_000, transfer: 0 },
  { value: 500, retained: -6_500, transfer: 0 },
  { value: -3_001, retained: -10_000, transfer: -1 },
])("keeps a signed transaction of $value separate from repayment until settlement", async ({ value, retained, transfer }) => {
  const { auth, root, card, read, repay, settle } = await setup();
  await auth.mutation(api.financialOperations.create, { from: card, value, title: "Hotel", date: 1 });
  await repay(3_000);
  expect(await read(card)).toMatchObject({ fed: -7_000, spent: -value });
  const event = await settle();
  expect(event).toMatchObject({ before: { fed: -7_000, spent: -value }, after: { fed: retained, spent: 0 } });
  expect(event?.parentTransfer?.amountCents ?? 0).toBe(transfer);
  expect(await read(card)).toMatchObject({ fed: retained, spent: 0 });
  expect(await read(root)).toMatchObject({ fed: 27_000 + transfer, spent: 0, contributedFed: 15_000 });
});

it.each([-2_000, 500])("counts an externally paid transaction of %i only once alongside repayment", async value => {
  const { auth, card, read, repay, settle } = await setup();
  const paidFrom = await auth.mutation(api.pipes.addFeed, { name: "Bank", icon: "wallet", initialFed: 5_000 });
  await auth.mutation(api.financialOperations.create, { from: card, paidFrom, value, title: "Hotel", date: 1 });
  await repay(3_000);
  expect(await read(card)).toMatchObject({ fed: -7_000, spent: -value, pendingFedAdjustment: -value });
  await settle();
  expect(await read(card)).toMatchObject({ fed: -7_000, spent: 0, pendingFedAdjustment: 0 });
  expect(await read(paidFrom)).toMatchObject({ fed: 5_000 + value, spent: 0 });
});

it.each([
  { mode: "manual", outstanding: -7_000, coverage: 7_000, final: 0 },
  { mode: "automatic", outstanding: -10_000, coverage: 8_000, final: -10_000 },
] as const)("covers only outstanding debt after a repayment with $mode funding", async ({ mode, outstanding, coverage, final }) => {
  const { auth, root, card, read, allocate, repay, settle } = await setup(mode);
  const reserve = await auth.mutation(api.pipes.addPipe, {
    parentId: root, name: "Reserve", icon: "wallet", priority: 1, capacity: 8_000,
  });
  await allocate(root, reserve, 8_000);
  await auth.mutation(api.pipes.updatePipe, { pipeId: card, contingencyPipeId: reserve });
  await repay(3_000);
  expect(await read(card)).toMatchObject({ fed: outstanding, spent: 0 });

  expect(await settle()).toMatchObject({
    before: { fed: outstanding, spent: 0 },
    coverage: { pipeId: reserve, amountCents: coverage },
    after: { fed: outstanding + coverage, spent: 0 },
  });
  expect(await read(card)).toMatchObject({ fed: final, spent: 0 });
  expect(await read(reserve)).toMatchObject({ fed: 8_000, spent: coverage });
  const catalog = await auth.query(api.pipes.getPipes, {});
  expect(catalog.find(pipe => pipe._id === root)).toMatchObject({
    fed: 20_000 + coverage, spent: coverage, contributedFed: 15_000,
  });
});

it("records automatic borrowing separately when it reverses a repayment", async () => {
  const { auth, root, card, read, repay } = await setup("automatic");
  await repay(3_000);
  expect(await read(card)).toMatchObject({ fed: -10_000, spent: 0 });
  expect(await read(root)).toMatchObject({ fed: 30_000, spent: 0, contributedFed: 15_000 });
  const history = await auth.query(api.events.list, { pipeId: card, allocations: "all" });
  expect(history.events).toMatchObject([
    { type: "automatic_allocation", amountCents: -3_000 },
    { type: "allocation", amountCents: 3_000 },
    { type: "automatic_allocation", amountCents: -10_000 },
  ]);
});
