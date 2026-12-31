import { expect, it } from "vitest";
import { monthlyFundingForScope, type FundingEntry } from "./monthlyFunding";

const entries: FundingEntry[] = [
  { pipeId: "root", amountCents: 10_000 },
  { pipeId: "root", targetPipeId: "trip", amountCents: -8_000 },
  { pipeId: "trip", targetPipeId: "root", amountCents: 8_000 },
  { pipeId: "trip", targetPipeId: "hotel", amountCents: -8_000 },
  { pipeId: "hotel", targetPipeId: "trip", amountCents: 8_000 },
  { pipeId: "hotel", targetPipeId: "trip", amountCents: -2_000 },
  { pipeId: "trip", targetPipeId: "hotel", amountCents: 2_000 },
  { pipeId: "hotel", targetPipeId: "bank", amountCents: -500 },
  { pipeId: "bank", targetPipeId: "hotel", amountCents: 500 },
];

it.each([
  { ids: ["root", "trip", "hotel"], receivedCents: 10_000, releasedCents: 500, netCents: 9_500 },
  { ids: ["trip", "hotel"], receivedCents: 8_000, releasedCents: 500, netCents: 7_500 },
  { ids: ["hotel"], receivedCents: 8_000, releasedCents: 2_500, netCents: 5_500 },
  { ids: ["bank"], receivedCents: 500, releasedCents: 0, netCents: 500 },
  { ids: ["other"], receivedCents: 0, releasedCents: 0, netCents: 0 },
])("counts only funding crossing the boundary of $ids", ({ ids, ...totals }) => {
  expect(monthlyFundingForScope(entries, new Set(ids))).toEqual(totals);
});

it("keeps both gross amounts when automatic funding reverses an allocation", () => {
  expect(monthlyFundingForScope([
    { pipeId: "card", targetPipeId: "owner", amountCents: 300 },
    { pipeId: "card", targetPipeId: "owner", amountCents: -300 },
  ], new Set(["card"]))).toEqual({ receivedCents: 300, releasedCents: 300, netCents: 0 });
});

it.each([1, -1])("rejects unsafe gross totals even if the net fits (%i)", sign => {
  const movements = [Number.MAX_SAFE_INTEGER, -1, 1].map(value => ({
    pipeId: "trip", targetPipeId: "root", amountCents: value * sign,
  }));
  expect(() => monthlyFundingForScope(movements, new Set(["trip"]))).toThrow();
});
