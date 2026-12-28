import type { TreeBranchPath } from "@ui/TreeBranch";
import type { MonthlyEventArchive } from "@features/transactions/history/events/event-archives";
import type { EventHistoryRow } from "@features/transactions/history/events/event-groups";

export type HistoryRowItem = { key: string; depth: number; branch: TreeBranchPath } & (
  { kind: "month"; month: string } |
  { kind: "archive"; archive: MonthlyEventArchive } |
  { kind: "event"; row: EventHistoryRow }
);
type RowNode = { item: HistoryRowItem; children?: RowNode[] };
const rowDate = (row: EventHistoryRow | MonthlyEventArchive) => "latestDate" in row ? row.latestDate : row.kind === "operation" ? row.operation.occurredAt : row.event.occurredAt;

/** Prepare row identities once per data change; expansion only selects existing rows. */
export function prepareHistoryRows(history: readonly (EventHistoryRow | MonthlyEventArchive)[]) {
  const eventNode = (row: EventHistoryRow, prefix: string, branch: TreeBranchPath): RowNode => {
    const key = `${prefix}${row.id}`;
    const item: HistoryRowItem = { kind: "event", key, depth: branch.length, branch, row };
    function child(member: EventHistoryRow, index: number, count: number) {
      return eventNode(member, `${key}:`, [...branch, index < count - 1]);
    }
    if (row.kind === "group") return {
      item,
      children: row.operations.map((operation, index) =>
        child({ kind: "operation", id: operation.id, operation }, index, row.operations.length)),
    };
    if (row.kind === "reconciliation") return {
      item,
      children: row.movements.map((event, index) =>
        child({ kind: "allocation", id: event.operationId, event }, index, row.movements.length)),
    };
    return { item };
  };
  const roots: RowNode[] = [];
  let currentMonth: string | undefined;
  for (const row of history) {
    const month = new Date(rowDate(row)).toISOString().slice(0, 7);
    if (month !== currentMonth) {
      roots.push({ item: { key: `month:${month}`, kind: "month", month, depth: 0, branch: [] } });
      currentMonth = month;
    }
    if (row.kind === "archive") roots.push({
      item: { kind: "archive", key: row.id, depth: 0, branch: [], archive: row },
      children: row.expansion?.rows.map((child, index, children) => eventNode(child, `${row.id}:`, [index < children.length - 1])),
    });
    else roots.push(eventNode(row, "", []));
  }

  return {
    visible(expanded: ReadonlySet<string>): HistoryRowItem[] {
      const result: HistoryRowItem[] = [];
      const add = (node: RowNode) => {
        result.push(node.item);
        if (node.children && expanded.has(node.item.key)) for (const child of node.children) add(child);
      };
      for (const root of roots) add(root);
      return result;
    },
  };
}
