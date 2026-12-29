import { describe, expect, it } from "vitest";
import {
  calculatePipeSettlement,
  computePipeTree,
  ownPipeSpending,
  recalculatePipes,
  shouldTriggerPipeRule,
  splitEvenly,
} from "./pipes";

describe("calculatePipeSettlement", () => {
  it.each([
    { fed: 100, spent: 80, pendingFedAdjustment: 5, balance: 25 },
    { fed: 100, spent: 120, pendingFedAdjustment: -5, balance: -25 },
    { fed: 0, spent: -1, pendingFedAdjustment: 0, balance: 1 },
    { fed: -10, spent: -10, pendingFedAdjustment: 0, balance: 0 },
  ])("returns $balance cents to the immediate parent on a zero-capacity reset", ({
    fed, spent, pendingFedAdjustment, balance,
  }) => {
    const { patch, parentTransfer } = calculatePipeSettlement(
      { parentId: "parent", capacity: 0, fed, spent, pendingFedAdjustment },
      { now: 0 },
    );
    expect(patch).toEqual({ fed: 0, spent: 0, pendingFedAdjustment: 0, balancePeriodStart: 0 });
    expect(parentTransfer).toEqual(balance === 0 ? undefined : { parentId: "parent", fedDelta: balance });
    expect(patch.fed + (parentTransfer?.fedDelta ?? 0)).toBe(fed + pendingFedAdjustment - spent);
  });

  it.each([
    { capacity: 100, balance: -20, retained: 0 },
    { capacity: 100, balance: 0, retained: 0 },
    { capacity: 100, balance: 80, retained: 80 },
    { capacity: 100, balance: 100, retained: 100 },
    { capacity: 100, balance: 120, retained: 100 },
    { capacity: -100, balance: -120, retained: -100 },
    { capacity: -100, balance: -100, retained: -100 },
    { capacity: -100, balance: -80, retained: -80 },
    { capacity: -100, balance: 0, retained: 0 },
    { capacity: -100, balance: 20, retained: 0 },
  ])("retains $retained of $balance at capacity $capacity for every ordinary rule", ({ capacity, balance, retained }) => {
    for (const rule of [undefined, "cron", "instant_settlement", "spend_overflow"] as const) {
      const { patch, parentTransfer } = calculatePipeSettlement(
        { parentId: "parent", capacity, fed: balance + 15, spent: 20, pendingFedAdjustment: 5, rule },
        { now: 0 },
      );
      expect(patch).toStrictEqual({ fed: retained, spent: 0, pendingFedAdjustment: 0, balancePeriodStart: 0 });
      expect(parentTransfer).toEqual(balance === retained ? undefined : { parentId: "parent", fedDelta: balance - retained });
    }
  });

  it.each([
    { capacity: 100, fed: 90, spent: 110, capUpdateValue: 0, occurrences: 1, updated: -10, retained: -10 },
    { capacity: 200, fed: 300, spent: 50, capUpdateValue: 100, occurrences: 1, updated: 250, retained: 250 },
    { capacity: 100, fed: 250, spent: 50, capUpdateValue: 40, occurrences: 3, updated: 170, retained: 170 },
    { capacity: -100, fed: -150, spent: -30, capUpdateValue: -10, occurrences: 2, updated: -90, retained: -90 },
  ])("uses updated capacity $updated to split funding after $occurrences credits", ({
    capacity, fed, spent, capUpdateValue, occurrences, updated, retained,
  }) => {
    const { patch, parentTransfer } = calculatePipeSettlement(
      { parentId: "parent", capacity, fed, spent, capUpdateValue, rule: "cron" }, { now: 0, occurrences },
    );
    expect(patch).toStrictEqual({ fed: retained, spent: 0, capacity: updated, balancePeriodStart: 0 });
    const fedDelta = fed - spent - retained;
    expect(parentTransfer).toEqual(fedDelta === 0 ? undefined : { parentId: "parent", fedDelta });
  });

  it.each([-100, 0, 100])("keeps every signed balance on a root with capacity %s", capacity => {
    for (const balance of [-150, 150]) {
      expect(calculatePipeSettlement({ capacity, fed: balance + 10, spent: 10 }, { now: 0 })).toEqual({
        patch: { fed: balance, spent: 0 }, parentTransfer: undefined,
      });
    }
  });

  it("rejects settling a self-destructing pipe before deletion can inherit its amounts", () => {
    expect(() => calculatePipeSettlement(
      { parentId: "parent", capacity: 80, fed: 80, spent: 100, rule: "self_destruct" },
      { now: 0 },
    )).toThrow("Self-destruct");
  });

  it("rejects a balance outside the safe whole-cent range", () => {
    expect(() => calculatePipeSettlement(
      { parentId: "parent", capacity: 0, fed: Number.MAX_SAFE_INTEGER, spent: -1 },
      { now: 0 },
    )).toThrow("safe integer");
  });

  it("rejects a fractional capacity before it can split whole cents between pipes", () => {
    expect(() => calculatePipeSettlement(
      { parentId: "parent", capacity: 0.5, fed: 1, spent: 0, rule: "instant_settlement" },
      { now: 0 },
    )).toThrow("safe integer");
  });

  it("rejects fractional funding and adjustments even when they add up to whole cents", () => {
    expect(() => calculatePipeSettlement(
      { parentId: "parent", capacity: 100, fed: 1.5, pendingFedAdjustment: 0.5, spent: 0 },
      { now: 0 },
    )).toThrow("safe integer");
  });

  it("rejects a capacity calculation that loses a cent before applying the credit", () => {
    expect(() => calculatePipeSettlement(
      { parentId: "parent", capacity: Number.MAX_SAFE_INTEGER, fed: 0, spent: -2, capUpdateValue: -2 },
      { now: 0 },
    )).toThrow("safe integer");
  });

  it.each([
    { execution: "manual", options: {}, expectedCapacity: 810 },
    { execution: "three occurrences overdue", options: { occurrences: 3 }, expectedCapacity: 830 },
  ])("settles spending once and applies the configured cron credit ($execution)", ({ options, expectedCapacity }) => {
    expect(
      calculatePipeSettlement(
        {
          parentId: "parent",
          fed: 500,
          spent: 200,
          pendingFedAdjustment: 25,
          capacity: 1000,
          capUpdateValue: 10,
          rule: "cron",
          cronInterval: { interval: 1, unit: "days" },
          cronNextDate: Date.UTC(2026, 5, 13, 5),
        },
        {
          now: Date.UTC(2026, 5, 15, 13),
          ...options,
        },
      ),
    ).toEqual({
      parentTransfer: undefined,
      patch: {
        fed: 325,
        spent: 0,
        pendingFedAdjustment: 0,
        capacity: expectedCapacity,
        balancePeriodStart: Date.UTC(2026, 5, 15, 13),
        cronNextDate: Date.UTC(2026, 5, 16, 5),
      },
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
  it.each([
    { capacity: 200, fed: 20 },
    { capacity: 0, fed: 150 },
    { capacity: -100, fed: 0 },
    { capacity: -100, fed: -130 },
  ])("excludes a manual branch with capacity $capacity and funding $fed from both directions", ({ capacity, fed }) => {
    const pipes = [
      { _id: "root", priority: 0, fed: 100 },
      { _id: "group", parentId: "root", priority: 0, fundingMode: "automatic", capacity: 40 },
      { _id: "manual", parentId: "group", priority: 0, fundingMode: "manual", capacity, fed },
      { _id: "legacy", parentId: "root", priority: 1, capacity: 100 },
    ] as const;
    expect(recalculatePipes(pipes)).toEqual([
      { _id: "root", fed: 0 },
      { _id: "group", fed: 40 },
      { _id: "manual", fed },
      { _id: "legacy", fed: 60 },
    ]);
    expect(computePipeTree(pipes).get("root")).toMatchObject({ capacity: 140 + capacity, fed: 100 + fed });
  });

  it.each([
    { fed: 130, first: 40, last: 60, retained: 30 },
    { fed: 50, first: 40, last: 10, retained: 0 },
    { fed: -30, first: 0, last: -30, retained: 0 },
  ])("redistributes $fed cents by priority only inside the manual branch", ({ fed, first, last, retained }) => {
    const pipes = [
      { _id: "first", parentId: "group", priority: 1, capacity: 40, fundingMode: "automatic" },
      { _id: "root", priority: 0, fed: -20 },
      { _id: "group", parentId: "root", priority: 10, fundingMode: "manual", fed },
      { _id: "last", parentId: "group", priority: 2, capacity: 60 },
      { _id: "other", parentId: "root", priority: 0, capacity: 100 },
      { _id: "nested", parentId: "group", priority: 0, fundingMode: "manual", capacity: 100, fed: 5 },
    ] as const;
    const result = recalculatePipes(pipes);
    expect(result).toEqual([
      { _id: "first", fed: first },
      { _id: "root", fed: 0 },
      { _id: "group", fed: retained },
      { _id: "last", fed: last },
      { _id: "other", fed: -20 },
      { _id: "nested", fed: 5 },
    ]);
    expect(result.reduce((sum, pipe) => sum + pipe.fed, 0)).toBe(fed - 20 + 5);
    const balances = new Map(result.map(pipe => [pipe._id, pipe.fed]));
    expect(recalculatePipes(pipes.map(pipe => ({ ...pipe, fed: balances.get(pipe._id) })))).toEqual(result);
  });

  it("draws automatic credit locally without opening a manual loan or sending funds to the root", () => {
    expect(recalculatePipes([
      { _id: "root", priority: 0 },
      { _id: "group", parentId: "root", priority: 1, fundingMode: "manual" },
      { _id: "credit", parentId: "group", priority: 1, fundingMode: "automatic", capacity: -100 },
      { _id: "loan", parentId: "group", priority: 1, fundingMode: "manual", capacity: -200 },
    ])).toEqual([
      { _id: "root", fed: 0 },
      { _id: "group", fed: 100 },
      { _id: "credit", fed: -100 },
      { _id: "loan", fed: 0 },
    ]);
  });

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

describe("ownPipeSpending", () => {
  it.each([
    { total: 18000, children: [5000, 3000], own: 10000 },
    { total: 0, children: [5000, -3000], own: -2000 },
    { total: -100, children: [-300, 200], own: 0 },
    { total: -100, children: [], own: -100 },
  ])("separates signed child totals from $total cents", ({ total, children, own }) => {
    expect(ownPipeSpending(total, children.map(spent => ({ spent })))).toBe(own);
  });
});
