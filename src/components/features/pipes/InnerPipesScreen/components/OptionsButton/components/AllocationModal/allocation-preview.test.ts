import { expect, it } from "vitest";
import type { PipeModel } from "@features/pipes/data/pipes";
import { allocationTree, previewAllocation } from "./allocation-preview";

const id = (value: string) => value as PipeModel["id"];
const root: PipeModel = {
  id: id("root"),
  name: "Main",
  icon: "wallet",
  capacity: 10000,
  priority: 1,
  fed: 15000,
  spent: 5000,
};
const parent: PipeModel = {
  ...root,
  id: id("parent"),
  parentId: root.id,
  fundingMode: "manual",
  name: "Travel",
  fed: 10000,
  pendingFedAdjustment: 1000,
};
const leaf: PipeModel = {
  ...parent,
  id: id("leaf"),
  parentId: parent.id,
  name: "Flights",
  fed: 8000,
  spent: 4000,
};
const catalog = [root, parent, leaf];

it("subtracts each direct child once and warns against own liquidity, excluding pending adjustments", () => {
  const tree = allocationTree([...catalog, { ...root, id: id("unrelated") }], parent.id);
  expect(tree.map(pipe => pipe._id)).toEqual([root.id, parent.id, leaf.id]);
  const initial = previewAllocation(tree, parent.id, leaf.id, "");
  expect(initial.from).toMatch(/10.00 available/);
  expect(initial.to).toMatch(/Target 100.00/);
  const preview = previewAllocation(tree, parent.id, leaf.id, "15");
  expect(preview.command).toEqual({ from: parent.id, to: leaf.id, amountCents: 1500 });
  expect(preview.from).toMatch(/20.00 → 5.00.*100.00/);
  expect(preview.to).toContain("80.00 → 95.00");
  expect(preview.warnings).toEqual([expect.stringMatching(/10.00 available.*5.00/)]);
  expect(previewAllocation(tree, parent.id, leaf.id, "10").warnings).toEqual([]);
});

it("warns about the signed borrowing limit and destination target without blocking either", () => {
  const card = { ...parent, id: id("card"), name: "Card", capacity: -10000, fed: -9000, spent: 0 };
  const tree = allocationTree([...catalog, card], card.id);
  const preview = previewAllocation(tree, card.id, leaf.id, "25");
  expect(preview.command?.amountCents).toBe(2500);
  expect(preview.from).toContain("-90.00 → -115.00");
  expect(preview.warnings).toHaveLength(3);
  expect(preview.warnings.join(" ")).toMatch(/borrowing limit.*15.00/);
  expect(preview.warnings.join(" ")).toMatch(/target.*5.00/);
  expect(previewAllocation(tree, leaf.id, card.id, "20").warnings).toEqual([]);
});

it("shows the actual outcome when an automatic pipe returns part or all of an allocation", () => {
  const tree = allocationTree([{ ...root, fed: 20000 }, { ...leaf, parentId: root.id, fundingMode: "automatic" }], root.id);
  const preview = previewAllocation(tree, root.id, leaf.id, "50");
  expect(preview.to).toContain("80.00 → 100.00");
  expect(preview.from).toMatch(/120.00 → 100.00.*200.00/);
  expect(preview.warnings.join(" ")).toMatch(/automatic.*30.00/i);
  expect(preview.warnings.join(" ")).toContain("Flights keeps 20.00");
  const full = allocationTree([{ ...root, fed: 20000 }, { ...leaf, parentId: root.id, fed: 10000, fundingMode: "automatic" }], root.id);
  const reversal = previewAllocation(full, root.id, leaf.id, "10");
  expect(reversal.command?.amountCents).toBe(1000);
  expect(reversal.warnings.join(" ")).toMatch(/automatic.*10.00/i);
});

it("accounts for an automatic sibling covering a deficit while the destination keeps its full amount", () => {
  const sibling: PipeModel = { ...leaf, id: id("other"), parentId: root.id, fundingMode: "automatic", fed: 5000 };
  const tree = allocationTree([...catalog, sibling], root.id);
  const preview = previewAllocation(tree, root.id, leaf.id, "10");
  expect(preview.warnings.join(" ")).toMatch(/automatic.*10.00/i);
  expect(preview.to).toContain("80.00 → 90.00");
});

it("blocks an unsafe projection without crashing the form", () => {
  const tree = allocationTree([{ ...root, fed: Number.MAX_SAFE_INTEGER }, { ...parent, fed: 0 }], root.id);
  const preview = previewAllocation(tree, parent.id, root.id, "0.01");
  expect(preview.command).toBeUndefined();
  expect(preview.error).toBeTruthy();
});
