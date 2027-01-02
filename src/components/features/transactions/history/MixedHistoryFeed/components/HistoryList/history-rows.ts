import type { TreeBranchPath } from "@ui/TreeBranch";
import type { MonthlyEventArchive } from "@features/transactions/history/events/event-archives";
import { allocationEndpoints, type AutomaticMovement, type EventHistoryRow } from "@features/transactions/history/events/event-groups";

export type HistoryRowItem = { key: string; depth: number; branch: TreeBranchPath } & (
  { kind: "month"; month: string } |
  { kind: "archive"; archive: MonthlyEventArchive } |
  { kind: "movement"; event: AutomaticMovement; destinationOnly: boolean } |
  { kind: "event"; row: EventHistoryRow }
);
type RowNode = { item: HistoryRowItem; children?: RowNode[] };
const rowDate = (row: EventHistoryRow | MonthlyEventArchive) => "latestDate" in row ? row.latestDate : row.kind === "operation" ? row.operation.occurredAt : row.event.occurredAt;

type MovementNode = { event: AutomaticMovement; children: MovementNode[] };

function fundingTree(row: Extract<EventHistoryRow, { kind: "reconciliation" }>, key: string, branch: TreeBranchPath) {
  const sources = new Set(row.sources.map(source => source.pipeId));
  const incoming = new Map<AutomaticMovement["pipeId"], MovementNode | null>();
  const nodes: MovementNode[] = row.movements.map(event => ({ event, children: [] }));
  for (const node of nodes) {
    const { to } = allocationEndpoints(node.event);
    // Pooled money cannot be attributed to any single incoming movement.
    incoming.set(to.pipeId, incoming.has(to.pipeId) ? null : node);
  }

  const roots: MovementNode[] = [];
  for (const node of nodes) {
    const { from } = allocationEndpoints(node.event);
    const parent = incoming.get(from.pipeId);
    if (parent && parent.event.sequence < node.event.sequence && !sources.has(from.pipeId)) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  function rows(siblings: MovementNode[], path: TreeBranchPath): RowNode[] {
    return siblings.map(({ event, children }, index) => {
      const next = [...path, index < siblings.length - 1];
      const destinationOnly = path.length > branch.length ||
        (sources.size === 1 && sources.has(allocationEndpoints(event).from.pipeId));
      return {
        item: { kind: "movement", event, destinationOnly, key: `${key}:${event.operationId}`, depth: next.length, branch: next },
        children: rows(children, next),
      };
    });
  }
  return rows(roots, branch);
}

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
    if (row.kind === "reconciliation") return { item, children: fundingTree(row, key, branch) };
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
        if (node.children && (node.item.kind === "movement" || expanded.has(node.item.key))) {
          for (const child of node.children) add(child);
        }
      };
      for (const root of roots) add(root);
      return result;
    },
  };
}
