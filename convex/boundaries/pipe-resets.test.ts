// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

afterEach(() => vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" });
    const fields = { userId, icon: "wallet", priority: 0, capacity: 0, fed: 0, spent: 0 };
    const root = await ctx.db.insert("pipes", { ...fields, name: "Root" });
    const parent = await ctx.db.insert("pipes", { ...fields, name: "Parent", parentId: root, spent: 40 });
    const sibling = await ctx.db.insert("pipes", { ...fields, name: "Priority", parentId: parent, capacity: 500 });
    const source = await ctx.db.insert("pipes", {
      ...fields,
      name: "Source",
      parentId: parent,
      priority: 1,
      capacity: 1_000,
      fed: 1_000,
      spent: 850,
      pendingFedAdjustment: 50,
    });
    return { userId, parent, sibling, source };
  });
  return { t, auth: t.withIdentity({ subject: ids.userId }), ...ids };
}

it("makes the full signed surplus available to higher-priority siblings on manual reset", async () => {
  const { t, auth, parent, sibling, source } = await setup();
  await auth.mutation(api.pipes.executePipeRuleNow, { pipeId: source });

  expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject({
    capacity: 1_000, fed: 0, spent: 0, pendingFedAdjustment: 0,
  });
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ fed: 0, spent: 40 });
  expect(await t.run(ctx => ctx.db.get("pipes", sibling))).toMatchObject({ fed: 200 });
});

it("charges an overflow deficit to the immediate parent's funding without changing its spending", async () => {
  const { t, auth, parent, source } = await setup();
  await t.run(ctx => ctx.db.patch("pipes", source, { rule: "spend_overflow" }));
  await auth.mutation(api.financialOperations.create, { from: source, title: "Coffee", value: -400, date: 1 });

  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ fed: -200, spent: 40 });
  expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject({ fed: 0, spent: 0, pendingFedAdjustment: 0 });
});

it("combines scheduled sibling resets once before redistributing their net balance", async () => {
  vi.useFakeTimers();
  const now = Date.UTC(2026, 9, 13, 12);
  vi.setSystemTime(now);
  const { t, userId, parent, sibling, source } = await setup();
  const schedule = {
    rule: "cron", cronNextDate: Date.UTC(2026, 9, 1, 5), cronInterval: { interval: 1, unit: "months" },
  } as const;
  const other = await t.run(async ctx => {
    await ctx.db.patch("pipes", source, schedule);
    return ctx.db.insert("pipes", {
      ...schedule, userId, parentId: parent, name: "Other", icon: "wallet", priority: 1,
      capacity: 100, fed: 100, spent: 175,
    });
  });
  await t.mutation(internal.pipes.runDueCronRules, { now });
  await t.mutation(internal.pipes.runDueCronRules, { now });

  for (const id of [source, other]) {
    expect(await t.run(ctx => ctx.db.get("pipes", id))).toMatchObject({
      fed: 0, spent: 0, cronNextDate: Date.UTC(2026, 10, 1, 5),
    });
  }
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ fed: 0, spent: 40 });
  expect(await t.run(ctx => ctx.db.get("pipes", sibling))).toMatchObject({ fed: 125 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
});

it("rejects a transfer to another user's parent without settling the source", async () => {
  const { t, auth, parent, source } = await setup();
  await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "bob", email: "bob@example.com", password: "hash" });
    await ctx.db.patch("pipes", parent, { userId });
  });
  await expect(auth.mutation(api.pipes.executePipeRuleNow, { pipeId: source })).rejects.toThrow("PIPE_NOT_FOUND");
  expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject({ fed: 1_000, spent: 850 });
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ fed: 0, spent: 40 });
});

it("rolls back the reset when the parent's result would lose cent precision", async () => {
  const { t, auth, parent, source } = await setup();
  await t.run(ctx => ctx.db.patch("pipes", parent, { fed: Number.MAX_SAFE_INTEGER }));
  await expect(auth.mutation(api.pipes.executePipeRuleNow, { pipeId: source })).rejects.toThrow("safe integer");
  expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject({ fed: 1_000, spent: 850 });
  expect(await t.run(ctx => ctx.db.get("pipes", parent))).toMatchObject({ fed: Number.MAX_SAFE_INTEGER });
});
