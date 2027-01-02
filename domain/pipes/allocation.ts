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

/**
 * Start with the complete owned tree and each pipe's own balances. Both endpoints
 * move before reconciliation. Limit warnings use the requested balances, while
 * the write plan and displayed balances share the reconciled snapshot.
 */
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

  const source = { ...tree.find(pipe => pipe._id === from)! };
  const destination = { ...tree.find(pipe => pipe._id === to)! };
  source.fed = assertSafeAmount(source.fed - amountCents);
  destination.fed = assertSafeAmount(destination.fed + amountCents);

  // Only leaves move capacity. Incoming funding closes any gap to the signed target first.
  const hasChildren = tree.some(pipe => pipe.parentId === from || pipe.parentId === to);
  let capacityMovedCents = 0;
  if (!hasChildren) {
    const sourceOverflow = source.capacity < 0 ? source.capacity - source.fed : 0;
    const destinationOverflow = destination.fed - destination.capacity;
    capacityMovedCents = Math.min(amountCents, Math.max(0, sourceOverflow, destinationOverflow));
    source.capacity = assertSafeAmount(source.capacity - capacityMovedCents);
    destination.capacity = assertSafeAmount(destination.capacity + capacityMovedCents);
  }

  const requested = tree.map(pipe => {
    if (pipe._id === from) return source;
    if (pipe._id === to) return destination;
    return pipe;
  });
  const reconciled = fundingSnapshot(requested);
  const { updates, movements } = reconcileFunding(requested);
  // Count each net increase once, even when funding crosses several branches.
  let redistributed = 0;
  for (const { _id, fed } of updates) {
    const pipe = reconciled.get(_id)!;
    redistributed += Math.max(0, fed - pipe.fed);
    pipe.fed = assertSafeAmount(fed);
  }
  const plan = { changes: fundingChanges(tree, reconciled), capacityMovedCents, movements };
  return { plan, requested: { source, destination }, reconciled, redistributed };
}

/** Each copy can be updated without changing the catalog or the requested balances. */
function fundingSnapshot<Id extends string>(tree: readonly AllocationPipe<Id>[]) {
  return new Map(tree.map(pipe => [
    pipe._id,
    {
      ...pipe,
      fed: assertSafeAmount(pipe.fed),
      capacity: assertSafeAmount(pipe.capacity),
    }
  ]));
}

function fundingChanges<Id extends string>(
  tree: readonly AllocationPipe<Id>[],
  final: ReadonlyMap<Id, AllocationPipe<Id>>,
) {
  const changes: { _id: Id; fed: number; capacity?: number }[] = [];
  let net = 0n;
  let netCapacity = 0n;
  for (const pipe of tree) {
    const { fed, capacity } = final.get(pipe._id)!;
    if (fed === pipe.fed && capacity === pipe.capacity) continue;
    net += BigInt(fed) - BigInt(pipe.fed);
    netCapacity += BigInt(capacity) - BigInt(pipe.capacity);
    changes.push({ _id: pipe._id, fed, ...(capacity !== pipe.capacity ? { capacity } : {}) });
  }
  if (net !== 0n || netCapacity !== 0n) throw new Error("Allocation must conserve funding and capacity");

  // Check each addition in catalog order. Opposite-signed siblings can hide a rounded intermediate sum.
  const children = buildChildrenMap(tree);
  function checkedTotal(id: Id, field: "fed" | "capacity"): number {
    let total = final.get(id)![field];
    for (const child of children.get(id) ?? []) {
      total = assertSafeAmount(total + checkedTotal(child._id, field));
    }
    return total;
  }
  checkedTotal(tree[0]._id, "fed");
  checkedTotal(tree[0]._id, "capacity");
  return changes;
}

export function planFundingAllocation<Id extends string>(
  pipes: readonly AllocationPipe<Id>[],
  command: FundingAllocation<Id>,
) {
  const result = resolveAllocation(pipes, command);
  return result.error ? result : result.plan;
}

/** Target warnings describe the request. Funding projections include automatic redistribution. */
export function previewFundingAllocation<Id extends string>(
  pipes: readonly AllocationPipe<Id>[],
  command: FundingAllocation<Id>,
) {
  const result = resolveAllocation(pipes, command);
  if (result.error) return result;
  const { plan, requested, reconciled, redistributed } = result;
  const { source, destination } = requested;
  const totals = computePipeTree([...reconciled.values()]);
  function balance(id: Id) {
    const { fed, capacity } = reconciled.get(id)!;
    return { own: fed, total: totals.get(id)!.fed, capacity };
  }

  return {
    capacityMovedCents: plan.capacityMovedCents,
    from: balance(command.from),
    to: { ...balance(command.to), debt: outstandingDebt(reconciled.get(command.to)!) },
    overLimit: source.capacity < 0 ? Math.max(0, outstandingDebt(source) + source.capacity) : 0,
    overTarget: destination.capacity > 0 ? Math.max(0, destination.fed - destination.capacity) : 0,
    redistributed: assertSafeAmount(redistributed),
    unchanged: plan.changes.length === 0,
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
  const distributed = fundingSnapshot(tree);
  const movements: FundingMovement<Id>[] = [];
  // Refunds can increase liquidity beyond the amount on hand. This action never borrows.
  const available = Math.max(0, Math.min(source.fed, availableFunding(source)));
  const queue = [{ id: pipeId, budget: available }];
  for (const { id, budget } of queue) {
    const parent = distributed.get(id)!;
    const targets = (children.get(id) ?? []).map(child => {
      const { capacity, fed } = totals.get(child._id)!;
      return { id: child._id, priority: child.priority, capacity: assertSafeAmount(capacity), fed: assertSafeAmount(fed) };
    });
    for (const { childId, amount } of calculatePipeAllocations(budget, targets)) {
      const child = distributed.get(childId)!;
      movements.push({ from: id, to: childId, amountCents: amount });
      parent.fed = assertSafeAmount(parent.fed - amount);
      child.fed = assertSafeAmount(child.fed + amount);
      if (child.fed > 0 && children.has(childId)) queue.push({ id: childId, budget: Math.min(amount, child.fed) });
    }
  }
  const remaining = available - (source.fed - distributed.get(pipeId)!.fed);
  return { available, remaining, movements, changes: fundingChanges(tree, distributed) };
}
