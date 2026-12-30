import { expect, it } from "vitest";
import { MAX_AMOUNT } from "../money";
import { planFundingAllocation } from "./allocation";

const root = { _id: "root", priority: 0, capacity: 0, fed: 20, spent: 0 };
const parent = { _id: "parent", parentId: root._id, fundingMode: "manual", priority: 1, capacity: 0, fed: 10, spent: 0 } as const;
const leaf = { ...parent, _id: "leaf", parentId: parent._id, capacity: 100, fed: 70 };
const loan = { ...parent, _id: "loan", capacity: -50, fed: -20 };
const pipes = [root, parent, leaf, loan];

it.each([
  { from: "parent", to: "leaf", amountCents: 50, source: -40, destination: 120 },
  { from: "leaf", to: "root", amountCents: 70, source: 0, destination: 90 },
  { from: "loan", to: "leaf", amountCents: 40, source: -60, destination: 110 },
  { from: "leaf", to: "loan", amountCents: 1, source: 69, destination: -19 },
  { from: "loan", to: "parent", amountCents: MAX_AMOUNT, source: -20 - MAX_AMOUNT, destination: 10 + MAX_AMOUNT },
])("moves $amountCents from $from to $to using only own funding", ({ source, destination, ...command }) => {
  const snapshot = structuredClone(pipes);
  const plan = planFundingAllocation(pipes, command);
  expect(plan).toMatchObject({
    changes: expect.arrayContaining([
      { _id: command.from, fed: source },
      { _id: command.to, fed: destination },
    ]),
  });
  if ("changes" in plan) expect(plan.changes).toHaveLength(2);
  expect(pipes).toEqual(snapshot);
});

it("redistributes excess once within automatic branches after the requested move", () => {
  const child = { ...leaf, fundingMode: "automatic" } as const;
  const other = { ...child, _id: "other", priority: 2, fed: 0 };
  const plan = planFundingAllocation([root, parent, child, other, loan], {
    from: "loan", to: "leaf", amountCents: 50,
  });
  expect(plan).toMatchObject({
    changes: expect.arrayContaining([
      { _id: "loan", fed: -70 },
      { _id: "parent", fed: 0 },
      { _id: "leaf", fed: 100 },
      { _id: "other", fed: 30 },
    ]),
  });
});

it("omits writes when automatic funding fully reverses the requested movement", () => {
  expect(planFundingAllocation([root, { ...leaf, parentId: "root", fed: 100, fundingMode: "automatic" }], {
    from: "root", to: "leaf", amountCents: 10,
  })).toEqual({ changes: [], movements: [{ from: "leaf", to: "root", amountCents: 10 }] });
});

it.each([0, -1, 0.1, NaN, Infinity, MAX_AMOUNT + 1])("rejects an invalid amount of %s cents", amountCents => {
  expect(planFundingAllocation(pipes, { from: "parent", to: "leaf", amountCents }))
    .toEqual({ error: "INVALID_ALLOCATION_AMOUNT" });
});

it.each([
  { from: "root", to: "leaf", fed: Number.MAX_SAFE_INTEGER },
  { from: "leaf", to: "root", fed: Number.MIN_SAFE_INTEGER },
])("rejects an unsafe own balance when moving from $from to $to", ({ from, to, fed }) => {
  expect(() => planFundingAllocation([root, parent, { ...leaf, fed }], { from, to, amountCents: 1 }))
    .toThrow("safe integer");
});

it("rejects a move that would make an intermediate subtree total unsafe", () => {
  const branch = { ...parent, fed: Number.MAX_SAFE_INTEGER - leaf.fed };
  expect(() => planFundingAllocation([{ ...root, fed: -10 }, branch, leaf], {
    from: "root", to: "leaf", amountCents: 1,
  })).toThrow("safe integer");
});

it.each(["leaf", "missing"])("rejects cyclic or broken source ancestry through %s", parentId => {
  expect(planFundingAllocation([root, { ...parent, parentId }, leaf], {
    from: "leaf", to: "parent", amountCents: 20,
  })).toEqual({ error: "PIPE_NOT_FOUND" });
});

it("limits reconciliation to the source tree even with a separate unfunded automatic child", () => {
  const unrelated = { ...root, _id: "unrelated" };
  const automatic = { ...leaf, _id: "automatic", parentId: unrelated._id, fundingMode: "automatic" } as const;
  const plan = planFundingAllocation([...pipes, unrelated, automatic], { from: "root", to: "parent", amountCents: 10 });
  expect(plan).toEqual({ changes: [{ _id: "root", fed: 10 }, { _id: "parent", fed: 20 }], movements: [] });
});

it("rejects redistribution when adding siblings would round the displayed tree balance", () => {
  const large = { ...root, fed: Number.MAX_SAFE_INTEGER };
  const initiallyEmpty = { ...parent, fed: 0 };
  const negative = { ...loan, fed: -1 };
  expect(() => planFundingAllocation([large, initiallyEmpty, negative], {
    from: "loan", to: "parent", amountCents: 2,
  })).toThrow("safe integer");
});
