import { expect, it } from "vitest";
import { MAX_AMOUNT } from "../money";
import { eventFinancialContribution, historyOperationFromEvents, type AllocationEvent } from "./index";

const source: AllocationEvent = {
  id: "move", operationId: "move", type: "allocation", userId: "owner", occurredAt: 1,
  pipeId: "home", name: "Home", icon: "house", targetPipeId: "trip", targetName: "Trip", targetIcon: "plane",
  description: "Summer", amountCents: -100,
};
const destination: AllocationEvent = {
  ...source, id: "mirror", pipeId: "trip", name: "Trip", icon: "plane",
  targetPipeId: "home", targetName: "Home", targetIcon: "house", amountCents: 100,
};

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
    { amountCents: 99 }, { pipeId: "other" }, { targetPipeId: "other" }, { name: "Other" },
    { targetIcon: "other" }, { description: undefined }, { userId: "other" }, { occurredAt: 2 },
  ]) {
    expect(() => historyOperationFromEvents([source, { ...destination, ...change }])).toThrow();
  }
  expect(() => historyOperationFromEvents([
    { ...source, targetPipeId: "home" }, { ...destination, pipeId: "home" },
  ])).toThrow();
});

it.each([0, 100, -0.5, -MAX_AMOUNT - 1])("rejects a canonical allocation of %s cents even when mirrored", amountCents => {
  expect(() => historyOperationFromEvents([
    { ...source, amountCents }, { ...destination, amountCents: -amountCents },
  ])).toThrow();
});
