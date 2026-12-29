import { describe, expect, it } from "vitest";
import { periodBalances } from "./periodBalances";

describe("period balances", () => {
  it.each([
    { fed: 30000, spent: 12500, pendingFedAdjustment: 5000, balance: 17500 },
    { fed: -30000, spent: -12500, pendingFedAdjustment: -5000, balance: -17500 },
    { fed: 0, spent: 500, pendingFedAdjustment: 0, balance: -500 },
  ])("uses a settlement budget of $fed and tracked spending of $spent independently of monthly history", ({
    fed, spent, pendingFedAdjustment, balance,
  }) => {
    const pipe = { fed, spent, pendingFedAdjustment };
    const expected = { currentBalanceCents: balance, totals: { budgetCents: fed, spentCents: spent } };
    expect(periodBalances(pipe, "settlement")).toEqual(expected);
    expect(periodBalances(pipe, "settlement", { netSpendingCents: 400, externallyPaidCents: 100 })).toEqual(expected);
  });

  it.each([
    { fed: 22000, spent: 2000, netSpendingCents: 10000, budget: 30000 },
    { fed: -22000, spent: -2000, netSpendingCents: -10000, budget: -30000 },
    { fed: 5000, spent: 0, netSpendingCents: -5000, budget: 0 },
  ])("restores settled spending to a calendar budget of $budget", ({ fed, spent, netSpendingCents, budget }) => {
    expect(periodBalances({ fed, spent }, "calendar", { netSpendingCents, externallyPaidCents: 0 })).toEqual({
      currentBalanceCents: fed - spent,
      totals: { budgetCents: budget, spentCents: netSpendingCents },
    });
  });

  it("keeps the signed current balance available while waiting for complete calendar spending", () => {
    const pipe = { fed: 1000, spent: 2500 };
    expect(periodBalances(pipe, "calendar")).toStrictEqual({ currentBalanceCents: -1500, totals: undefined });
    expect(periodBalances(pipe, "calendar", { netSpendingCents: 0, externallyPaidCents: 0 })).toEqual({
      currentBalanceCents: -1500,
      totals: { budgetCents: -1500, spentCents: 0 },
    });
  });

  it.each([5000, -5000])("keeps a 300.00 budget before and after settling %i cents paid elsewhere", external => {
    const monthly = { netSpendingCents: external, externallyPaidCents: external };
    const totals = { budgetCents: 30000, spentCents: external };
    const pending = { fed: 30000, spent: external, pendingFedAdjustment: external };
    expect(periodBalances(pending, "calendar", monthly)).toEqual({ currentBalanceCents: 30000 - external, totals });
    expect(periodBalances({ fed: 30000, spent: 0 }, "calendar", monthly)).toEqual({ currentBalanceCents: 30000, totals });
  });

  it("separates a parent's unsettled adjustments from all external payments in this month's history", () => {
    // Of 100 spent, 40 was paid externally and only 10 of that is still pending.
    const parent = { fed: 26000, spent: 3000, pendingFedAdjustment: 1000 };
    const monthly = { netSpendingCents: 10000, externallyPaidCents: 4000 };
    expect(periodBalances(parent, "calendar", monthly)).toEqual({
      currentBalanceCents: 23000,
      totals: { budgetCents: 30000, spentCents: 10000 },
    });
  });

  it.each([1, -1])("rejects unsafe balances and derived budgets in either direction (%i)", sign => {
    const fed = sign * Number.MAX_SAFE_INTEGER;
    expect(() => periodBalances({ fed, spent: -sign }, "settlement")).toThrow("safe integer");
    expect(() => periodBalances({ fed, spent: 0 }, "calendar", {
      netSpendingCents: sign, externallyPaidCents: 0,
    })).toThrow("safe integer");
  });
});
