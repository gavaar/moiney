import { parseMoney } from "@domain/money";
import { availableFunding, findAccountingTree, previewFundingAllocation, type FundingAllocation } from "@domain/pipes";
import { ownBalances } from "@features/pipes/data/ownBalances";
import type { PipeModel } from "@features/pipes/data/pipes";
import { formatAmount } from "@/lib/format";

type PipeId = PipeModel["id"];

/**
 * Only actionable previews can be acknowledged. The key covers the request and all
 * displayed consequences, so editing the optional description preserves acceptance.
 */
type Preview = {
  from?: string;
  to?: string;
  warnings: string[];
} & (
  | { command?: never; confirmationKey?: never; error?: string }
  | {
    command: FundingAllocation<PipeId> & { expectedCapacityMovedCents: number };
    confirmationKey: string;
    error?: never;
  }
);

export function allocationTree(catalog: readonly PipeModel[], pipeId: PipeId) {
  return findAccountingTree([...ownBalances(catalog).values()], pipeId) ?? [];
}

type AllocationTree = ReturnType<typeof allocationTree>;
type Endpoint = AllocationTree[number];

function capacityLabel(capacity: number) {
  if (capacity === 0) return "Capacity";
  return capacity > 0 ? "Target" : "Borrowing limit";
}

function funding(endpoint: Endpoint, after?: { own: number; total: number; capacity: number }) {
  const balance = (before: number, after?: number) =>
    after === undefined || before === after ? formatAmount(before) : `${formatAmount(before)} → ${formatAmount(after)}`;
  const details = [`Own funding ${balance(endpoint.fed, after?.own)}`];
  if (endpoint.fed !== endpoint.pipe.fed || after?.own !== after?.total) {
    details.push(`Total ${balance(endpoint.pipe.fed, after?.total)}`);
  }
  const before = endpoint.capacity;
  const next = after?.capacity ?? before;
  if (before !== 0 || next !== 0) {
    const label = capacityLabel(before);
    details.push(label === capacityLabel(next)
      ? `${label} ${balance(Math.abs(before), Math.abs(next))}`
      : `${label} ${formatAmount(Math.abs(before))} → ${capacityLabel(next)} ${formatAmount(Math.abs(next))}`);
  }
  return details.join(" · ");
}

function capacityWarnings({ capacity, pipe, spent }: Endpoint, next: number) {
  const warnings: string[] = [];
  if (next === capacity) return warnings;

  const name = pipe.name;
  if (next === 0) {
    warnings.push(`${name}’s capacity will be zero.`);
  } else if (next < 0 && capacity >= 0) {
    warnings.push(`${name} will become a loan with a borrowing limit of ${formatAmount(-next)}.`);
  } else if (next > 0 && capacity < 0) {
    warnings.push(`${name} will become a budget with a target of ${formatAmount(next)}.`);
  } else if (next < 0) {
    warnings.push(`${name}’s borrowing limit will change from ${formatAmount(-capacity)} to ${formatAmount(-next)}.`);
  }
  if (next >= 0 && next < capacity && spent > next) {
    warnings.push(`${name}’s spending of ${formatAmount(spent)} exceeds the new capacity of ${formatAmount(next)}.`);
  }
  return warnings;
}

function redistributionDetail(destination: Endpoint, amount: number, after: { own: number; debt: number }, unchanged: boolean) {
  const retained = after.own - destination.fed;
  const name = destination.pipe.name;
  if (retained < 0 || retained >= amount) return "The preview includes these changes.";
  if (after.debt > 0) {
    const debt = formatAmount(after.debt);
    return retained === 0
      ? `${name}’s debt will stay at ${debt}.`
      : `${name}’s debt will fall by ${formatAmount(retained)} to ${debt}.`;
  }
  if (unchanged) return "All balances will stay the same.";
  return `${name} keeps ${formatAmount(retained)} of this allocation.`;
}

export function previewAllocation(tree: AllocationTree, from: string | null, to: string | null, amount: string): Preview {
  const source = tree.find(pipe => pipe._id === from);
  const destination = tree.find(pipe => pipe._id === to);
  const current: Preview = { warnings: [] };
  let available: number;
  try {
    available = source ? availableFunding(source) : 0;
    if (source) current.from = `${funding(source)} · ${formatAmount(available)} available`;
    if (destination) current.to = funding(destination);
  } catch {
    return { ...current, error: "These balances are too large to allocate safely." };
  }
  if (tree.some(pipe => pipe.deletionJobId)) return { ...current, error: "Wait for pipe deletion to finish before allocating." };
  if (tree.length < 2) return { ...current, error: "Add another pipe to this tree to allocate funding." };
  if (!amount) return current;
  let amountCents: number;
  try {
    amountCents = parseMoney(amount);
  } catch (error) {
    return { ...current, error: error instanceof Error ? error.message : "Enter a valid amount." };
  }
  if (amountCents <= 0) return { ...current, error: "Enter an amount greater than zero." };
  if (!source || !destination) return current;

  const command = { from: source._id, to: destination._id, amountCents };
  let outcome;
  try {
    outcome = previewFundingAllocation(tree, command);
  } catch {
    return { ...current, error: "These balances are too large to allocate safely." };
  }
  if ("error" in outcome) return { ...current, error: "Choose two different pipes in the same tree." };

  const warnings: string[] = [];
  const { capacityMovedCents } = outcome;
  if (!outcome.unchanged) {
    warnings.push(capacityMovedCents
      ? `This will also move ${formatAmount(capacityMovedCents)} of capacity from ${source.pipe.name} to ${destination.pipe.name}.`
      : "This moves funding only. Capacity will stay the same.");
    warnings.push(...capacityWarnings(source, outcome.from.capacity), ...capacityWarnings(destination, outcome.to.capacity));
  }
  if (amountCents > available) {
    warnings.push(`${source.pipe.name} has ${formatAmount(available)} available. This allocation exceeds it by ${formatAmount(amountCents - available)}.`);
  }
  if (outcome.overLimit) {
    warnings.push(`This would exceed the borrowing limit for ${source.pipe.name} by ${formatAmount(outcome.overLimit)}.`);
  }
  if (outcome.overTarget) {
    warnings.push(`This would exceed the funding target for ${destination.pipe.name} by ${formatAmount(outcome.overTarget)}.`);
  }
  if (outcome.redistributed) {
    const detail = redistributionDetail(destination, amountCents, outcome.to, outcome.unchanged);
    warnings.push(`Automatic funding will redistribute ${formatAmount(outcome.redistributed)}. ${detail}`);
  }
  const details = {
    from: funding(source, outcome.from),
    to: funding(destination, outcome.to),
    warnings,
  };
  if (outcome.unchanged) return details;
  const review = { ...details, command: { ...command, expectedCapacityMovedCents: capacityMovedCents } };
  return { ...review, confirmationKey: JSON.stringify(review) };
}
