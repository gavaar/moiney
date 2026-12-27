import { describe, expect, it } from "vitest";
import type { SettlementEvent } from "../events";
import { correctedTreeBalances, selfDestructCorrection } from "./selfDestructCorrection";

const event: SettlementEvent = {
  id: "event", operationId: "event", type: "settlement", cause: "self_destruct",
  pipeId: "trip", userId: "owner", name: "Trip", icon: "plane", occurredAt: 1,
  before: { capacity: 80, fed: 80, spent: 100, pendingFedAdjustment: 0 },
  after: { capacity: 80, fed: -20, spent: 0, pendingFedAdjustment: 0 },
};

describe("legacy self-destruct correction", () => {
  it.each([
    { spent: 100, pending: 0, credited: -20 },
    { spent: -20, pending: -5, credited: 95 },
    { spent: 100, pending: 100, credited: 80 },
    { spent: 0, pending: 20, credited: 100 },
  ])("restores signed amounts after a net credit of $credited", ({ spent, pending, credited }) => {
    const delta = selfDestructCorrection({
      ...event,
      before: { ...event.before, spent, pendingFedAdjustment: pending },
      after: { ...event.after, fed: credited },
    }, credited);
    expect(delta).toEqual({ fed: 80 - credited, spent, pendingFedAdjustment: pending });
  });

  it("leaves coverage with the donor and restores only uncovered spending", () => {
    const donor = { capacity: 10, fed: 10, spent: 0, pendingFedAdjustment: 0 };
    const covered = {
      ...event, after: { ...event.after, fed: -10 },
      coverage: { pipeId: "donor", name: "Reserve", icon: "wallet", amountCents: 10, before: donor, after: { ...donor, spent: 10 } },
    };
    expect(selfDestructCorrection(covered, -10)).toEqual({ fed: 90, spent: 90, pendingFedAdjustment: 0 });
    expect(selfDestructCorrection({ ...covered, coverage: { ...covered.coverage, amountCents: 11 } }, -10)).toBeNull();
  });

  it("verifies historical coverage using the capacity in effect at deletion", () => {
    const donor = { capacity: 50, fed: 50, spent: 0, pendingFedAdjustment: 0 };
    const covered = {
      ...event,
      before: { ...event.before, fed: 100, pendingFedAdjustment: 5 },
      after: { ...event.after, fed: 25 },
      coverage: { pipeId: "donor", name: "Reserve", icon: "wallet", amountCents: 20, before: donor, after: { ...donor, spent: 20 } },
    };
    expect(selfDestructCorrection(covered, 25)).toEqual({ fed: 75, spent: 80, pendingFedAdjustment: 5 });
  });

  it.each([
    { cause: "manual" },
    { after: { ...event.after, fed: 20 } },
    { after: { ...event.after, spent: 1 } },
    { after: { ...event.after, pendingFedAdjustment: -1 } },
    { after: { ...event.after, capacity: 0 } },
    { before: { ...event.before, spent: 99 } },
    { before: { ...event.before, spent: 100.5, fed: 80.5 } },
    { before: { ...event.before, fed: Number.MAX_SAFE_INTEGER, spent: Number.MAX_SAFE_INTEGER + 20 } },
  ] as const)("rejects an inconsistent settlement %j", fields => {
    expect(selfDestructCorrection({ ...event, ...fields }, -20)).toBeNull();
  });

  it("skips a mismatched job credit and an empty correction", () => {
    expect(selfDestructCorrection(event, -19)).toBeNull();
    expect(selfDestructCorrection({ ...event, before: event.after }, -20)).toBeNull();
  });

  it("keeps signed adjustments on the parent and funds only the automatic sibling with room", () => {
    const parent = { _id: "home", priority: 1, capacity: 0, fed: 0, spent: 30, pendingFedAdjustment: 5 };
    const full = { _id: "full", parentId: "home", priority: 1, capacity: 40, fed: 40, spent: 0 };
    const budget = { _id: "budget", parentId: "home", priority: 1, capacity: 100, fed: 80, spent: 0 };
    const manual = { _id: "trip", parentId: "home", priority: 0, capacity: 100, fed: 0, spent: 0, fundingMode: "manual" } as const;
    const changes = correctedTreeBalances([budget, parent, full, manual], parent, {
      fed: 20, spent: 15, pendingFedAdjustment: -5,
    });

    expect(changes).toHaveLength(2);
    expect(changes).toContainEqual({ _id: "home", fed: 0, spent: 45, pendingFedAdjustment: 0 });
    expect(changes).toContainEqual({ _id: "budget", fed: 100 });
  });
});
