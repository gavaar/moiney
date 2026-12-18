import { describe, expect, it } from "vitest";
import {
  calculatePipeRulePatch,
  computePipeTree,
  recalculatePipes,
  shouldTriggerPipeRule,
  splitEvenly,
} from "./pipes";

describe("calculatePipeRulePatch", () => {
  it("calculates a cron settlement without database access", () => {
    expect(
      calculatePipeRulePatch(
        {
          fed: 500,
          spent: 200,
          pendingFedAdjustment: 25,
          capacity: 1000,
          capUpdateValue: 10,
          rule: "cron",
          cronInterval: { interval: 1, unit: "days" },
          cronNextDate: Date.UTC(2026, 5, 15, 12),
        },
        {
          now: Date.UTC(2026, 5, 15, 13),
          capUpdateValue: 30,
        },
      ),
    ).toEqual({
      fed: 325,
      spent: 0,
      pendingFedAdjustment: 0,
      capacity: 830,
      cronNextDate: Date.UTC(2026, 5, 16, 5),
    });
  });
});

describe("shouldTriggerPipeRule", () => {
  it.each([
    ["instant_settlement", -30, 70, 100],
    ["instant_settlement", 30, 130, 100],
  ] as const)("triggers instant settlement whenever spent changes", (rule, spentDelta, spent, capacity) => {
    expect(shouldTriggerPipeRule(rule, spentDelta, spent, capacity)).toBe(true);
  });

  it("does not trigger overflow when spending shrinks", () => {
    expect(shouldTriggerPipeRule("spend_overflow", -30, 70, 100)).toBe(false);
  });

  it("triggers overflow when positive spending reaches capacity", () => {
    expect(shouldTriggerPipeRule("spend_overflow", 30, 130, 100)).toBe(true);
  });

  it.each([
    ["instant_settlement", 0],
    ["spend_overflow", 0],
    ["cron", 0],
  ] as const)("does not trigger a rule when spent does not change", (rule, spentDelta) => {
    expect(shouldTriggerPipeRule(rule, spentDelta, 100, 100)).toBe(false);
  });
});

describe("splitEvenly", () => {
  it("allocates indivisible positive cents deterministically", () => {
    expect(
      splitEvenly(
        [
          { id: "a", capacity: 10, fed: 0 },
          { id: "b", capacity: 10, fed: 0 },
          { id: "c", capacity: 10, fed: 0 },
        ],
        1,
      ),
    ).toEqual([{ childId: "a", amount: 1 }]);
  });

  it("allocates indivisible negative cents without losing the budget", () => {
    expect(
      splitEvenly(
        [
          { id: "a", capacity: 10, fed: 0 },
          { id: "b", capacity: 10, fed: 0 },
        ],
        -3,
      ),
    ).toEqual([
      { childId: "a", amount: -2 },
      { childId: "b", amount: -1 },
    ]);
  });

  it("does not assign a remainder cent beyond a child capacity", () => {
    expect(
      splitEvenly(
        [
          { id: "a", capacity: 2, fed: 0 },
          { id: "b", capacity: 3, fed: 0 },
        ],
        5,
      ),
    ).toEqual([
      { childId: "a", amount: 2 },
      { childId: "b", amount: 3 },
    ]);
  });
});

describe("computePipeTree", () => {
  it("counts signed balances at every level exactly once, regardless of input order", () => {
    const totals = computePipeTree([
      { _id: "loan", parentId: "group", capacity: -100, fed: -80, spent: 5, pendingFedAdjustment: 5 },
      { _id: "root", capacity: 50, fed: 30, spent: -10, pendingFedAdjustment: -2 },
      { _id: "group", parentId: "root", capacity: 20, fed: 10, spent: 100, pendingFedAdjustment: -3 },
      { _id: "budget", parentId: "group", capacity: 200, fed: 150, spent: -20 },
    ]);

    expect(totals.get("group")).toEqual({ capacity: 120, fed: 80, spent: 85, pendingFedAdjustment: 2 });
    expect(totals.get("root")).toEqual({ capacity: 170, fed: 110, spent: 75 });
  });
});

describe("recalculatePipes", () => {
  it("fills children first, then retains the parent's share of subtree capacity", () => {
    const result = recalculatePipes([
      { _id: "root", priority: 0, fed: 151 },
      { _id: "group", parentId: "root", priority: 0, capacity: 50 },
      { _id: "child", parentId: "group", priority: 0, capacity: 100 },
    ]);

    expect(result).toEqual([
      { _id: "root", fed: 1 },
      { _id: "group", fed: 50 },
      { _id: "child", fed: 100 },
    ]);
  });

  it("keeps funding at the root when all capacities default to zero", () => {
    expect(recalculatePipes([
      { _id: "root", priority: 0, fed: 100 },
      { _id: "group", parentId: "root", priority: 0 },
      { _id: "child", parentId: "group", priority: 0 },
    ])).toEqual([
      { _id: "root", fed: 100 },
      { _id: "group", fed: 0 },
      { _id: "child", fed: 0 },
    ]);
  });

  it("allocates parent fed to a child up to its capacity", () => {
    const result = recalculatePipes([
      { _id: "root", parentId: undefined, priority: 0, fed: 1000 },
      { _id: "child", parentId: "root", priority: 0, capacity: 400, fed: 0 },
    ]);

    expect(result).toEqual([
      { _id: "root", fed: 600 },
      { _id: "child", fed: 400 },
    ]);
  });
});
