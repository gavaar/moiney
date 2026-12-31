import type { Id } from "@convex/_generated/dataModel";
import type { PipeModel } from "@features/pipes/data/pipes";
import { getFrequentlyUsedSourcePipeIds } from "@features/transactions/QuickTransactionModal/helpers";
import { orderFeedsByTreeUsage } from "@features/pipes/FeedListScreen/feedOrdering";
import { projectHistoryEntries } from "./event-operations";
import type { HistoryEntry } from "./event-types";

function usageRoles(entries: readonly HistoryEntry[]) {
  const { operations } = projectHistoryEntries(entries);
  return operations.map(operation => operation.type === "feed"
    ? { to: operation.pipeId }
    : operation.type === "third_party_transaction"
      ? { from: operation.pipeId, paidFrom: operation.targetPipeId }
      : operation.type === "transfer"
        ? { from: operation.pipeId, to: operation.targetPipeId }
        : { from: operation.pipeId });
}

export function getFrequentlyUsedEventSourcePipeIds(entries: readonly HistoryEntry[]): Id<"pipes">[] {
  return getFrequentlyUsedSourcePipeIds(usageRoles(entries));
}

export function orderFeedsByEventTreeUsage(feeds: readonly PipeModel[], pipes: readonly PipeModel[], entries: readonly HistoryEntry[]): PipeModel[] {
  return orderFeedsByTreeUsage(feeds, pipes, usageRoles(entries));
}
