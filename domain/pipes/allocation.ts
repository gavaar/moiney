import { assertSafeAmount, MAX_AMOUNT } from "../money";
import { buildChildrenMap, computePipeTree, findAccountingTree, reconcileFunding, type FundingMode } from "./pipes";

type AllocationPipe<Id extends string> = {
  _id: Id;
  parentId?: Id;
  priority: number;
  fundingMode?: FundingMode;
  capacity: number;
  fed: number;
  deletionJobId?: string;
};

export type FundingAllocation<Id extends string> = { from: Id; to: Id; amountCents: number };

/** Use a complete owned snapshot with local balances. Reconcile only after both sides have moved. */
function resolveAllocation<Id extends string>(
  pipes: readonly AllocationPipe<Id>[],
  { from, to, amountCents }: FundingAllocation<Id>,
) {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_AMOUNT) {
    return { error: "INVALID_ALLOCATION_AMOUNT" } as const;
  }
  const tree = findAccountingTree(pipes, from);
  if (!tree || !pipes.some(pipe => pipe._id === to)) return { error: "PIPE_NOT_FOUND" } as const;
  if (from === to) return { error: "ALLOCATION_SAME_PIPE" } as const;
  if (!tree.some(pipe => pipe._id === to)) return { error: "ALLOCATION_DIFFERENT_TREE" } as const;
  if (tree.some(pipe => pipe.deletionJobId)) return { error: "ALLOCATION_TREE_FROZEN" } as const;

  const moved = tree.map(pipe => {
    const fed = assertSafeAmount(pipe.fed);
    if (pipe._id === from) return { ...pipe, fed: assertSafeAmount(fed - amountCents) };
    if (pipe._id === to) return { ...pipe, fed: assertSafeAmount(fed + amountCents) };
    return pipe;
  });
  const { updates, movements } = reconcileFunding(moved);
  const finalFed = new Map(updates.map(update => [update._id, assertSafeAmount(update.fed)]));
  const changes: typeof updates = [];
  let net = 0n;
  for (const pipe of tree) {
    const fed = finalFed.get(pipe._id)!;
    if (fed === pipe.fed) continue;
    net += BigInt(fed) - BigInt(pipe.fed);
    changes.push({ _id: pipe._id, fed });
  }
  if (net !== 0n) throw new Error("Allocation must conserve funding");

  // Check each addition in catalog order. Opposite-signed siblings can hide a rounded intermediate sum.
  const children = buildChildrenMap(tree);
  function checkedTotal(id: Id): number {
    let total = finalFed.get(id)!;
    for (const child of children.get(id) ?? []) {
      total = assertSafeAmount(total + checkedTotal(child._id));
    }
    return total;
  }
  checkedTotal(tree[0]._id);
  return { changes, moved, finalFed, movements };
}

export function planFundingAllocation<Id extends string>(
  pipes: readonly AllocationPipe<Id>[],
  command: FundingAllocation<Id>,
) {
  const result = resolveAllocation(pipes, command);
  return result.error ? result : { changes: result.changes, movements: result.movements };
}

/** Target warnings describe the request. Funding projections include automatic redistribution. */
export function previewFundingAllocation<Id extends string>(
  pipes: readonly AllocationPipe<Id>[],
  command: FundingAllocation<Id>,
) {
  const result = resolveAllocation(pipes, command);
  if (result.error) return result;
  const { moved, finalFed, changes } = result;
  const source = moved.find(pipe => pipe._id === command.from)!;
  const destination = moved.find(pipe => pipe._id === command.to)!;
  const totals = computePipeTree(moved.map(pipe => ({ ...pipe, fed: finalFed.get(pipe._id)! })));
  const balance = (id: Id) => ({ own: finalFed.get(id)!, total: totals.get(id)!.fed });

  // Count each net change once, including redistribution through other branches.
  let redistributed = 0;
  for (const pipe of moved) {
    redistributed += Math.max(0, finalFed.get(pipe._id)! - pipe.fed);
  }
  return {
    from: balance(command.from),
    to: balance(command.to),
    overLimit: source.capacity < 0 ? Math.max(0, source.capacity - source.fed) : 0,
    overTarget: destination.capacity > 0 ? Math.max(0, destination.fed - destination.capacity) : 0,
    redistributed: assertSafeAmount(redistributed),
    unchanged: changes.length === 0,
  };
}
