import { expect, it } from "vitest";
import { remainingCapacity } from "./remainingCapacity";

it.each([
  { fed: -30000, spent: 5000, debt: 35000, remaining: 65000 },
  { fed: -30000, spent: -5000, debt: 25000, remaining: 75000 },
  { fed: 2000, spent: 3000, debt: 1000, remaining: 99000 },
  { fed: 5000, spent: 0, debt: 0, remaining: 100000 },
  { fed: -100000, spent: 0, debt: 100000, remaining: 0 },
  { fed: -100000, spent: 1, debt: 100001, remaining: -1 },
])("tracks debt of $debt against a 1000.00 borrowing limit", ({ fed, spent, debt, remaining }) => {
  expect(remainingCapacity({ capacity: -100000, fed, spent })).toEqual({
    kind: "loan", limitCents: 100000, debtCents: debt, remainingCents: remaining,
  });
});

it("uses tracked spending for a positive capacity and has no statistic at zero", () => {
  const balances = { fed: 2000, spent: 12500 };
  expect(remainingCapacity({ ...balances, capacity: 10000 })).toEqual({ kind: "budget", remainingCents: -2500 });
  expect(remainingCapacity({ ...balances, capacity: 0 })).toBeNull();
});
