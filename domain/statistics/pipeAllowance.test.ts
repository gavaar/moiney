import { describe, expect, it } from "vitest";
import { pipeAllowance } from "./pipeAllowance";

const trip = {
  rule: "self_destruct",
  balancePeriodStart: Date.UTC(2026, 0, 20, 12),
  cronNextDate: Date.UTC(2026, 1, 19, 5),
} as const;
const dayTen = { hasChildren: false, now: Date.UTC(2026, 0, 29, 12) };

describe("pipe allowance", () => {
  it.each([1, -1])("distributes the signed balance over the 21 remaining days, including today (%i)", sign => {
    const pipe = { ...trip, fed: sign * 30000, spent: sign * 12500, pendingFedAdjustment: sign * 5000 };
    expect(pipeAllowance(pipe, dayTen)).toMatchObject({
      currentBalanceCents: sign * 17500,
      dailyAllowanceCents: sign * 17500 / 21,
    });
  });

  it.each([1, -1])("recalculates the full period target after a funding change (%i)", sign => {
    const pipe = { ...trip, fed: sign * 30000, spent: sign * 12500 };
    expect(pipeAllowance(pipe, dayTen)?.target).toEqual({
      budgetCents: sign * 30000,
      spentCents: sign * 12500,
      dailyTargetCents: sign * 1000,
      targetToDateCents: sign * 10000,
      accumulatedAllowanceCents: sign * -2500,
      recovery: sign > 0 ? { status: "recovering", days: 3 } : null,
    });
    const updated = pipeAllowance({ ...pipe, fed: sign * 45000 }, dayTen);
    expect(updated?.target).toMatchObject({
      dailyTargetCents: sign * 1500,
      targetToDateCents: sign * 15000,
      accumulatedAllowanceCents: sign * 2500,
      recovery: sign > 0 ? { status: "available" } : null,
    });
    expect(updated?.dailyAllowanceCents).toBe(sign * 32500 / 21);
  });

  it.each([
    { spent: 0, daily: 0, accumulated: 0 },
    { spent: 210, daily: -10, accumulated: -210 },
    { spent: -210, daily: 10, accumulated: 210 },
  ])("keeps a zero target for an unfunded pipe with $spent spent", ({ spent, daily, accumulated }) => {
    const result = pipeAllowance({ ...trip, fed: 0, spent }, dayTen);
    expect(result?.dailyAllowanceCents).toBe(daily);
    expect(result?.target).toMatchObject({ dailyTargetCents: 0, accumulatedAllowanceCents: accumulated });
  });

  it("uses a parent's complete monthly totals for progress while daily guidance stays live", () => {
    const parent = {
      rule: "cron",
      createdAt: Date.UTC(2026, 4, 1),
      cronNextDate: Date.UTC(2026, 6, 1, 5),
      fed: 22000,
      spent: 4500,
      pendingFedAdjustment: 1000,
    } as const;
    const context = { hasChildren: true, now: Date.UTC(2026, 5, 10) };
    const loading = pipeAllowance(parent, context);
    expect(loading?.dailyAllowanceCents).toBe(17500 / 21);
    expect(loading?.target).toBeUndefined();
    expect(loading?.pace).toBeUndefined();

    const monthly = { netSpendingCents: 12500, externallyPaidCents: 1000 };
    const ready = pipeAllowance(parent, { ...context, monthly });
    expect(ready?.dailyAllowanceCents).toBe(loading?.dailyAllowanceCents);
    expect(ready?.pace).toEqual({ elapsedDays: 10, dailyAverageCents: 1250, projectedCents: 37500 });
    expect(ready?.target).toMatchObject({ budgetCents: 30000, spentCents: 12500, accumulatedAllowanceCents: -2500 });
    expect(ready?.target?.recovery).toEqual({ status: "recovering", days: 3 });
  });

  it("keeps daily guidance but marks progress unavailable for an unknown start", () => {
    const pipe = { ...trip, balancePeriodStart: undefined, fed: -2100, spent: 0 };
    expect(pipeAllowance(pipe, dayTen)).toMatchObject({ dailyAllowanceCents: -100, target: null, pace: null });
    expect(pipeAllowance({ ...pipe, cronNextDate: undefined }, dayTen)).toBeNull();
  });

  it("stops daily guidance on the due date and retains the full accrued amount", () => {
    const pipe = { ...trip, fed: 30000, spent: 12500 };
    const lastDay = pipeAllowance(pipe, { hasChildren: false, now: Date.UTC(2026, 1, 18, 23, 59) });
    expect(lastDay?.dailyAllowanceCents).toBe(17500);
    const due = pipeAllowance(pipe, { hasChildren: false, now: Date.UTC(2026, 1, 19) });
    expect(due?.dailyAllowanceCents).toBeNull();
    expect(due?.pace?.projectedCents).toBe(12500);
    expect(due?.target).toMatchObject({ targetToDateCents: 30000, accumulatedAllowanceCents: 17500 });
  });

  it.each([1, -1])("retains a fractional cent of progress even against a large aggregate budget (%i)", sign => {
    const pipe = { createdAt: Date.UTC(2026, 5, 28), fed: sign * Number.MAX_SAFE_INTEGER, spent: sign * 6004799503160660 };
    const result = pipeAllowance(pipe, {
      now: Date.UTC(2026, 5, 29),
      hasChildren: true,
      monthly: { netSpendingCents: pipe.spent, externallyPaidCents: 0 },
    });
    // Two thirds of the budget exceeds the whole-cent spending magnitude by exactly 2/3 cent.
    expect(result?.target?.accumulatedAllowanceCents).toBeCloseTo(sign * 2 / 3);
  });

  it("preserves fractional daily rates without accumulating daily rounding errors", () => {
    const result = pipeAllowance({ ...trip, fed: 10, spent: 4 }, dayTen);
    expect(result?.target?.dailyTargetCents).toBeCloseTo(1 / 3);
    expect(result?.target?.targetToDateCents).toBeCloseTo(10 / 3);
    expect(result?.target?.accumulatedAllowanceCents).toBeCloseTo(-2 / 3);
    expect(result?.target?.recovery).toEqual({ status: "recovering", days: 3 });
    expect(result?.dailyAllowanceCents).toBeCloseTo(6 / 21);
  });

  it.each([1, -1])("rejects accumulated amounts outside the safe cent range (%i)", sign => {
    const pipe = { createdAt: Date.UTC(2026, 5, 1), fed: sign * Number.MAX_SAFE_INTEGER, spent: 0 };
    const monthly = { netSpendingCents: -sign, externallyPaidCents: -sign };
    expect(() => pipeAllowance(pipe, { hasChildren: true, now: Date.UTC(2026, 5, 30), monthly })).toThrow("safe integer");
  });

  it("rejects a fractional target that pushes accumulated progress past the safe cent range", () => {
    const pipe = { createdAt: Date.UTC(2026, 5, 28), fed: Number.MAX_SAFE_INTEGER, spent: 0 };
    const monthly = { netSpendingCents: -Number.MAX_SAFE_INTEGER, externallyPaidCents: -1 };
    expect(() => pipeAllowance(pipe, { hasChildren: true, now: Date.UTC(2026, 5, 29), monthly })).toThrow("safe integer");
  });

  it.each([
    { spent: 12500, days: 3 },
    { spent: 12000, days: 3 },
    { spent: 11999, days: 2 },
    { spent: 29999, days: 20 },
  ])("recovers from $spent spent on day ten in $days days of the trip", ({ spent, days }) => {
    const result = pipeAllowance({ ...trip, fed: 30000, spent }, dayTen);
    expect(result?.target?.recovery).toEqual({ status: "recovering", days });
  });

  it.each([
    { fed: 30000, spent: 10000, recovery: { status: "available" } },
    { fed: 30000, spent: -100, recovery: { status: "available" } },
    { fed: 30000, spent: 30000, recovery: { status: "exhausted" } },
    { fed: 30000, spent: 31000, recovery: { status: "exhausted" } },
    { fed: 0, spent: 100, recovery: null },
    { fed: -30000, spent: -5000, recovery: null },
  ])("reports recovery for a budget of $fed and spending of $spent", ({ fed, spent, recovery }) => {
    expect(pipeAllowance({ ...trip, fed, spent }, dayTen)?.target?.recovery).toEqual(recovery);
  });

  it.each([
    { date: "2026-02-01T00:00:00Z", spent: 100, days: 1, average: 100, projected: 2800 },
    { date: "2024-02-01T00:00:00Z", spent: 100, days: 1, average: 100, projected: 2900 },
    { date: "2024-02-29T23:59:59Z", spent: 290, days: 29, average: 10, projected: 290 },
    { date: "2026-04-15T12:00:00Z", spent: 150, days: 15, average: 10, projected: 300 },
    { date: "2026-07-21T00:30:00+02:00", spent: 1, days: 20, average: 0.05, projected: 2 },
    { date: "2026-07-20T12:00:00Z", spent: -20000, days: 20, average: -1000, projected: -31000 },
    { date: "2026-07-20T12:00:00Z", spent: 0, days: 20, average: 0, projected: 0 },
  ])("projects $spent cents at $date using inclusive UTC days and final-cent rounding", ({ date, spent, days, average, projected }) => {
    const result = pipeAllowance({ createdAt: 0, fed: 0, spent }, {
      hasChildren: false,
      now: Date.parse(date),
      monthly: { netSpendingCents: spent, externallyPaidCents: 0 },
    });
    expect(result?.pace).toEqual({
      elapsedDays: days,
      dailyAverageCents: average,
      projectedCents: projected,
    });
  });

  it.each([1, -1])("projects signed spending across the entire trip from its unrounded daily average (%i)", sign => {
    const pipe = { ...trip, fed: sign * 30000, spent: sign * 1001 };
    const result = pipeAllowance(pipe, {
      hasChildren: false, now: Date.UTC(2026, 1, 4), monthly: { netSpendingCents: 500, externallyPaidCents: 0 },
    });
    expect(result?.pace).toEqual({
      elapsedDays: 16,
      dailyAverageCents: sign * 1001 / 16,
      projectedCents: sign * 1877,
    });
  });

  it.each([1, -1])("rounds a half-cent projection away from zero for either sign (%i)", sign => {
    const pipe = { ...trip, fed: 0, spent: sign };
    const result = pipeAllowance(pipe, { hasChildren: false, now: Date.UTC(2026, 0, 23) });
    expect(result?.pace).toEqual({ elapsedDays: 4, dailyAverageCents: sign / 4, projectedCents: sign * 8 });
  });

  it.each([1, -1])("withholds only an out-of-range projection and keeps exact final spending (%i)", sign => {
    const amount = sign * Number.MAX_SAFE_INTEGER;
    const pipe = { ...trip, fed: amount, spent: amount, cronNextDate: Date.UTC(2026, 0, 25, 5) };
    const first = pipeAllowance(pipe, { hasChildren: false, now: Date.UTC(2026, 0, 20, 12) });
    expect(first?.pace).toEqual({ elapsedDays: 1, dailyAverageCents: amount, projectedCents: null });
    expect(first?.dailyAllowanceCents).toBe(0);
    expect(pipeAllowance(pipe, dayTen)?.pace?.projectedCents).toBe(amount);
  });
});
