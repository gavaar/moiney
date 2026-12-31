import { expect, it } from "vitest";
import { eventFundingCents, historyOperationFromEvents, type SettlementCoverageEvent, type SettlementEvent } from "./index";

const before = { capacity: 4000, fed: 4000, spent: 7000, pendingFedAdjustment: 0 };
const after = { ...before, spent: 0, fed: -1000 };
const donorBefore = { capacity: 6000, fed: 6000, spent: 4000, pendingFedAdjustment: 0 };
const donorAfter = { ...donorBefore, spent: 6000 };
const source: SettlementEvent = {
  id: "source-event",
  operationId: "source-event",
  userId: "owner",
  pipeId: "source",
  occurredAt: 1,
  type: "settlement",
  name: "Source",
  icon: "pipe",
  cause: "manual",
  before,
  after,
  coverage: { amountCents: 2000, pipeId: "donor", name: "Donor", icon: "shield", before: donorBefore, after: donorAfter }
};
const mirror: SettlementCoverageEvent = {
  ...source,
  id: "donor-event",
  type: "settlement_coverage",
  pipeId: "donor",
  name: "Donor",
  icon: "shield",
  before: donorBefore,
  after: donorAfter,
  coverage: { amountCents: 2000, pipeId: "source", name: "Source", icon: "pipe", before, after }
};

it("resolves a legacy settlement without inferring a transfer and rejects extra entries", () => {
  const { coverage: _coverage, ...legacy } = source;
  const settled = { ...legacy, after: { ...after, fed: 0 } };
  expect(historyOperationFromEvents([settled])).toStrictEqual({ canonicalEvent: settled });
  expect(() => historyOperationFromEvents([settled, settled])).toThrow("Invalid history operation");
  expect(() => historyOperationFromEvents([settled, mirror])).toThrow("Invalid history operation");
});

it("requires a complete reciprocal coverage operation and resolves either entry order", () => {
  expect(historyOperationFromEvents([source, mirror])).toEqual({ canonicalEvent: source, counterpart: mirror });
  expect(historyOperationFromEvents([mirror, source])).toEqual({ canonicalEvent: source, counterpart: mirror });
  expect(() => historyOperationFromEvents([source])).toThrow();
  expect(() => historyOperationFromEvents([mirror])).toThrow();
});

it.each([0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])("rejects invalid coverage cents %s even when both entries agree", amountCents => {
  expect(() => historyOperationFromEvents([
    { ...source, coverage: { ...source.coverage!, amountCents } },
    { ...mirror, coverage: { ...mirror.coverage, amountCents } },
  ])).toThrow();
});

it("rejects mismatched reciprocal balances, presentation, and donor funding transfers", () => {
  for (const invalid of [
    { ...mirror, before: { ...donorBefore, spent: 0 } },
    { ...mirror, coverage: { ...mirror.coverage, before: { ...before, spent: 0 } } },
    { ...mirror, name: "Other donor" },
    { ...mirror, icon: "wallet" },
    { ...mirror, after: { ...donorAfter, fed: 4000 }, coverage: { ...mirror.coverage } },
  ]) expect(() => historyOperationFromEvents([source, invalid])).toThrow();
});

it("requires both coverage perspectives to agree on the source's signed parent transfer", () => {
  const parentTransfer = { pipeId: "parent", name: "Main", icon: "wallet", amountCents: -1000 };
  const reset = { ...after, fed: 0 };
  const settled = { ...source, after: reset, parentTransfer };
  const covered = { ...mirror, coverage: { ...mirror.coverage, after: reset }, parentTransfer };
  expect(eventFundingCents(settled)).toBe(0);
  expect(eventFundingCents(covered)).toBe(0);
  expect(historyOperationFromEvents([covered, settled])).toEqual({ canonicalEvent: settled, counterpart: covered });
  for (const invalid of [
    undefined,
    { ...parentTransfer, amountCents: 1000 },
    { ...parentTransfer, pipeId: "other" },
    { ...parentTransfer, name: "Other" },
    { ...parentTransfer, icon: "star" },
  ]) {
    expect(() => historyOperationFromEvents([settled, { ...covered, parentTransfer: invalid }])).toThrow();
  }
});

it.each([
  { capacity: 100, fed: 150, retained: 100, transfer: 50 },
  { capacity: -100, fed: -150, retained: -100, transfer: -50 },
  { capacity: -100, fed: 20, retained: 0, transfer: 20 },
])("validates the signed remainder against the updated capacity $capacity", ({ capacity, fed, retained, transfer }) => {
  const settled = {
    ...source,
    coverage: undefined,
    before: { ...before, fed, spent: 10, pendingFedAdjustment: 10 },
    after: { ...after, capacity, fed: retained },
    parentTransfer: { pipeId: "parent", name: "Main", icon: "wallet", amountCents: transfer },
  };
  expect(historyOperationFromEvents([settled]).canonicalEvent).toMatchObject({
    after: settled.after, parentTransfer: settled.parentTransfer,
  });
  // Conserving cents alone is insufficient if the child retains the wrong share.
  expect(() => historyOperationFromEvents([{
    ...settled, after: { ...settled.after, fed: retained + 1 },
    parentTransfer: { ...settled.parentTransfer, amountCents: transfer - 1 },
  }])).toThrow("Invalid settlement parent transfer");
});

it.each([
  { cause: "self_destruct", capacity: 4000 },
  { cause: "cron", capacity: -1 },
] as const)("rejects transferring the full balance for $cause with capacity $capacity", ({ cause, capacity }) => {
  const event = {
    ...source,
    cause,
    coverage: undefined,
    before: { ...before, capacity },
    after: { ...after, capacity, fed: 0 },
    parentTransfer: { pipeId: "parent", name: "Main", icon: "wallet", amountCents: -3000 },
  };
  expect(() => historyOperationFromEvents([event])).toThrow("Invalid settlement parent transfer");
});

it("rejects a settlement transfer with invalid cents, a wrong balance or a self transfer", () => {
  const parentTransfer = { pipeId: "parent", name: "Main", icon: "wallet", amountCents: -3000 };
  const settled = { ...source, after: { ...after, fed: 0 }, coverage: undefined, parentTransfer };
  expect(historyOperationFromEvents([settled]).canonicalEvent).toMatchObject({ parentTransfer });
  for (const invalid of [
    { ...parentTransfer, pipeId: source.pipeId },
    ...[0, 0.5, 3000, Number.MAX_SAFE_INTEGER + 1].map(amountCents => ({ ...parentTransfer, amountCents })),
  ]) {
    expect(() => historyOperationFromEvents([{ ...settled, parentTransfer: invalid }])).toThrow();
  }
});
