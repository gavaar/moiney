import { assertSafeAmount, MAX_AMOUNT } from "../money";
import { buildChildrenMap, findAccountingTree, recalculatePipes, type FundingMode } from "./pipes";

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
export function planFundingAllocation<Id extends string>(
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
  const updates = recalculatePipes(moved);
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
  return { changes };
}
