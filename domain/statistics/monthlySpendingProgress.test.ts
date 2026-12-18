import { expect, it } from "vitest";
import { monthlySpendingProgress } from "./monthlySpendingProgress";

it.each([
  { date: "2026-02-01T00:00:00Z", spent: 100, days: 1, average: 100, projected: 2800 },
  { date: "2024-02-01T00:00:00Z", spent: 100, days: 1, average: 100, projected: 2900 },
  { date: "2024-02-29T23:59:59Z", spent: 290, days: 29, average: 10, projected: 290 },
  { date: "2026-04-15T12:00:00Z", spent: 150, days: 15, average: 10, projected: 300 },
  { date: "2026-07-21T00:30:00+02:00", spent: 1, days: 20, average: 0.05, projected: 2 },
  { date: "2026-07-20T12:00:00Z", spent: -20000, days: 20, average: -1000, projected: -31000 },
  { date: "2026-07-20T12:00:00Z", spent: 0, days: 20, average: 0, projected: 0 },
])("projects $spent cents at $date using inclusive UTC days and final-cent rounding", ({ date, spent, days, average, projected }) => {
  expect(monthlySpendingProgress(0, spent, Date.parse(date)).pace).toEqual({
    elapsedDays: days,
    dailyAverageCents: average,
    projectedCents: projected,
  });
});

it("retains fractional cents when calculating the day of recovery", () => {
  const result = monthlySpendingProgress(10, 1, Date.UTC(2026, 5, 1)).target;
  expect(result.dailyTarget).toBeCloseTo(1 / 3);
  expect(result.targetToDate).toBeCloseTo(1 / 3);
  expect(result.difference).toBeCloseTo(-2 / 3);
  expect(result.recovery).toEqual({ status: "recovering", days: 3 });
});

it("does not round a fractional deficit away when deciding availability", () => {
  expect(monthlySpendingProgress(10, 1, Date.UTC(2026, 5, 2)).target.recovery)
    .toEqual({ status: "recovering", days: 2 });
});

it.each([
  { capacity: -30000, spent: -10000, difference: -5000 },
  { capacity: -30000, spent: -15000, difference: 0 },
  { capacity: -30000, spent: -20000, difference: 5000 },
  { capacity: 0, spent: 100, difference: -100 },
])("compares net spending of $spent to signed capacity $capacity without allowance guidance", ({
  capacity, spent, difference,
}) => {
  const result = monthlySpendingProgress(capacity, spent, Date.UTC(2026, 5, 15)).target;
  expect(result).toEqual({
    capacityCents: capacity,
    spentCents: spent,
    dailyTarget: capacity / 30,
    targetToDate: capacity / 2,
    difference,
    recovery: null,
  });
});
