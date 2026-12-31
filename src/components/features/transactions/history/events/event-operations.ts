import type { Id } from "@convex/_generated/dataModel";
import { isFinancialEvent, type FinancialEvent } from "@domain/events";
import { recognizedHistoryEntries, type HistoryEntry } from "./event-types";

type FinancialEntry = Extract<HistoryEntry, { type: FinancialEvent["type"] }>;
type Operation<Entry = FinancialEntry> = Entry extends FinancialEntry
  ? Omit<Entry, "id" | "operationId"> & { id: Id<"events">; entries: FinancialEntry[] }
  : never;
export type FinancialOperation = Operation;

function operationFromEntries(entries: FinancialEntry[]): FinancialOperation {
  const representative = entries.find(entry => entry.id === entry.operationId) ?? entries[0];
  const { id, operationId, ...snapshot } = representative;
  if (representative.type === "transaction" && representative.targetPipeId !== undefined) {
    return {
      ...snapshot,
      id: operationId,
      type: "third_party_transaction",
      pipeId: representative.targetPipeId,
      targetPipeId: representative.pipeId,
      value: -representative.value,
      entries,
    };
  }
  if (representative.type === "transfer" && id !== operationId) {
    return {
      ...snapshot,
      id: operationId,
      type: "transfer",
      pipeId: representative.targetPipeId,
      targetPipeId: representative.pipeId,
      value: -representative.value,
      entries,
    };
  }
  return { ...snapshot, id: operationId, entries };
}

function compareOperations(first: FinancialOperation, second: FinancialOperation) {
  return second.occurredAt - first.occurredAt || second.createdAt - first.createdAt || second.id.localeCompare(first.id);
}

/**
 * Reconstruct each loaded financial operation once, newest first. A page may
 * contain only the mirror, so these snapshots are for reading, never writes.
 */
export function projectHistoryEntries(entries: readonly HistoryEntry[]) {
  const unique = new Map(recognizedHistoryEntries(entries).map(entry => [entry.id, entry]));
  const byOperation = new Map<Id<"events">, FinancialEntry[]>();
  const otherEntries: Exclude<HistoryEntry, FinancialEntry>[] = [];
  for (const entry of unique.values()) {
    if (!isFinancialEvent(entry)) {
      otherEntries.push(entry);
      continue;
    }
    const members = byOperation.get(entry.operationId);
    if (members) members.push(entry);
    else byOperation.set(entry.operationId, [entry]);
  }

  const operations = Array.from(byOperation.values(), operationFromEntries).sort(compareOperations);
  return { operations, otherEntries };
}
