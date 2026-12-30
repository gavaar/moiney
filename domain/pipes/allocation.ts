import { assertSafeAmount, MAX_AMOUNT } from "../money";
import {
  availableFunding, buildChildrenMap, calculatePipeAllocations, computePipeTree, findAccountingTree,
  fundingBranches, outstandingDebt, reconcileFunding, type FundingMode, type FundingMovement,
} from "./pipes";

type AllocationPipe<Id extends string> = {
  _id: Id;
  parentId?: Id;
  priority: number;
  fundingMode?: FundingMode;
  capacity: number;
  fed: number;
  spent: number;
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
  return { changes: fundingChanges(tree, finalFed), moved, finalFed, movements };
}

function fundingChanges<Id extends string>(tree: readonly AllocationPipe<Id>[], finalFed: ReadonlyMap<Id, number>) {
  const changes: { _id: Id; fed: number }[] = [];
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
  return changes;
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
  const to = balance(destination._id);

  // Count each net change once, including redistribution through other branches.
  let redistributed = 0;
  for (const pipe of moved) {
    redistributed += Math.max(0, finalFed.get(pipe._id)! - pipe.fed);
  }
  return {
    from: balance(source._id),
    to: { ...to, debt: outstandingDebt({ fed: to.own, spent: destination.spent }) },
    overLimit: source.capacity < 0 ? Math.max(0, outstandingDebt(source) + source.capacity) : 0,
    overTarget: destination.capacity > 0 ? Math.max(0, destination.fed - destination.capacity) : 0,
    redistributed: assertSafeAmount(redistributed),
    unchanged: changes.length === 0,
  };
}

/** Open the source links once. Never collect excess or move a descendant’s existing funds. */
export function planFundingDistribution<Id extends string>(
  pipes: readonly AllocationPipe<Id>[],
  pipeId: Id,
) {
  const tree = findAccountingTree(pipes, pipeId);
  const source = tree?.find(pipe => pipe._id === pipeId);
  if (!tree || !source) return { error: "PIPE_NOT_FOUND" } as const;
  if (tree.some(pipe => pipe.deletionJobId)) return { error: "ALLOCATION_TREE_FROZEN" } as const;
  const branches = fundingBranches(tree, pipeId);
  const children = buildChildrenMap(branches);
  if (!children.has(pipeId)) return { error: "DISTRIBUTION_REQUIRES_CHILDREN" } as const;

  const totals = computePipeTree(branches);
  const finalFed = new Map(tree.map(pipe => [pipe._id, assertSafeAmount(pipe.fed)]));
  const movements: FundingMovement<Id>[] = [];
  // Refunds can increase liquidity beyond the amount on hand. This action never borrows.
  const available = Math.max(0, Math.min(source.fed, availableFunding(source)));
  const queue = [{ id: pipeId, budget: available }];
  for (const { id, budget } of queue) {
    const targets = (children.get(id) ?? []).map(child => {
      const { capacity, fed } = totals.get(child._id)!;
      return { id: child._id, priority: child.priority, capacity: assertSafeAmount(capacity), fed: assertSafeAmount(fed) };
    });
    for (const { childId, amount } of calculatePipeAllocations(budget, targets)) {
      const received = assertSafeAmount(finalFed.get(childId)! + amount);
      movements.push({ from: id, to: childId, amountCents: amount });
      finalFed.set(id, assertSafeAmount(finalFed.get(id)! - amount));
      finalFed.set(childId, received);
      if (received > 0 && children.has(childId)) queue.push({ id: childId, budget: Math.min(amount, received) });
    }
  }
  const remaining = available - (source.fed - finalFed.get(pipeId)!);
  return { available, remaining, movements, changes: fundingChanges(tree, finalFed) };
}
