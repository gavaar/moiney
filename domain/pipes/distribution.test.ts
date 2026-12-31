import { expect, it } from "vitest";
import { planFundingDistribution } from "./allocation";

const root = { _id: "root", priority: 0, capacity: 0, fed: 150, spent: 39, pendingFedAdjustment: 20 };
const first = { ...root, _id: "first", parentId: root._id, fundingMode: "manual", fed: 10, spent: 0, capacity: 20 } as const;
const second = { ...first, _id: "second", priority: 1, capacity: 100, fed: 0 };
const third = { ...second, _id: "third" };

it("distributes only the parent's unspent funding by priority, sharing odd cents without changing modes", () => {
  const pipes = [root, second, first, third];
  const before = structuredClone(pipes);
  const plan = planFundingDistribution(pipes, "root");
  expect(plan).toMatchObject({
    available: 111,
    remaining: 0,
    movements: [
      { from: "root", to: "first", amountCents: 10 },
      { from: "root", to: "second", amountCents: 51 },
      { from: "root", to: "third", amountCents: 50 },
    ],
    changes: [
      { _id: "root", fed: 39 }, { _id: "second", fed: 51 }, { _id: "first", fed: 20 }, { _id: "third", fed: 50 },
    ],
  });
  expect(pipes).toEqual(before);
});

it("opens only the selected parent's links once and passes new funding through automatic descendants", () => {
  const parent = { ...first, capacity: 0, fed: 80, spent: 5 };
  const branch = { ...second, parentId: parent._id, capacity: 0 };
  const automatic = { ...third, fundingMode: "automatic", parentId: parent._id, capacity: 30 } as const;
  const leaf = { ...automatic, _id: "leaf", parentId: branch._id, capacity: 30, fed: 10 };
  const manual = { ...second, _id: "manual", parentId: branch._id };
  const unrelated = { ...automatic, _id: "unrelated", parentId: root._id };
  const plan = planFundingDistribution([root, parent, branch, automatic, leaf, manual, unrelated], parent._id);
  expect(plan).toEqual({
    available: 75,
    remaining: 25,
    movements: [
      { from: "first", to: "second", amountCents: 20 },
      { from: "first", to: "third", amountCents: 30 },
      { from: "second", to: "leaf", amountCents: 20 },
    ],
    changes: [{ _id: "first", fed: 30 }, { _id: "third", fed: 30 }, { _id: "leaf", fed: 30 }],
  });
});

it("never withdraws excess, draws credit or distributes a deficit", () => {
  const loan = { ...second, capacity: -100 };
  const full = { ...first, fed: 30 };
  expect(planFundingDistribution([root, loan, full], "root"))
    .toMatchObject({ remaining: 111, movements: [], changes: [] });
  for (const source of [{ ...root, fed: -10 }, { ...root, spent: 150 }, { ...root, fed: 0, spent: -30 }]) {
    expect(planFundingDistribution([source, first], "root"))
      .toMatchObject({ available: 0, movements: [], changes: [] });
  }
  expect(planFundingDistribution([root, { ...loan, fed: -130 }], "root"))
    .toMatchObject({ remaining: 81, changes: [{ _id: "root", fed: 120 }, { _id: "second", fed: -100 }] });
});

it("rejects a distribution that would round a subtree balance", () => {
  const offset = { ...third, fed: -2, capacity: -2 };
  const branch = { ...first, fed: 0 };
  const leaf = { ...second, parentId: branch._id, fed: Number.MAX_SAFE_INTEGER };
  expect(() => planFundingDistribution([{ ...root, fed: 1, spent: 0 }, offset, branch, leaf], "root")).toThrow("safe integer");
});
