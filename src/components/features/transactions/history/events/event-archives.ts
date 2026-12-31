import type { Id } from '@convex/_generated/dataModel';
import { collapseSettlementPerspectives, groupHistoryEvents, type EventHistoryRow, type HistoryEntry } from './event-groups';
import { recognizedHistoryEntries } from './event-types';

import type { DeletedPipeEntry } from '@features/pipes/data/deletedPipes';
export type EventArchiveSummary = { count: number; spent: number; oldestDate: number | null; latestDate: number | null };
export type MonthlyEventArchive = {
  kind: 'archive';
  id: string;
  pipeId: Id<'pipes'>;
  month: string;
  event: Extract<EventHistoryRow, { kind: 'lifecycle' }>['event'];
  entries: HistoryEntry[];
  // Lifecycle snapshots alone have no children to reveal.
  expansion?: { rows: EventHistoryRow[]; summary: EventArchiveSummary };
  latestDate: number;
  createdAt: number;
};

function summarizeRows(rows: EventHistoryRow[]): EventArchiveSummary {
  const summary: EventArchiveSummary = { count: 0, spent: 0, oldestDate: null, latestDate: null };
  for (const row of rows) {
    if (row.kind === 'settlement' || row.kind === 'allocation' || row.kind === 'reconciliation') {
      const date = row.kind === 'reconciliation' ? row.latestDate : row.event.occurredAt;
      summary.count += row.kind === 'reconciliation' ? row.movements.length : 1;
      summary.oldestDate = Math.min(summary.oldestDate ?? date, date);
      summary.latestDate = Math.max(summary.latestDate ?? date, date);
    }

    const operations = row.kind === 'group'
      ? row.operations
      : row.kind === 'operation'
        ? [row.operation]
        : [];

    for (const operation of operations) {
      summary.count++;

      if (operation.type === 'transaction' || operation.type === 'third_party_transaction') {
        summary.spent -= operation.value;
      }

      summary.oldestDate = Math.min(summary.oldestDate ?? operation.occurredAt, operation.occurredAt);
      summary.latestDate = Math.max(summary.latestDate ?? operation.occurredAt, operation.occurredAt);
    }
  }
  return summary;
}

export function groupMonthlyEventHistory(
  entries: readonly HistoryEntry[], deletedPipes: readonly DeletedPipeEntry[], visiblePipeIds?: readonly Id<'pipes'>[],
): (EventHistoryRow | MonthlyEventArchive)[] {
  const scope = visiblePipeIds === undefined
    ? undefined
    : new Set(visiblePipeIds);
  const deleted = new Map([...entries.filter((entry): entry is DeletedPipeEntry => entry.type === 'pipe_deletion'), ...deletedPipes].map(entry => [entry.pipeId, entry]));
  const settlementScope = scope
    ? [...scope, ...[...deleted.values()].filter(snapshot => snapshot.ancestorIds.some(id => scope.has(id))).map(snapshot => snapshot.pipeId)]
    : undefined;
  const uniqueEntries = new Map(collapseSettlementPerspectives(recognizedHistoryEntries(entries), settlementScope).map(entry => [entry.id, entry]));
  const ordinary: HistoryEntry[] = [];
  const archives = new Map<string, { event: DeletedPipeEntry; month: string; entries: HistoryEntry[] }>();

  for (const entry of uniqueEntries.values()) {
    const snapshot = deleted.get(entry.pipeId);

    if (!snapshot) {
      if (!scope || scope.has(entry.pipeId)) ordinary.push(entry);
      continue;
    }

    if (scope && !scope.has(snapshot.pipeId) && !snapshot.ancestorIds.some(id => scope.has(id))) continue;

    const month = new Date(entry.occurredAt).toISOString().slice(0, 7);
    const key = JSON.stringify(['archive', entry.pipeId, month]);
    const archive = archives.get(key);
    if (archive) archive.entries.push(entry);
    else archives.set(key, { event: snapshot, month, entries: [entry] });
  }

  const rows: (EventHistoryRow | MonthlyEventArchive)[] = groupHistoryEvents(ordinary, visiblePipeIds);
  for (const [id, archive] of archives) {
    const nested = groupHistoryEvents(archive.entries, [archive.event.pipeId]);
    const summary = summarizeRows(nested);
    const expansion = summary.count > 0 ? { rows: nested, summary } : undefined;
    const newest = [...archive.entries].sort((a, b) => b.occurredAt - a.occurredAt || b.createdAt - a.createdAt || b.id.localeCompare(a.id))[0];
    const event = !expansion && (newest.type === 'pipe_creation' || newest.type === 'pipe_deletion')
      ? newest
      : archive.event;
    rows.push({
      kind: 'archive',
      id,
      pipeId: archive.event.pipeId,
      month: archive.month,
      event,
      entries: archive.entries,
      expansion,
      latestDate: newest.occurredAt,
      createdAt: newest.createdAt,
    });
  }

  const order = (row: EventHistoryRow | MonthlyEventArchive) => {
    if ('latestDate' in row) return { date: row.latestDate, createdAt: row.createdAt };
    const entry = row.kind === 'operation' ? row.operation : row.event;
    return { date: entry.occurredAt, createdAt: entry.createdAt };
  };

  return rows.sort((a, b) => order(b).date - order(a).date || order(b).createdAt - order(a).createdAt || b.id.localeCompare(a.id));
}
