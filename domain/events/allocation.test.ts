import { expect, it } from "vitest";
import { MAX_AMOUNT } from "../money";
import { eventFinancialContribution, eventFundingCents, historyOperationFromEvents, type AllocationEvent } from "./index";

const source: AllocationEvent = {
  id: "move",
  operationId: "move",
  type: "allocation",
  userId: "owner",
  occurredAt: 1,
  pipeId: "home",
  name: "Home",
  icon: "house",
  targetPipeId: "trip",
  targetName: "Trip",
  targetIcon: "plane",
  description: "Summer",
  amountCents: -100,
};
const destination: AllocationEvent = {
  ...source,
  id: "mirror",
  pipeId: "trip",
  name: "Trip",
  icon: "plane",
  targetPipeId: "home",
  targetName: "Home",
  targetIcon: "house",
  amountCents: 100,
};

it("counts manual funding and an automatic reversal separately at each endpoint", () => {
  const reversal = { type: "automatic_allocation", operationId: "return", sequence: 0 } as const;
  const returned = { ...destination, ...reversal, id: "return", amountCents: -100 };
  const restored = { ...source, ...reversal, id: "restored", amountCents: 100 };
  expect([source, restored].map(eventFundingCents)).toEqual([-100, 100]);
  expect([destination, returned].map(eventFundingCents)).toEqual([100, -100]);
});

it("rejects malformed allocation entries without needing their counterpart", () => {
  expect(() => eventFundingCents({ ...source, amountCents: -MAX_AMOUNT - 1 })).toThrow();
  expect(() => eventFundingCents({ ...destination, amountCents: -100 })).toThrow();
  expect(() => eventFundingCents({
    ...source, type: "automatic_allocation", sequence: 0, amountCents: -Number.MAX_SAFE_INTEGER - 1,
  })).toThrow();
});

it("resolves either entry order and excludes each allocation perspective from spending and income", () => {
  for (const pair of [[source, destination], [destination, source]]) {
    expect(historyOperationFromEvents(pair)).toEqual({ canonicalEvent: source, counterpart: destination });
    expect(eventFinancialContribution(pair[0])).toEqual({ incomeCents: 0, grossSpendingCents: 0, refundCents: 0 });
  }
});

it("requires a complete reciprocal allocation with matching snapshots and description", () => {
  expect(() => historyOperationFromEvents([source])).toThrow();
  expect(() => historyOperationFromEvents([destination])).toThrow();
  for (const change of [
    { capacityMovedCents: 1 },
    { amountCents: 99 },
    { pipeId: "other" },
    { targetPipeId: "other" },
    { name: "Other" },
    { targetIcon: "other" },
    { description: undefined },
    { userId: "other" },
    { occurredAt: 2 },
  ]) {
    expect(() => historyOperationFromEvents([source, { ...destination, ...change }])).toThrow();
  }
  expect(() => historyOperationFromEvents([
    { ...source, targetPipeId: "home" },
    { ...destination, pipeId: "home" },
  ])).toThrow();
});

it.each([0, 100, -0.5, -MAX_AMOUNT - 1])("rejects a canonical allocation of %s cents even when mirrored", amountCents => {
  expect(() => historyOperationFromEvents([
    { ...source, amountCents },
    { ...destination, amountCents: -amountCents },
  ])).toThrow();
});

it("validates ordered automatic movement pairs independently of the manual amount limit", () => {
  const batch = { type: "automatic_allocation", reconciliationId: "first", sequence: 1 } as const;
  const outgoing = { ...source, ...batch, description: undefined, amountCents: -MAX_AMOUNT - 1 };
  const incoming = { ...destination, ...batch, description: undefined, amountCents: MAX_AMOUNT + 1 };
  expect(eventFundingCents(outgoing)).toBe(-MAX_AMOUNT - 1);
  expect(eventFundingCents(incoming)).toBe(MAX_AMOUNT + 1);
  expect(historyOperationFromEvents([incoming, outgoing])).toEqual({ canonicalEvent: outgoing, counterpart: incoming });
  expect(eventFinancialContribution(incoming)).toEqual({ incomeCents: 0, grossSpendingCents: 0, refundCents: 0 });
  for (const change of [{ sequence: 2 }, { reconciliationId: "other" }, { amountCents: 1 }]) {
    expect(() => historyOperationFromEvents([outgoing, { ...incoming, ...change }])).toThrow();
  }
  for (const sequence of [-1, 0.5, 0]) {
    expect(() => historyOperationFromEvents([{ ...outgoing, sequence }, { ...incoming, sequence }])).toThrow();
  }
  expect(() => historyOperationFromEvents([
    { ...outgoing, amountCents: -Number.MAX_SAFE_INTEGER - 1 },
    { ...incoming, amountCents: Number.MAX_SAFE_INTEGER + 1 },
  ])).toThrow();
});

it.each([-1, 0.5, 101])("rejects invalid moved capacity of %s cents on an isolated perspective", capacityMovedCents => {
  expect(() => eventFundingCents({ ...source, type: "allocation", capacityMovedCents })).toThrow();
});
