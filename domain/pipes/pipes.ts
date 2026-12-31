import { assertSafeAmount } from "../money";
import { computeCronNextDate, type CronUnit } from "../scheduling";
import type { PipeRule } from "./rules";

export type FundingMode = "manual" | "automatic";

type CurrentBalances = { fed: number; spent: number };

/** Pending adjustments only offset spending once the pipe settles. */
export function currentBalance({ fed, spent }: CurrentBalances): number {
  return assertSafeAmount(assertSafeAmount(fed) - assertSafeAmount(spent));
}

export function availableFunding(pipe: CurrentBalances): number {
  return Math.max(0, currentBalance(pipe));
}

export function outstandingDebt(pipe: CurrentBalances): number {
  return Math.max(0, -currentBalance(pipe));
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

type FundingTarget<Id extends string> = { id: Id; capacity?: number; fed?: number };

function safeCents(amount: bigint) {
  return assertSafeAmount(Number(amount));
}

function targetShortfall({ capacity = 0, fed = 0 }: FundingTarget<string>) {
  const difference = BigInt(assertSafeAmount(capacity)) - BigInt(assertSafeAmount(fed));
  return difference > 0n ? difference : 0n;
}

export function splitEvenly<Id extends string>(children: FundingTarget<Id>[], budget: number) {
  return splitShortfalls(
    children.map(child => ({ id: child.id, shortfall: targetShortfall(child) })),
    BigInt(assertSafeAmount(budget)),
  );
}

function splitShortfalls<Id extends string>(
  children: { id: Id; shortfall: bigint }[],
  budget: bigint,
): { childId: Id; amount: number }[] {
  if (budget === 0n || children.length === 0) return [];

  if (budget < 0n) {
    const count = BigInt(children.length);
    const share = budget / count;
    const remainder = Number(-budget % count);
    return children.map((child, index) => ({
      childId: child.id,
      amount: safeCents(share - (index < remainder ? 1n : 0n)),
    }));
  }

  const sorted = [...children].sort((a, b) => a.shortfall < b.shortfall ? -1 : a.shortfall > b.shortfall ? 1 : 0);
  const allocations: { childId: Id; amount: number }[] = [];
  let remaining = budget;
  // Fill the smallest shortfalls first. Rounding up gives earlier children
  // the remainder cents, and each child receives at most its shortfall.
  for (let i = 0; i < sorted.length && remaining > 0n; i++) {
    const { id, shortfall } = sorted[i];
    const count = BigInt(sorted.length - i);
    const share = (remaining + count - 1n) / count;
    const amount = shortfall < share ? shortfall : share;
    if (amount === 0n) continue;
    allocations.push({ childId: id, amount: safeCents(amount) });
    remaining -= amount;
  }
  return allocations;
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

export function calculatePipeAllocations<Id extends string>(
  parentFed: number,
  children: (FundingTarget<Id> & { priority: number })[],
) {
  return allocateByPriority(
    BigInt(assertSafeAmount(parentFed)),
    children.map(child => ({ id: child.id, priority: child.priority, shortfall: targetShortfall(child) })),
  );
}

function allocateByPriority<TPipeId extends string>(
  parentFed: bigint,
  children: { id: TPipeId; priority: number; shortfall: bigint }[],
): { childId: TPipeId; amount: number }[] {
  if (parentFed === 0n || children.length === 0) return [];

  const groups = new Map<number, typeof children>();
  for (const child of children) {
    const group = groups.get(child.priority) ?? [];
    group.push(child);
    groups.set(child.priority, group);
  }

  const sortedPriorities = [...groups.keys()].sort((a, b) =>
    parentFed > 0n ? a - b : b - a,
  );
  const allocations: { childId: TPipeId; amount: number }[] = [];
  let remaining = parentFed;

  for (const priority of sortedPriorities) {
    if (remaining === 0n) break;
    const group = groups.get(priority)!;
    const groupAllocations = splitShortfalls(group, remaining);
    for (const alloc of groupAllocations) {
      allocations.push(alloc);
      remaining -= BigInt(alloc.amount);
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

// A loan can temporarily push a parent's balance outside the safe integer
// range. Keep both passes exact until each movement and final balance is known.
type ReconciliationState<Id extends string> = {
  movements: FundingMovement<Id>[];
  childrenByParent: Map<Id, FundingPipe<Id>[]>;
  fedById: Map<Id, bigint>;
  shortfallById: Map<Id, bigint>;
};

function collectExcess<Id extends string>(
  pipe: FundingPipe<Id>,
  state: ReconciliationState<Id>,
): bigint {
  let fed = state.fedById.get(pipe._id)!;
  let demand = BigInt(assertSafeAmount(pipe.capacity ?? 0));
  for (const child of state.childrenByParent.get(pipe._id) ?? []) {
    const excess = collectExcess(child, state);
    if (excess > 0n) {
      state.movements.push({ from: child._id, to: pipe._id, amountCents: safeCents(excess) });
    }
    fed += excess;
    // After collection each child needs only its remaining subtree shortfall.
    demand += state.shortfallById.get(child._id)!;
  }
  const excess = pipe.parentId && fed > demand ? fed - demand : 0n;
  state.fedById.set(pipe._id, fed - excess);
  state.shortfallById.set(pipe._id, demand > fed ? demand - fed : 0n);
  return excess;
}

function distributeFed<Id extends string>(
  pipe: FundingPipe<Id>,
  state: ReconciliationState<Id>,
): void {
  const children = state.childrenByParent.get(pipe._id);
  if (!children) return;

  let available = state.fedById.get(pipe._id)!;
  if (available > 0n || (available < 0n && !pipe.parentId)) {
    const allocations = allocateByPriority(
      available,
      children.map(child => ({
        id: child._id,
        priority: child.priority,
        shortfall: state.shortfallById.get(child._id)!,
      })),
    );
    for (const { childId, amount } of allocations) {
      if (amount === 0) continue;
      state.movements.push(amount > 0
        ? { from: pipe._id, to: childId, amountCents: amount }
        : { from: childId, to: pipe._id, amountCents: -amount });
      const delta = BigInt(amount);
      state.fedById.set(childId, state.fedById.get(childId)! + delta);
      available -= delta;
    }
    state.fedById.set(pipe._id, available);
  }

  for (const child of children) distributeFed(child, state);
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
  const roots = fundingForest.filter(pipe => !pipe.parentId);
  const state: ReconciliationState<TPipeId> = {
    childrenByParent: buildChildrenMap(fundingForest),
    fedById: new Map(fundingForest.map(pipe => [pipe._id, BigInt(assertSafeAmount(pipe.fed ?? 0))])),
    shortfallById: new Map(),
    movements: [],
  };

  for (const root of roots) collectExcess(root, state);
  for (const root of roots) distributeFed(root, state);

  const updates = pipes.map(({ _id }) => ({ _id, fed: safeCents(state.fedById.get(_id)!) }));
  return { updates, movements: state.movements };
}
