import type { Id } from "@convex/_generated/dataModel";
import { projectHistoryEntries, type FinancialOperation } from "./event-operations";
import type { HistoryEntry } from "./event-types";

export type { HistoryEntry } from "./event-types";
export type { FinancialOperation } from "./event-operations";
type LifecycleEntry = Extract<HistoryEntry, { type: "pipe_creation" | "pipe_deletion" }>;
export type AllocationEntry = Extract<HistoryEntry, { type: "allocation" | "automatic_allocation" }>;
export type AutomaticMovement = Extract<AllocationEntry, { type: "automatic_allocation" }>;
export type SettlementEntry = Extract<HistoryEntry, { type: "settlement" | "settlement_coverage" }>;

/** Each stored perspective is self-contained, including on a mirror-only page. */
export function collapseSettlementPerspectives(entries: readonly HistoryEntry[], visiblePipeIds?: readonly Id<"pipes">[]): HistoryEntry[] {
  const result: HistoryEntry[] = [];
  const settlements = new Map<Id<"events">, SettlementEntry[]>();
  for (const entry of new Map(entries.map(entry => [entry.id, entry])).values()) {
    if (entry.type !== "settlement" && entry.type !== "settlement_coverage") { result.push(entry); continue; }
    const members = settlements.get(entry.operationId) ?? [];
    members.push(entry);
    settlements.set(entry.operationId, members);
  }
  const scope = visiblePipeIds === undefined ? undefined : new Set(visiblePipeIds);
  for (const members of settlements.values()) {
    let event = members[0];
    const sourceId = event.type === "settlement" ? event.pipeId : event.coverage.pipeId;
    const donorId = event.type === "settlement_coverage" ? event.pipeId : event.coverage?.pipeId;
    const sourceView = !scope || scope.has(sourceId);
    if (!sourceView && (!donorId || !scope?.has(donorId))) continue;
    event = members.find(entry => sourceView === (entry.type === "settlement")) ?? event;
    if (sourceView === (event.type === "settlement")) { result.push(event); continue; }
    const coverage = event.coverage!;
    result.push({
      ...event,
      type: sourceView ? "settlement" : "settlement_coverage",
      pipeId: coverage.pipeId,
      name: coverage.name,
      icon: coverage.icon,
      before: coverage.before,
      after: coverage.after,
      coverage: { amountCents: coverage.amountCents, pipeId: event.pipeId, name: event.name, icon: event.icon, before: event.before, after: event.after },
    });
  }
  return result;
}

type Endpoint = Pick<AllocationEntry, "pipeId" | "name" | "icon">;

export function allocationEndpoints(event: AllocationEntry): { from: Endpoint; to: Endpoint } {
  const target = { pipeId: event.targetPipeId, name: event.targetName, icon: event.targetIcon };
  return event.amountCents < 0 ? { from: event, to: target } : { from: target, to: event };
}

export type EventHistoryRow =
  | { kind: "operation"; id: Id<"events">; operation: FinancialOperation }
  | { kind: "lifecycle"; id: Id<"events">; event: LifecycleEntry }
  | { kind: "allocation"; id: Id<"events">; event: Extract<AllocationEntry, { type: "allocation" }> }
  | {
    kind: "reconciliation";
    id: Id<"events">;
    movements: AutomaticMovement[];
    sources: Endpoint[];
    redistributedCents: bigint;
    latestDate: number;
    createdAt: number;
  }
  | { kind: "settlement"; id: Id<"events">; event: SettlementEntry }
  | {
    kind: "group";
    id: string;
    title: string;
    operations: FinancialOperation[];
    count: number;
    totalValue: number;
    oldestDate: number;
    latestDate: number;
    createdAt: number;
    visiblePipeIds: Id<"pipes">[];
  };

// Each loaded movement has one signed perspective. Net both endpoints so
// funding passed through an intermediate pipe only contributes once.
function summarizeFunding(movements: readonly AutomaticMovement[]) {
  const net = new Map<Id<"pipes">, bigint>();
  const senders = new Map<Id<"pipes">, Endpoint>();
  for (const movement of movements) {
    const { from, to } = allocationEndpoints(movement);
    const amount = BigInt(Math.abs(movement.amountCents));
    senders.set(from.pipeId, from);
    net.set(from.pipeId, (net.get(from.pipeId) ?? 0n) - amount);
    net.set(to.pipeId, (net.get(to.pipeId) ?? 0n) + amount);
  }
  let redistributedCents = 0n;
  for (const [id, change] of net) {
    if (change >= 0n) senders.delete(id);
    if (change > 0n) redistributedCents += change;
  }
  return { redistributedCents, sources: [...senders.values()] };
}

function participatingPipes(operation: FinancialOperation): Id<"pipes">[] {
  return operation.type !== "feed" && operation.targetPipeId !== undefined
    ? [operation.pipeId, operation.targetPipeId] : [operation.pipeId];
}

function groupKey(operation: FinancialOperation) {
  const month = new Date(operation.occurredAt).toISOString().slice(0, 7);
  return JSON.stringify(operation.type === "feed"
    ? ["feed", operation.title, operation.pipeId, month]
    : ["financial", operation.title, month]);
}

function rowOrder(row: EventHistoryRow) {
  if ("latestDate" in row) return { date: row.latestDate, createdAt: row.createdAt };
  const entry = row.kind === "operation" ? row.operation : row.event;
  return { date: entry.occurredAt, createdAt: entry.createdAt };
}

/** Presentation only: partial operation pages are not accounting write models. */
export function groupHistoryEvents(
  entries: readonly HistoryEntry[],
  visiblePipeIds?: readonly Id<"pipes">[],
): EventHistoryRow[] {
  const scope = visiblePipeIds === undefined ? undefined : new Set(visiblePipeIds);
  const { operations, otherEntries } = projectHistoryEntries(entries);
  const allocations = new Map<Id<"events">, AllocationEntry>();
  const rows: EventHistoryRow[] = [];
  for (const entry of collapseSettlementPerspectives(otherEntries, visiblePipeIds)) {
    if (entry.type === "pipe_creation" || entry.type === "pipe_deletion") {
      if (!scope || scope.has(entry.pipeId)) rows.push({ kind: "lifecycle", id: entry.operationId, event: entry });
      continue;
    }
    if (entry.type === "settlement" || entry.type === "settlement_coverage") {
      if (!scope || scope.has(entry.pipeId)) rows.push({ kind: "settlement", id: entry.operationId, event: entry });
      continue;
    }
    if (entry.type === "allocation" || entry.type === "automatic_allocation") {
      if (scope && !scope.has(entry.pipeId) && !scope.has(entry.targetPipeId)) continue;
      if (entry.id === entry.operationId || !allocations.has(entry.operationId)) allocations.set(entry.operationId, entry);
    }
  }

  const runs = new Map<Id<"events">, AutomaticMovement[]>();
  for (const [id, event] of allocations) {
    if (event.type === "allocation") {
      rows.push({ kind: "allocation", id, event });
      continue;
    }
    // A partial page can start mid-run, even when the first pair no longer exists.
    const runId = event.reconciliationId ?? id;
    const movements = runs.get(runId);
    if (movements) movements.push(event);
    else runs.set(runId, [event]);
  }
  for (const [id, movements] of runs) {
    movements.sort((a, b) => a.sequence - b.sequence);
    rows.push({
      kind: "reconciliation",
      id,
      movements,
      ...summarizeFunding(movements),
      latestDate: movements[0].occurredAt,
      createdAt: Math.max(...movements.map(event => event.createdAt)),
    });
  }

  const groups = new Map<string, FinancialOperation[]>();
  for (const operation of operations) {
    if (scope && !participatingPipes(operation).some(pipeId => scope.has(pipeId))) continue;
    const key = groupKey(operation);
    const group = groups.get(key);
    if (group) group.push(operation);
    else groups.set(key, [operation]);
  }

  for (const [id, members] of groups) {
    const latest = members[0];
    if (members.length === 1) {
      rows.push({ kind: "operation", id: latest.id, operation: latest });
      continue;
    }
    const visible = new Set(members.flatMap(participatingPipes).filter(pipeId => !scope || scope.has(pipeId)));
    rows.push({
      kind: "group",
      id,
      title: latest.title,
      operations: members,
      count: members.length,
      totalValue: members.reduce((sum, operation) => sum + (operation.type === "transfer" ? 0 : operation.value), 0),
      oldestDate: members.at(-1)!.occurredAt,
      latestDate: latest.occurredAt,
      createdAt: latest.createdAt,
      visiblePipeIds: [...visible].sort(),
    });
  }

  return rows.sort((first, second) => {
    const a = rowOrder(first);
    const b = rowOrder(second);
    return b.date - a.date || b.createdAt - a.createdAt || second.id.localeCompare(first.id);
  });
}
