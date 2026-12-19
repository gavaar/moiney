// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { insertFinancialOperation } from "../lib/events/financial";
import schema from "../schema";
import { modules } from "../test.setup";

const first = Date.UTC(2027, 0, 1, 5);
const december = Date.UTC(2026, 11, 1);
const day = 86400000;
afterEach(() => vi.useRealTimers());

async function setup(created = december, due = first) {
  vi.useFakeTimers();
  vi.setSystemTime(created);
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" });
    const base = { userId, icon: "wallet", capacity: 0, spent: 0, fed: 0, priority: 0 };
    const parentId = await ctx.db.insert("pipes", { ...base, name: "Main" });
    const pipeId = await ctx.db.insert("pipes", {
      ...base, parentId, name: "Coffee", capacity: 100, spent: 202, fed: 100,
      rule: "cron", cronInterval: { interval: 7, unit: "days" }, cronNextDate: due, capUpdateValue: 500,
    });
    return { userId, parentId, pipeId };
  });
  const run = async (now: number) => {
    await t.mutation(internal.pipes.runDailyAccounting, { now });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  };
  return { t, ...ids, run };
}

it("freezes paginated spending and pre-rule capacities before weekly settlement and deletion, once per account", async () => {
  const { t, userId, parentId, pipeId, run } = await setup();
  const expiring = await t.run(async ctx => {
    const expiring = await ctx.db.insert("pipes", {
      userId, parentId, name: "Trip", icon: "wallet", priority: 0, capacity: 0, fed: 0, spent: 10,
      rule: "self_destruct", cronNextDate: first,
    });
    for (let i = 0; i < 101; i++) await insertFinancialOperation(ctx, {
      userId, occurredAt: december + i, title: "coffee", value: -2, structure: { type: "expense", from: pipeId },
    });
    await insertFinancialOperation(ctx, {
      userId, occurredAt: december + 102, title: "trip", value: -10, structure: { type: "expense", from: expiring },
    });
    return expiring;
  });
  await run(first);
  await run(first);
  expect(await t.run(ctx => ctx.db.query("monthlySpendingStats").collect())).toMatchObject([{
    periodStart: december, grossSpendingCents: 212,
    offenders: [{ pipeId, capacityCents: 100, overageCents: 102 }, { pipeId: expiring, overageCents: 10 }],
  }]);
  expect(await t.run(ctx => ctx.db.get("pipes", expiring))).toBeNull();
  expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({
    spent: 0, capacity: 398, cronNextDate: first + 7 * day,
  });
  const history = await t.run(ctx => ctx.db.query("events").collect());
  expect(history.filter(event => event.type === "settlement")).toMatchObject([
    { occurredAt: first, cause: "self_destruct" }, { occurredAt: first, cause: "cron" },
  ]);
});

it("releases an already captured account and settles independent trees before starting deletion", async () => {
  const { t, userId, pipeId, run } = await setup();
  const expiring = await t.run(async ctx => {
    const base = { userId, icon: "wallet", capacity: 0, spent: 0, fed: 0, priority: 0 };
    const parentId = await ctx.db.insert("pipes", { ...base, name: "Other" });
    return ctx.db.insert("pipes", { ...base, name: "Trip", parentId, rule: "self_destruct", cronNextDate: first, spent: 5 });
  });
  await t.mutation(internal.monthlySpendingStats.capturePreviousMonth, { now: first });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({ spent: 202 });
  await run(first);
  const history = await t.run(ctx => ctx.db.query("events").collect());
  expect(history.filter(event => event.type === "settlement").map(event => event.pipeId)).toEqual([pipeId, expiring]);
});

it("runs a weekly rule mid-month without creating a report for an account opened after the cutoff", async () => {
  const now = first + 14 * day;
  const { t, pipeId, run } = await setup(first + day, now);
  await run(now);
  expect(await t.run(ctx => ctx.db.query("monthlySpendingStats").collect())).toEqual([]);
  expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({ cronNextDate: now + 7 * day });
});

it.each(["cron", "self_destruct"] as const)("retries an unfinished capture before a later day's %s", async rule => {
  const { t, userId, pipeId, run } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch("pipes", pipeId, { rule });
    await insertFinancialOperation(ctx, {
      userId, occurredAt: december, title: "coffee", value: -202, structure: { type: "expense", from: pipeId },
    });
  });
  // An interrupted first-day job left no immutable summary for this existing user.
  await run(first + day);
  expect(await t.run(ctx => ctx.db.query("monthlySpendingStats").unique())).toMatchObject({
    periodStart: december, offenders: [{ pipeId, capacityCents: 100 }],
  });
  const pipe = await t.run(ctx => ctx.db.get("pipes", pipeId));
  if (rule === "cron") expect(pipe?.cronNextDate).toBe(first + 7 * day);
  else expect(pipe).toBeNull();
});

it("continues across account pages and releases rules for users with no spending events", async () => {
  const { t, run } = await setup();
  const last = await t.run(async ctx => {
    let lastId;
    for (let i = 0; i < 50; i++) {
      lastId = await ctx.db.insert("users", { username: 'owner-' + i, email: i + '@example.com', password: "hash" });
    }
    const parentId = await ctx.db.insert("pipes", {
      userId: lastId!, name: "Main", icon: "wallet", capacity: 0, spent: 0, fed: 0, priority: 0,
    });
    return ctx.db.insert("pipes", {
      userId: lastId!, parentId, name: "Weekly", icon: "wallet", capacity: 0, spent: 0, fed: 0, priority: 0,
      rule: "cron", cronInterval: { interval: 7, unit: "days" }, cronNextDate: first,
    });
  });
  await run(first);
  const reports = await t.run(ctx => ctx.db.query("monthlySpendingStats").collect());
  expect(new Set(reports.map(report => report.userId)).size).toBe(51);
  expect(await t.run(ctx => ctx.db.get("pipes", last))).toMatchObject({ cronNextDate: first + 7 * day });
});

it("settles a ready account while another account still needs its report", async () => {
  const { t, pipeId } = await setup();
  const ready = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "bob", email: "bob@example.com", password: "hash" });
    const base = { userId, icon: "wallet", capacity: 0, spent: 0, fed: 0, priority: 0 };
    const parentId = await ctx.db.insert("pipes", { ...base, name: "Main" });
    const id = await ctx.db.insert("pipes", {
      ...base, parentId, name: "Weekly", rule: "cron", cronInterval: { interval: 7, unit: "days" }, cronNextDate: first,
    });
    return { id, userId };
  });
  await t.mutation(internal.monthlySpendingStats.captureUserEventMonth, {
    userId: ready.userId, periodStart: december, periodEnd: Date.UTC(2027, 0, 1),
  });
  await t.mutation(internal.pipes.runDueCronRules, { now: first + day });
  expect(await t.run(ctx => ctx.db.get("pipes", ready.id))).toMatchObject({ cronNextDate: first + 7 * day });
  expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({ cronNextDate: first });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({ cronNextDate: first + 7 * day });
});

it("does not give a new account a prior-month report if the first-day traversal reaches it late", async () => {
  const { t, run } = await setup(first + 1, first + 7 * day);
  await run(first);
  expect(await t.run(ctx => ctx.db.query("monthlySpendingStats").collect())).toEqual([]);
});
