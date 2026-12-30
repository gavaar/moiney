// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { preservedPipeScope } from "../../domain/pipes/preservedScope";
import { monthlyFundingForScope } from "../../domain/statistics/monthlyFunding";
import { monthlySpendingForScope } from "../../domain/statistics/monthlySpending";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

afterEach(() => vi.useRealTimers());

it.each([
  { fundingMode: "manual", siblingFed: 4_000, parentFed: 8_000, transfer: -2_000 },
  { fundingMode: "automatic", siblingFed: 6_000, parentFed: 6_000, transfer: -4_000 },
] as const)(
  "keeps an expired child's spending through month-end with $fundingMode sibling funding",
  async ({ fundingMode, siblingFed, parentFed, transfer }) => {
    vi.useFakeTimers();
    const periodStart = Date.UTC(2026, 11, 1);
    const date = Date.UTC(2026, 11, 15, 12);
    const deadline = Date.UTC(2026, 11, 20, 5);
    const monthEnd = Date.UTC(2027, 0, 1, 5);
    vi.setSystemTime(date);
    const t = convexTest(schema, modules);
    const userId = await t.run(ctx => ctx.db.insert("users", {
      username: "alice", email: "alice@example.com", password: "hash",
    }));
    const auth = t.withIdentity({ subject: userId });
    const runDay = async (now: number) => {
      vi.setSystemTime(now);
      await t.mutation(internal.pipes.runDailyAccounting, { now });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    };

    const root = await auth.mutation(api.pipes.addFeed, { name: "Main", icon: "wallet" });
    await auth.mutation(api.financialOperations.create, { to: root, title: "Income", value: 20_000, date });
    const parent = await auth.mutation(api.pipes.addPipe, {
      parentId: root, name: "Travel", icon: "airplane", priority: 1, capacity: 14_000,
    });
    const sibling = await auth.mutation(api.pipes.addPipe, {
      parentId: parent, name: "Meals", icon: "food", priority: 1, capacity: 6_000, fundingMode,
    });
    const trip = await auth.mutation(api.pipes.addPipe, {
      parentId: parent,
      name: "Hotel",
      icon: "home",
      priority: 2,
      capacity: 8_000,
      ruleConfig: { rule: "self_destruct", starting: deadline },
    });
    await auth.mutation(api.pipes.allocateFunding, { from: root, to: sibling, amountCents: 4_000 });
    await auth.mutation(api.pipes.allocateFunding, { from: root, to: trip, amountCents: 8_000 });
    const expense = (from: typeof root, title: string, value: number) =>
      auth.mutation(api.financialOperations.create, { from, title, value, date });
    await expense(sibling, "Dinner", -1_500);
    await expense(sibling, "Refund", 500);
    await expense(trip, "Room", -10_000);

    const before = await auth.query(api.pipes.getPipes, {});
    expect(before.find(pipe => pipe._id === parent)).toMatchObject({ capacity: 14_000, fed: 12_000, spent: 11_000 });
    await runDay(deadline);
    const remaining = await auth.query(api.pipes.getPipes, {});
    expect(remaining.some(pipe => pipe._id === trip)).toBe(false);
    expect(remaining.find(pipe => pipe._id === parent)).toMatchObject({ capacity: 6_000, fed: 12_000, spent: 11_000 });
    expect(remaining.find(pipe => pipe._id === sibling)).toMatchObject({ fed: siblingFed, spent: 1_000 });
    const history = await auth.query(api.events.latest, { pipeId: trip });
    expect(history.filter(event => event.type === "transaction")).toMatchObject([{ value: -10_000 }]);

    const archived = await auth.query(api.events.deletedPipes, {});
    const scope = preservedPipeScope([parent, sibling], archived.events);
    const live = await auth.query(api.monthlySpendingStats.eventMonthPage, {
      periodStart, paginationOpts: { cursor: null, numItems: 100 },
    });
    expect(live.isDone).toBe(true);
    expect(monthlySpendingForScope(live.page[0].pipeSpending, scope).netSpendingCents).toBe(11_000);
    expect(monthlyFundingForScope(live.page[0].funding, scope)).toEqual({
      receivedCents: 12_000, releasedCents: 0, netCents: 12_000,
    });

    await runDay(monthEnd);
    await runDay(monthEnd);
    const settled = await auth.query(api.pipes.getPipes, {});
    expect(settled.find(pipe => pipe._id === root)).toMatchObject({ fed: 10_000, spent: 1_000 });
    expect(settled.find(pipe => pipe._id === parent)).toMatchObject({ fed: siblingFed, spent: 1_000 });
    const events = await auth.query(api.events.latest, { pipeId: parent });
    expect(events.filter(event => event.type === "settlement")).toMatchObject([
      {
        before: { capacity: 0, fed: parentFed, spent: 10_000 },
        parentTransfer: { pipeId: root, amountCents: transfer },
      },
    ]);
    expect(await auth.query(api.monthlySpendingStats.getMine, { periodStart })).toMatchObject({
      totalIncomeCents: 20_000,
      grossSpendingCents: 11_500,
      refundCents: 500,
      spendingTransactionCount: 2,
      refundTransactionCount: 1,
      volumeCents: 9_000,
      offenders: [],
    });
  },
);
