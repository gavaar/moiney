import { assertSafeAmount } from "../money";
import { computeCronNextDate, type CronUnit } from "../scheduling";
import type { PipeRule } from "./rules";

export type FundingMode = "manual" | "automatic";

/** Pending adjustments only offset spending once the pipe settles. */
export function availableFunding({ fed, spent }: { fed: number; spent: number }): number {
  const available = assertSafeAmount(fed) - assertSafeAmount(spent);
  return Math.max(0, assertSafeAmount(available));
}

/** Inner pipes created before funding modes always reconciled with their parent. */
export function pipeFundingMode(pipe: { parentId?: string; fundingMode?: FundingMode }) {
  if (pipe.parentId === undefined) return undefined;
  return pipe.fundingMode ?? "automatic";
}

export type PipeRuleState<TPipeId extends string = string> = {
  parentId?: TPipeId;
  fed: number;
  spent: number;
  pendingFedAdjustment?: number;
  capacity: number;
  rule?: PipeRule;
  capUpdateValue?: number;
  cronNextDate?: number;
  cronInterval?: { interval: number; unit: CronUnit };
};

export type PipeRulePatch = {
  fed: number;
  spent: 0;
  balancePeriodStart?: number;
  pendingFedAdjustment?: 0;
  capacity?: number;
  cronNextDate?: number;
};

export function settlementBalance({ fed, spent, pendingFedAdjustment = 0 }: Pick<PipeRuleState, "fed" | "spent" | "pendingFedAdjustment">): number {
  const funded = assertSafeAmount(assertSafeAmount(fed) + assertSafeAmount(pendingFedAdjustment));
  return assertSafeAmount(funded - assertSafeAmount(spent));
}

/** A child retains the part of its balance between zero and its signed capacity. */
export function retainedSettlementFunding(balance: number, capacity: number): number {
  const lower = Math.min(0, capacity);
  const upper = Math.max(0, capacity);
  return Math.min(upper, Math.max(lower, balance));
}

/** Settle once after coverage. Only scheduled runs supply a due count to repeat the capacity credit. */
export function calculatePipeSettlement<TPipeId extends string>(
  pipe: PipeRuleState<TPipeId>,
  opts: { now: number; occurrences?: number },
) {
  if (pipe.rule === "self_destruct") throw new Error("Self-destruct requires deletion instead of settlement");
  const balance = settlementBalance(pipe);
  const { capUpdateValue, parentId } = pipe;
  let capacity = assertSafeAmount(pipe.capacity);
  if (capUpdateValue !== undefined) {
    const credit = assertSafeAmount(capUpdateValue * (opts.occurrences ?? 1));
    const remaining = assertSafeAmount(capacity - pipe.spent);
    capacity = assertSafeAmount(remaining + credit);
  }

  const fed = parentId === undefined ? balance : retainedSettlementFunding(balance, capacity);
  const fedDelta = balance - fed;
  const parentTransfer = parentId !== undefined && fedDelta !== 0 ? { parentId, fedDelta } : undefined;
  const patch: PipeRulePatch = { fed, spent: 0 };
  // Inner pipes can switch to a timed rule without resetting their tracked spending.
  if (parentId !== undefined) patch.balancePeriodStart = opts.now;
  if (capUpdateValue !== undefined) patch.capacity = capacity;

  if (pipe.pendingFedAdjustment !== undefined) {
    patch.pendingFedAdjustment = 0;
  }

  if (pipe.rule === "cron" && pipe.cronInterval && pipe.cronNextDate != null) {
    patch.cronNextDate = computeCronNextDate(
      pipe.cronNextDate,
      pipe.cronInterval.interval,
      pipe.cronInterval.unit,
      opts.now,
    );
  }

  return { patch, parentTransfer };
}

export function splitEvenly<TPipeId extends string>(
  children: { id: TPipeId; capacity?: number; fed?: number }[],
  budget: number,
): { childId: TPipeId; amount: number }[] {
  if (budget === 0 || children.length === 0) return [];

  if (budget < 0) {
    const share = Math.trunc(budget / children.length);
    const remainder = budget - share * children.length;
    return children.map((child, index) => ({
      childId: child.id,
      amount: share + (index < Math.abs(remainder) ? -1 : 0),
    }));
  }

  const withShortfall = children.map((c) => ({
    id: c.id,
    shortfall:
      c.capacity !== undefined
        ? Math.max(0, c.capacity - (c.fed ?? 0))
        : Infinity,
  }));
  withShortfall.sort((a, b) => a.shortfall - b.shortfall);

  const allocations = new Map<TPipeId, number>();
  let remaining = budget;
  let eligible = withShortfall.filter((child) => child.shortfall > 0);

  while (remaining > 0 && eligible.length > 0) {
    const fairShare = Math.floor(remaining / eligible.length);
    if (fairShare === 0) {
      for (const child of eligible.slice(0, remaining)) {
        allocations.set(child.id, (allocations.get(child.id) ?? 0) + 1);
      }
      break;
    }

    const capped = eligible.find(
      (child) => child.shortfall - (allocations.get(child.id) ?? 0) < fairShare,
    );
    if (capped) {
      allocations.set(
        capped.id,
        (allocations.get(capped.id) ?? 0) + capped.shortfall,
      );
      remaining -= capped.shortfall;
      eligible = eligible.filter((child) => child.id !== capped.id);
      continue;
    }

    const baseAllocated = fairShare * eligible.length;
    remaining -= baseAllocated;
    for (const child of eligible) {
      allocations.set(child.id, (allocations.get(child.id) ?? 0) + fairShare);
    }
    eligible = eligible.filter(
      (child) => child.shortfall > (allocations.get(child.id) ?? 0),
    );
  }

  return withShortfall.flatMap((child) => {
    const amount = allocations.get(child.id) ?? 0;
    return amount > 0 ? [{ childId: child.id, amount }] : [];
  });
}

export function shouldTriggerPipeRule(
  rule: string | undefined,
  spentDelta: number,
  resultingSpent: number,
  capacity: number,
): boolean {
  if (spentDelta === 0) return false;
  if (rule === "instant_settlement") return true;
  return rule === "spend_overflow" && spentDelta > 0 && resultingSpent >= capacity;
}

export function calculatePipeAllocations<TPipeId extends string>(
  parentFed: number,
  children: {
    id: TPipeId;
    priority: number;
    capacity?: number;
    fed?: number;
  }[],
): { childId: TPipeId; amount: number }[] {
  if (parentFed === 0 || children.length === 0) return [];

  const groups = new Map<number, typeof children>();
  for (const child of children) {
    const group = groups.get(child.priority) ?? [];
    group.push(child);
    groups.set(child.priority, group);
  }

  const sortedPriorities = [...groups.keys()].sort((a, b) =>
    parentFed > 0 ? a - b : b - a,
  );
  const allocations: { childId: TPipeId; amount: number }[] = [];
  let remaining = parentFed;

  for (const priority of sortedPriorities) {
    if (remaining === 0) break;
    const group = groups.get(priority)!;
    const groupAllocations = splitEvenly(group, remaining);
    for (const alloc of groupAllocations) {
      allocations.push(alloc);
      remaining -= alloc.amount;
    }
  }

  return allocations;
}

export function buildChildrenMap<
  TPipe extends { _id: string; parentId?: string },
>(pipes: readonly TPipe[]): Map<TPipe["_id"], TPipe[]> {
  const map = new Map<TPipe["_id"], TPipe[]>();
  for (const pipe of pipes) {
    if (pipe.parentId) {
      const siblings = map.get(pipe.parentId) ?? [];
      siblings.push(pipe);
      map.set(pipe.parentId, siblings);
    }
  }
  return map;
}

/** Resolve the full structural tree across funding modes, rejecting missing or cyclic ancestry. */
export function findAccountingTree<Pipe extends { _id: string; parentId?: string }>(
  pipes: readonly Pipe[], memberId: Pipe["_id"],
): Pipe[] | undefined {
  const byId = new Map(pipes.map(pipe => [pipe._id, pipe]));
  let root = byId.get(memberId);
  while (root?.parentId) {
    byId.delete(root._id);
    root = byId.get(root.parentId);
  }
  if (!root) return undefined;
  const children = buildChildrenMap(pipes);
  const tree = [root];
  for (const pipe of tree) tree.push(...(children.get(pipe._id) ?? []));
  return tree;
}

type PipeTotals = {
  capacity: number;
  spent: number;
  fed: number;
  pendingFedAdjustment?: number;
};

/** Catalog children already include their descendants. Subtract each direct child once. */
export function ownPipeSpending(totalSpent: number, children: readonly { spent: number }[]) {
  return totalSpent - children.reduce((sum, child) => sum + child.spent, 0);
}

export function computePipeDerivedValues(
  pipe: Partial<PipeTotals>,
  children: readonly Partial<PipeTotals>[],
): PipeTotals {
  let capacity = pipe.capacity ?? 0;
  let spent = pipe.spent ?? 0;
  let fed = pipe.fed ?? 0;
  let pendingFedAdjustment = pipe.pendingFedAdjustment ?? 0;

  for (const child of children) {
    capacity += child.capacity ?? 0;
    spent += child.spent ?? 0;
    fed += child.fed ?? 0;
    pendingFedAdjustment += child.pendingFedAdjustment ?? 0;
  }

  return {
    capacity,
    spent,
    fed,
    ...(pendingFedAdjustment === 0 ? {} : { pendingFedAdjustment }),
  };
}

type PipeNode<TPipeId extends string> = Partial<PipeTotals> & {
  _id: TPipeId;
  parentId?: TPipeId;
};

export function computePipeTree<TPipeId extends string>(
  pipes: readonly PipeNode<TPipeId>[],
): Map<TPipeId, PipeTotals> {
  const childrenByParent = buildChildrenMap(pipes);
  const computed = new Map<TPipeId, PipeTotals>();

  function computePipe(pipe: PipeNode<TPipeId>): PipeTotals {
    const existing = computed.get(pipe._id);
    if (existing) return existing;
    const children = (childrenByParent.get(pipe._id) ?? []).map(computePipe);
    const result = computePipeDerivedValues(pipe, children);
    computed.set(pipe._id, result);
    return result;
  }

  for (const pipe of pipes) {
    computePipe(pipe);
  }

  return computed;
}

export type FundingMovement<Id extends string> = { from: Id; to: Id; amountCents: number };

type ReconciliationState<TPipeId extends string> = {
  movements: FundingMovement<TPipeId>[];
  childrenByParent: Map<
    TPipeId,
    { _id: TPipeId; priority: number; capacity?: number }[]
  >;
  computed: Map<TPipeId, PipeTotals>;
  fedById: Map<TPipeId, number>;
  subtreeFedById: Map<TPipeId, number>;
};

function collectExcess<TPipeId extends string>(
  nodeId: TPipeId,
  state: ReconciliationState<TPipeId>,
  isRoot: boolean,
): { retainedFed: number; excess: number } {
  const children = state.childrenByParent.get(nodeId) ?? [];
  let nodeFed = state.fedById.get(nodeId) ?? 0;
  let descendantsFed = 0;

  for (const child of children) {
    const childResult = collectExcess(child._id, state, false);
    if (childResult.excess > 0) {
      state.movements.push({ from: child._id, to: nodeId, amountCents: assertSafeAmount(childResult.excess) });
    }
    nodeFed += childResult.excess;
    descendantsFed += childResult.retainedFed;
  }

  const totalFed = nodeFed + descendantsFed;
  const capacity = state.computed.get(nodeId)?.capacity;
  const excess =
    !isRoot && capacity !== undefined ? Math.max(0, totalFed - capacity) : 0;

  state.fedById.set(nodeId, nodeFed - excess);
  state.subtreeFedById.set(nodeId, totalFed - excess);

  return { retainedFed: totalFed - excess, excess };
}

function distributeFed<TPipeId extends string>(
  nodeId: TPipeId,
  state: ReconciliationState<TPipeId>,
  isRoot: boolean,
): void {
  const rawChildren = state.childrenByParent.get(nodeId);
  if (!rawChildren || rawChildren.length === 0) return;

  const children = rawChildren.map((child) => ({
    id: child._id,
    priority: child.priority,
    capacity: state.computed.get(child._id)?.capacity ?? child.capacity,
    currentFed: state.subtreeFedById.get(child._id) ?? 0,
  }));
  const childById = new Map(children.map((child) => [child.id, child]));
  const available = state.fedById.get(nodeId) ?? 0;

  if (available > 0 || (available < 0 && isRoot)) {
    const allocations = calculatePipeAllocations(
      available,
      children.map((child) => ({
        id: child.id,
        priority: child.priority,
        capacity: child.capacity,
        fed: child.currentFed,
      })),
    );

    let totalAllocated = 0;
    for (const allocation of allocations) {
      if (allocation.amount === 0) continue;
      const child = childById.get(allocation.childId)!;
      const amount = assertSafeAmount(allocation.amount);
      state.movements.push(amount > 0
        ? { from: nodeId, to: child.id, amountCents: amount }
        : { from: child.id, to: nodeId, amountCents: -amount });
      state.fedById.set(
        allocation.childId,
        (state.fedById.get(allocation.childId) ?? 0) + allocation.amount,
      );
      state.subtreeFedById.set(
        allocation.childId,
        child.currentFed + allocation.amount,
      );
      totalAllocated += allocation.amount;
    }
    state.fedById.set(nodeId, available - totalAllocated);
  }

  for (const child of children) {
    distributeFed(child.id, state, false);
  }
}

type FundingPipe<Id extends string> = {
  _id: Id;
  parentId?: Id;
  fundingMode?: FundingMode;
  priority: number;
  capacity?: number;
  fed?: number;
};

export function fundingBranches<Id extends string, Pipe extends FundingPipe<Id>>(
  pipes: readonly Pipe[], distributeFrom?: Id,
) {
  // Each manual pipe starts a separate funding tree. Its automatic children
  // still reconcile locally, while the original hierarchy retains all balances.
  return pipes.map(pipe =>
    pipe.parentId !== distributeFrom && pipeFundingMode(pipe) === "manual" ? { ...pipe, parentId: undefined } : pipe,
  );
}

export function recalculatePipes<Id extends string>(pipes: readonly FundingPipe<Id>[]) {
  return reconcileFunding(pipes).updates;
}

/** Preserve every nonzero edge crossing, even when later steps cancel a pipe's net change. */
export function reconcileFunding<TPipeId extends string>(pipes: readonly FundingPipe<TPipeId>[]) {
  const fundingForest = fundingBranches(pipes);
  const computed = computePipeTree(fundingForest);
  const childrenByParent = buildChildrenMap(fundingForest);

  const fedById = new Map<TPipeId, number>();
  const rootIds: TPipeId[] = [];

  for (const pipe of fundingForest) {
    fedById.set(pipe._id, pipe.fed ?? 0);
    if (!pipe.parentId) {
      rootIds.push(pipe._id);
    }
  }

  const state: ReconciliationState<TPipeId> = {
    childrenByParent,
    computed,
    fedById,
    subtreeFedById: new Map(),
    movements: [],
  };

  for (const rootId of rootIds) collectExcess(rootId, state, true);
  for (const rootId of rootIds) distributeFed(rootId, state, true);

  const updates = pipes.map((p) => ({ _id: p._id, fed: fedById.get(p._id) ?? 0 }));
  return { updates, movements: state.movements };
}
