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
    });
    const updated = pipeAllowance({ ...pipe, fed: sign * 45000 }, dayTen);
    expect(updated?.target).toMatchObject({
      dailyTargetCents: sign * 1500,
      targetToDateCents: sign * 15000,
      accumulatedAllowanceCents: sign * 2500,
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
      rule: "cron", createdAt: Date.UTC(2026, 4, 1), cronNextDate: Date.UTC(2026, 6, 1, 5),
      fed: 22000, spent: 4500, pendingFedAdjustment: 1000,
    } as const;
    const context = { hasChildren: true, now: Date.UTC(2026, 5, 10) };
    const loading = pipeAllowance(parent, context);
    expect(loading?.dailyAllowanceCents).toBe(17500 / 21);
    expect(loading?.target).toBeUndefined();

    const monthly = { netSpendingCents: 12500, externallyPaidCents: 1000 };
    const ready = pipeAllowance(parent, { ...context, monthly });
    expect(ready?.dailyAllowanceCents).toBe(loading?.dailyAllowanceCents);
    expect(ready?.target).toMatchObject({ budgetCents: 30000, spentCents: 12500, accumulatedAllowanceCents: -2500 });
  });

  it("keeps daily guidance but marks progress unavailable for an unknown start", () => {
    const pipe = { ...trip, balancePeriodStart: undefined, fed: -2100, spent: 0 };
    expect(pipeAllowance(pipe, dayTen)).toMatchObject({ dailyAllowanceCents: -100, target: null });
    expect(pipeAllowance({ ...pipe, cronNextDate: undefined }, dayTen)).toBeNull();
  });

  it("stops daily guidance on the due date and retains the full accrued amount", () => {
    const pipe = { ...trip, fed: 30000, spent: 12500 };
    const lastDay = pipeAllowance(pipe, { hasChildren: false, now: Date.UTC(2026, 1, 18, 23, 59) });
    expect(lastDay?.dailyAllowanceCents).toBe(17500);
    const due = pipeAllowance(pipe, { hasChildren: false, now: Date.UTC(2026, 1, 19) });
    expect(due?.dailyAllowanceCents).toBeNull();
    expect(due?.target).toMatchObject({ targetToDateCents: 30000, accumulatedAllowanceCents: 17500 });
  });

  it.each([1, -1])("retains a fractional cent of progress even against a large aggregate budget (%i)", sign => {
    const pipe = { createdAt: Date.UTC(2026, 5, 28), fed: sign * Number.MAX_SAFE_INTEGER, spent: sign * 6004799503160660 };
    const result = pipeAllowance(pipe, {
      now: Date.UTC(2026, 5, 29), hasChildren: true,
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
});
