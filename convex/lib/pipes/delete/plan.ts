import { assertSafeAmount } from "../../../../domain/money";
import { buildChildrenMap, computePipeTree } from "../../../../domain/pipes";

type DeletionPipe<TPipeId extends string> = {
  _id: TPipeId;
  parentId?: TPipeId;
  priority: number;
  capacity?: number;
  fed?: number;
  spent?: number;
  pendingFedAdjustment?: number;
};

type DeletionBalance = { fed: number; spent: number; pendingFedAdjustment: number };

export function matchesDeletionBalance(initial: DeletionBalance | number, current: DeletionBalance) {
  if (typeof initial === "number") return initial === current.fed + current.pendingFedAdjustment - current.spent;
  return initial.fed === current.fed && initial.spent === current.spent &&
    initial.pendingFedAdjustment === current.pendingFedAdjustment;
}

export function inheritedAmounts(parent: DeletionPipe<string>, balance: DeletionBalance | number) {
  // Finish already frozen legacy jobs with their original net credit.
  if (typeof balance === "number") return { fed: assertSafeAmount((parent.fed ?? 0) + balance) };
  return {
    fed: assertSafeAmount((parent.fed ?? 0) + balance.fed),
    spent: assertSafeAmount((parent.spent ?? 0) + balance.spent),
    pendingFedAdjustment: assertSafeAmount((parent.pendingFedAdjustment ?? 0) + balance.pendingFedAdjustment),
  };
}

export function planPipeDeletion<TPipeId extends string>(
  pipes: DeletionPipe<TPipeId>[],
  rootPipeId: TPipeId,
): { memberIds: TPipeId[]; parentId: TPipeId | undefined; balance: DeletionBalance } {
  const root = pipes.find((pipe) => pipe._id === rootPipeId);
  if (!root) throw new Error("Pipe not found");

  const childrenByParent = buildChildrenMap(pipes);

  const memberIds: TPipeId[] = [];
  const visit = (pipeId: TPipeId) => {
    memberIds.push(pipeId);
    for (const child of childrenByParent.get(pipeId) ?? []) visit(child._id);
  };
  visit(rootPipeId);

  const derived = computePipeTree(pipes).get(rootPipeId)!;
  return {
    memberIds,
    parentId: root.parentId,
    balance: {
      fed: assertSafeAmount(derived.fed),
      spent: assertSafeAmount(derived.spent),
      pendingFedAdjustment: assertSafeAmount(derived.pendingFedAdjustment ?? 0),
    },
  };
}
