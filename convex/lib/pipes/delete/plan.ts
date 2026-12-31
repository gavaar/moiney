import { assertSafeAmount } from "../../../../domain/money";
import { buildChildrenMap, calculatePipeSettlement, computePipeTree } from "../../../../domain/pipes";
import { childlessRootRule } from "../../../../domain/pipes/rules";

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

export function deletionParentPatch(
  pipes: readonly DeletionPipe<string>[],
  parent: DeletionPipe<string>,
  removedId: string,
  balance: DeletionBalance | number,
  now: number,
) {
  // Already frozen legacy jobs transfer only their original net credit.
  const inherited = typeof balance === "number"
    ? { fed: assertSafeAmount((parent.fed ?? 0) + balance) }
    : {
        fed: assertSafeAmount((parent.fed ?? 0) + balance.fed),
        spent: assertSafeAmount((parent.spent ?? 0) + balance.spent),
        pendingFedAdjustment: assertSafeAmount((parent.pendingFedAdjustment ?? 0) + balance.pendingFedAdjustment),
      };
  if (parent.parentId || pipes.some(pipe => pipe.parentId === parent._id && pipe._id !== removedId)) {
    return inherited;
  }

  const { patch } = calculatePipeSettlement({
    capacity: parent.capacity ?? 0,
    spent: parent.spent ?? 0,
    pendingFedAdjustment: parent.pendingFedAdjustment,
    ...inherited,
    ...childlessRootRule,
  }, { now });
  return { ...patch, ...childlessRootRule };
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
