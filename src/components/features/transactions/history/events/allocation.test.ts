import { describe, expect, it } from "vitest";
import type { Id } from "@convex/_generated/dataModel";
import { groupMonthlyEventHistory } from "./event-archives";
import { groupHistoryEvents, type HistoryEntry } from "./event-groups";
import { getFrequentlyUsedEventSourcePipeIds } from "./event-usage";

const source = "source" as Id<"pipes">;
const destination = "destination" as Id<"pipes">;
const operationId = "outgoing" as Id<"events">;
const movement = {
  id: operationId,
  operationId,
  occurredAt: 10,
  createdAt: 10,
  pipeId: source,
  name: "Home",
  icon: "home",
  targetPipeId: destination,
  targetName: "Trip",
  targetIcon: "airplane",
  amountCents: -1500,
};
const outgoing = { ...movement, type: "allocation" as const, description: "Summer" };
const received = {
  ...movement,
  id: "incoming" as Id<"events">,
  pipeId: destination,
  name: "Trip",
  icon: "airplane",
  targetPipeId: source,
  targetName: "Home",
  targetIcon: "home",
  amountCents: 1500,
};

describe("manual allocation history", () => {
  const incoming = { ...received, type: "allocation" as const, description: "Summer" };

  it("counts either perspective once and keeps identical requests separate from title groups and usage", () => {
    const next = "second" as Id<"events">;
    const entries = [incoming, outgoing, { ...outgoing, id: next, operationId: next }];
    expect(groupHistoryEvents(entries)).toMatchObject([{ kind: "allocation", id: next }, { kind: "allocation", id: operationId, event: outgoing }]);
    for (const pipe of [source, destination]) {
      expect(groupHistoryEvents([incoming], [pipe])).toEqual([{ kind: "allocation", id: operationId, event: incoming }]);
    }
    expect(groupHistoryEvents(entries, ["other" as Id<"pipes">])).toEqual([]);
    expect(getFrequentlyUsedEventSourcePipeIds(entries)).toEqual([]);
  });

  it("expands a deleted pipe's allocation history with no spending", () => {
    const deletionId = "deleted" as Id<"events">;
    const rows = groupMonthlyEventHistory([incoming, outgoing], [
      {
        id: deletionId,
        operationId: deletionId,
        pipeId: destination,
        name: "Trip",
        icon: "airplane",
        type: "pipe_deletion",
        pipeType: "pipe",
        ancestorIds: [],
        occurredAt: 20,
        createdAt: 20,
      },
    ], [destination]);
    expect(rows).toMatchObject([
      {
        kind: "archive",
        expansion: {
          rows: [{ kind: "allocation", id: operationId }],
          summary: { count: 1, spent: 0, oldestDate: 10, latestDate: 10 },
        },
      },
    ]);
  });
});

describe("automatic allocation history", () => {
  const first: Extract<HistoryEntry, { type: "automatic_allocation" }> = {
    ...movement, type: "automatic_allocation", sequence: 0,
  };
  const mirror = { ...received, type: first.type, sequence: 0 };
  const nextId = "next" as Id<"events">;
  const next = {
    ...first,
    id: nextId,
    operationId: nextId,
    reconciliationId: operationId,
    sequence: 1,
    createdAt: 12,
    pipeId: destination,
    name: "Trip",
    targetPipeId: "flights" as Id<"pipes">,
    targetName: "Flights",
  };

  it("counts funding once when a parent forwards the entire amount to two children", () => {
    const lastId = "last" as Id<"events">;
    const last = {
      ...next,
      id: lastId,
      operationId: lastId,
      sequence: 2,
      targetPipeId: "hotel" as Id<"pipes">,
      targetName: "Hotel",
      amountCents: -10000,
    };
    const entries = [
      { ...first, amountCents: -20000 },
      { ...mirror, amountCents: 20000 },
      { ...next, amountCents: -10000 },
      last,
    ];
    expect(groupHistoryEvents(entries)).toMatchObject([{ kind: "reconciliation", redistributedCents: 20000n }]);
    expect(groupHistoryEvents(entries, [last.targetPipeId])).toMatchObject([{ redistributedCents: 10000n }]);
  });

  it("nets a sibling's return against the parent's onward transfer, even with only the receiving perspective", () => {
    expect(groupHistoryEvents([mirror, next])).toMatchObject([{ redistributedCents: 1500n }]);
    const returned = { ...next, targetPipeId: source, targetName: "Home" };
    expect(groupHistoryEvents([mirror, returned])).toMatchObject([{ redistributedCents: 0n }]);
  });

  it("orders unique movements by sequence, separating runs at the same time and keeping the group ID on partial pages", () => {
    const otherId = "separate" as Id<"events">;
    const other = { ...first, id: otherId, operationId: otherId, createdAt: 11 };
    const entries = [next, mirror, other, first, next];
    expect(groupHistoryEvents(entries)).toMatchObject([
      { kind: "reconciliation", id: operationId, movements: [first, next] },
      { kind: "reconciliation", id: otherId, movements: [other] },
    ]);
    expect(groupHistoryEvents(entries, [next.targetPipeId])).toMatchObject([{ kind: "reconciliation", id: operationId, movements: [next] }]);
    expect(getFrequentlyUsedEventSourcePipeIds(entries)).toEqual([]);
  });

  it("counts loaded movements once in the deleted pipe's archive and preserves the surviving perspective", () => {
    const deleted = "deletion" as Id<"events">;
    const rows = groupMonthlyEventHistory([next, mirror, first], [
      {
        id: deleted,
        operationId: deleted,
        type: "pipe_deletion",
        pipeId: destination,
        pipeType: "pipe",
        name: "Trip",
        icon: "airplane",
        ancestorIds: [],
        occurredAt: 20,
        createdAt: 20,
      },
    ]);
    expect(rows).toMatchObject([
      {
        kind: "archive",
        expansion: {
          summary: { count: 2, spent: 0, oldestDate: 10, latestDate: 10 },
          rows: [{ kind: "reconciliation", id: operationId, movements: [mirror, next] }],
        },
      },
      { kind: "reconciliation", id: operationId, movements: [first] },
    ]);
  });
});
