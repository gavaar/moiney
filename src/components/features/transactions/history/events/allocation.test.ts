import { describe, expect, it } from "vitest";
import type { Id } from "@convex/_generated/dataModel";
import { groupMonthlyEventHistory } from "./event-archives";
import { groupHistoryEvents, type HistoryEntry } from "./event-groups";
import { getFrequentlyUsedEventSourcePipeIds } from "./event-usage";

const source = "source" as Id<"pipes">;
const destination = "destination" as Id<"pipes">;
const operationId = "outgoing" as Id<"events">;
const outgoing: Extract<HistoryEntry, { type: "allocation" }> = {
  id: operationId,
  operationId,
  type: "allocation",
  occurredAt: 10,
  createdAt: 10,
  pipeId: source,
  name: "Home",
  icon: "home",
  targetPipeId: destination,
  targetName: "Trip",
  targetIcon: "airplane",
  amountCents: -1500,
  description: "Summer",
};
const incoming = {
  ...outgoing,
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
