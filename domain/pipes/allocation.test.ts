import { expect, it } from "vitest";
import { MAX_AMOUNT } from "../money";
import { planFundingAllocation, previewFundingAllocation } from "./allocation";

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
      expect.objectContaining({ _id: command.from, fed: source }),
      expect.objectContaining({ _id: command.to, fed: destination }),
    ]),
  });
  if ("changes" in plan) expect(plan.changes).toHaveLength(2);
  expect(pipes).toEqual(snapshot);
});

it("moves only the missing 30 of capacity before reconciling automatic siblings", () => {
  const a = { ...leaf, parentId: root._id, fundingMode: "automatic", fed: 100 } as const;
  const b = { ...a, _id: "other", fed: 80 };
  const tree = [{ ...root, fed: 0 }, a, b];
  const command = { from: a._id, to: b._id, amountCents: 50 };
  expect(planFundingAllocation(tree, command)).toEqual({
    capacityMovedCents: 30,
    movements: [],
    changes: [{ _id: a._id, fed: 50, capacity: 70 }, { _id: b._id, fed: 130, capacity: 130 }],
  });
  expect(previewFundingAllocation(tree, command)).toMatchObject({
    from: { own: 50, capacity: 70 },
    to: { own: 130, capacity: 130 },
    capacityMovedCents: 30,
    overTarget: 0,
    redistributed: 0,
    unchanged: false,
  });
});

it("previews the same balances saved when automatic funding refills part of the source after a capacity move", () => {
  const source = { ...leaf, parentId: root._id, fundingMode: "automatic", fed: 100 } as const;
  const destination = { ...leaf, _id: "other", parentId: root._id, fed: 80 };
  const tree = [root, source, destination];
  const command = { from: source._id, to: destination._id, amountCents: 50 };
  expect(planFundingAllocation(tree, command)).toEqual({
    capacityMovedCents: 30,
    movements: [{ from: root._id, to: source._id, amountCents: 20 }],
    changes: [
      { _id: root._id, fed: 0 },
      { _id: source._id, fed: 70, capacity: 70 },
      { _id: destination._id, fed: 130, capacity: 130 },
    ],
  });
  expect(previewFundingAllocation(tree, command)).toMatchObject({
    from: { own: 70, total: 70, capacity: 70 },
    to: { own: 130, total: 130, capacity: 130 },
    capacityMovedCents: 30,
    redistributed: 20,
  });
});

it.each([
  [1000, -1731],
  [2730, -1],
  [2731, 0],
  [2732, 1],
  [6000, 3269],
])("keeps a transfer of %i cents into an automatic loan through reconciliation", (amountCents, remaining) => {
  const a = { ...leaf, parentId: root._id, fundingMode: "automatic", fed: 7625, capacity: 7625 } as const;
  const b = { ...a, _id: "other", fed: -2731, capacity: -2731 };
  const tree = [{ ...root, fed: 0 }, a, b];
  const plan = planFundingAllocation(tree, { from: a._id, to: b._id, amountCents });
  expect(plan).toEqual({
    capacityMovedCents: amountCents,
    movements: [],
    changes: [
      { _id: a._id, fed: 7625 - amountCents, capacity: 7625 - amountCents },
      { _id: b._id, fed: remaining, capacity: remaining },
    ],
  });
});

it.each([
  [100, 100, 100, 100, 50],
  [100, 100, 100, 0, 0],
  [-100, -100, 100, 0, 50],
  [-100, -80, 100, 90, 40],
  [-100, -80, 100, 80, 30],
  [100, 100, -100, -100, 50],
  [100, 100, -100, -50, 50],
  [100, 100, -100, -120, 30],
  [100, 100, -100, -150, 0],
  [100, 100, -100, -160, 0],
  [100, 100, 0, 0, 50],
  [20, 20, 100, 110, 50],
  [-100, -120, 100, 0, 50],
  [-100, -100, -20, -20, 50],
])("moves capacity from (%i, %i) to (%i, %i)", (capacity, fed, target, received, moved) => {
  const tree = [root, parent, { ...leaf, capacity, fed, spent: 25 }, { ...loan, capacity: target, fed: received, spent: -10 }];
  const preview = previewFundingAllocation(tree, { from: leaf._id, to: loan._id, amountCents: 50 });
  expect(preview).toMatchObject({
    capacityMovedCents: moved,
    from: { own: fed - 50, capacity: capacity - moved },
    to: { own: received + 50, capacity: target + moved },
  });
});

it("checks capacity totals across branches before committing", () => {
  const full = { ...leaf, capacity: Number.MAX_SAFE_INTEGER - 1, fed: Number.MAX_SAFE_INTEGER - 1 };
  const other = { ...leaf, _id: "other", capacity: 1, fed: -100 };
  expect(() => planFundingAllocation([{ ...root, fed: 0 }, { ...parent, fed: 0 }, full, other, loan], {
    from: loan._id, to: full._id, amountCents: 1,
  })).toThrow("safe integer");
});

it("redistributes excess once within automatic branches after a parent funds a leaf", () => {
  const child = { ...leaf, fundingMode: "automatic" } as const;
  const other = { ...child, _id: "other", priority: 2, fed: 0 };
  const plan = planFundingAllocation([root, parent, child, other, loan], {
    from: "root", to: "leaf", amountCents: 50,
  });
  expect(plan).toMatchObject({
    capacityMovedCents: 0,
    changes: expect.arrayContaining([
      { _id: "root", fed: -30 },
      { _id: "parent", fed: 0 },
      { _id: "leaf", fed: 100 },
      { _id: "other", fed: 30 },
    ]),
  });
});

it("omits writes when automatic funding fully reverses the requested movement", () => {
  expect(planFundingAllocation([root, { ...leaf, parentId: "root", fed: 100, fundingMode: "automatic" }], {
    from: "root", to: "leaf", amountCents: 10,
  })).toEqual({ capacityMovedCents: 0, changes: [], movements: [{ from: "leaf", to: "root", amountCents: 10 }] });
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
  expect(plan).toEqual({ capacityMovedCents: 0, changes: [{ _id: "root", fed: 10 }, { _id: "parent", fed: 20 }], movements: [] });
});

it("rejects redistribution when adding siblings would round the displayed tree balance", () => {
  const large = { ...root, fed: Number.MAX_SAFE_INTEGER };
  const initiallyEmpty = { ...parent, fed: 0 };
  const negative = { ...loan, fed: -1 };
  expect(() => planFundingAllocation([large, initiallyEmpty, negative], {
    from: "loan", to: "parent", amountCents: 2,
  })).toThrow("safe integer");
});
