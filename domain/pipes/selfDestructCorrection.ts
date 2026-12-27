import { monthlyCaptureWindow } from "../scheduling";
import { computePipeTree, recalculatePipes, type FundingMode } from "./pipes";
import type { SettlementBalance, SettlementEvent } from "../events";

/** The old job already credited the post-coverage net. Undo only the consolidation. */
export function selfDestructCorrection(event: SettlementEvent, credited: number) {
  const { before, after, coverage } = event;
  if (event.cause !== "self_destruct" || event.parentTransfer ||
      after.fed !== credited || after.capacity !== before.capacity ||
      after.spent !== 0 || after.pendingFedAdjustment !== 0) return null;
  if (![...Object.values(before), credited].every(Number.isSafeInteger)) return null;

  if (coverage) {
    // These jobs predate funding-based coverage. Validate the original capacity-based claim.
    const demand = before.spent - before.capacity;
    const available = coverage.before.fed - coverage.before.spent;
    if (![coverage.before.fed, coverage.before.spent, demand, available].every(Number.isSafeInteger) ||
        coverage.amountCents !== Math.max(0, Math.min(demand, available))) return null;
  }

  const spent = before.spent - (coverage?.amountCents ?? 0);
  const pendingFedAdjustment = before.pendingFedAdjustment;
  if (spent === 0 && pendingFedAdjustment === 0) return null;

  const funded = before.fed + pendingFedAdjustment;
  const fed = before.fed - credited;
  if (![spent, funded, fed].every(Number.isSafeInteger) || funded - spent !== credited) return null;
  return { fed, spent, pendingFedAdjustment };
}

/** Settlement months turn over on the first at 05:00 UTC, including on delayed runs. */
export function settlementMonthStart(now: number) {
  const { cutoff, periodEnd } = monthlyCaptureWindow(now);
  return now < cutoff ? monthlyCaptureWindow(periodEnd - 1).cutoff : cutoff;
}

type Balances = Pick<SettlementBalance, "fed" | "spent" | "pendingFedAdjustment">;
type LivePipe<Id extends string> = {
  _id: Id;
  parentId?: Id;
  fundingMode?: FundingMode;
  capacity: number;
  priority: number;
  fed: number;
  spent: number;
  pendingFedAdjustment?: number;
};

/** Plan patches for the parent's complete tree, or return null if redistribution cannot preserve safe, exact cents. */
export function correctedTreeBalances<Id extends string>(
  tree: LivePipe<Id>[], parent: LivePipe<Id>, delta: Balances,
) {
  const fed = parent.fed + delta.fed;
  const spent = parent.spent + delta.spent;
  const pendingFedAdjustment = (parent.pendingFedAdjustment ?? 0) + delta.pendingFedAdjustment;
  if (![fed, spent, pendingFedAdjustment].every(Number.isSafeInteger)) return null;
  const restored = tree.map(pipe => pipe._id === parent._id ? { ...pipe, fed } : pipe);
  const updatesById = new Map(recalculatePipes(restored).map(update => [update._id, update]));
  const corrected = [];
  const changes = [];
  let fundingChange = 0n;
  for (const pipe of tree) {
    const update = updatesById.get(pipe._id);
    if (!update || !Number.isSafeInteger(pipe.fed) || !Number.isSafeInteger(update.fed)) return null;
    fundingChange += BigInt(update.fed) - BigInt(pipe.fed);
    const isParent = pipe._id === parent._id;
    const patch = isParent ? { ...update, spent, pendingFedAdjustment } : update;
    corrected.push({ ...pipe, ...patch });
    if (isParent || update.fed !== pipe.fed) changes.push(patch);
  }
  if (fundingChange !== BigInt(delta.fed)) return null;
  const totals = computePipeTree(corrected);
  for (const balances of totals.values()) {
    if (!Object.values(balances).every(Number.isSafeInteger)) return null;
  }
  return changes;
}
