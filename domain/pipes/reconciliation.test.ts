import { expect, it } from "vitest";
import { reconcileFunding } from "./pipes";
import { MAX_AMOUNT } from "../money";

const root = { _id: "root", priority: 0, capacity: 0, fed: 100 };
const parent = { ...root, _id: "parent", parentId: root._id, fed: 0 };
const leaf = { ...parent, _id: "leaf", parentId: parent._id, capacity: 100 };

it("conserves cents when a loan temporarily pushes the root above the safe integer range", () => {
  const { updates, movements } = reconcileFunding([
    { ...root, fed: Number.MAX_SAFE_INTEGER },
    { ...parent, _id: "loan", capacity: -2 },
    { ...parent, _id: "budget", capacity: 10 },
  ]);
  expect(updates).toEqual([
    { _id: "root", fed: Number.MAX_SAFE_INTEGER - 8 },
    { _id: "loan", fed: -2 },
    { _id: "budget", fed: 10 },
  ]);
  expect(movements).toEqual([
    { from: "loan", to: "root", amountCents: 2 },
    { from: "root", to: "budget", amountCents: 10 },
  ]);
});

it.each([
  { fed: Number.MAX_SAFE_INTEGER, childFed: 0, capacity: -1 },
  { fed: Number.MIN_SAFE_INTEGER, childFed: -1, capacity: 0 },
])("rejects an unrepresentable final balance after reconciling $fed cents", ({ fed, childFed, capacity }) => {
  expect(() => reconcileFunding([
    { ...root, fed },
    { ...parent, capacity, fed: childFed },
  ])).toThrow("safe integer");
});

it("passes unused cents to the next priority after multiple children reach capacity together", () => {
  const children = [2, 2, 2, 3].map((capacity, i) => ({ ...parent, _id: String(i), capacity }));
  const last = { ...parent, _id: "last", priority: 1, capacity: 1 };
  const pipes = [{ ...root, fed: 11 }, ...children, last];
  const { updates, movements } = reconcileFunding(pipes);
  expect(updates.map(pipe => pipe.fed)).toEqual([1, 2, 2, 2, 3, 1]);
  expect(movements.map(move => move.amountCents)).toEqual([2, 2, 2, 3, 1]);
  expect(reconcileFunding(pipes.map((pipe, index) => ({ ...pipe, ...updates[index] }))).movements).toEqual([]);
});

it("keeps every hop in execution order even when an intermediate balance stays unchanged", () => {
  const { updates, movements } = reconcileFunding([root, parent, leaf]);
  expect(movements).toEqual([
    { from: "root", to: "parent", amountCents: 100 },
    { from: "parent", to: "leaf", amountCents: 100 },
  ]);
  expect(updates).toEqual([{ _id: "root", fed: 0 }, { _id: "parent", fed: 0 }, { _id: "leaf", fed: 100 }]);
});

it("collects excess bottom up and records redistribution in the same execution", () => {
  const pipes = [
    { ...root, fed: 0 },
    parent,
    { ...leaf, fed: 150 },
    { ...parent, _id: "sibling", capacity: 50 },
  ];
  const { updates, movements } = reconcileFunding(pipes);
  expect(movements).toEqual([
    { from: "leaf", to: "parent", amountCents: 50 },
    { from: "parent", to: "root", amountCents: 50 },
    { from: "root", to: "sibling", amountCents: 50 },
  ]);
  const balances = new Map(pipes.map(pipe => [pipe._id, pipe.fed]));
  for (const { from, to, amountCents } of movements) {
    balances.set(from, balances.get(from)! - amountCents);
    balances.set(to, balances.get(to)! + amountCents);
  }
  for (const { _id, fed } of updates) expect(balances.get(_id)).toBe(fed);
  expect(reconcileFunding(pipes.map((pipe, index) => ({ ...pipe, ...updates[index] }))).movements).toEqual([]);
});

it("records credit draws and deficit sharing toward the parent and omits zero shares", () => {
  const loan = { ...parent, _id: "loan", capacity: -100 };
  expect(reconcileFunding([{ ...root, fed: 0 }, loan]).movements)
    .toEqual([{ from: "loan", to: "root", amountCents: 100 }]);
  expect(reconcileFunding([{ ...root, fed: -1 }, parent, { ...parent, _id: "other" }]).movements)
    .toEqual([{ from: "parent", to: "root", amountCents: 1 }]);
});

it("respects manual boundaries and allows aggregate amounts above the single transaction limit", () => {
  expect(reconcileFunding([
    root,
    { ...parent, fundingMode: "manual", fed: MAX_AMOUNT + 1 },
    { ...leaf, capacity: MAX_AMOUNT + 1 },
  ]).movements)
    .toEqual([{ from: "parent", to: "leaf", amountCents: MAX_AMOUNT + 1 }]);
});
