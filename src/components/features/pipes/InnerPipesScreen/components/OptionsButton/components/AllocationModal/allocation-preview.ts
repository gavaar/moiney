import { parseMoney } from "@domain/money";
import { availableFunding, findAccountingTree, previewFundingAllocation, type FundingAllocation } from "@domain/pipes";
import { ownBalances } from "@features/pipes/data/ownBalances";
import type { PipeModel } from "@features/pipes/data/pipes";
import { formatAmount } from "@/lib/format";

type PipeId = PipeModel["id"];
type Preview = {
  from?: string;
  to?: string;
  command?: FundingAllocation<PipeId>;
  error?: string;
  warnings: string[];
};

export function allocationTree(catalog: readonly PipeModel[], pipeId: PipeId) {
  return findAccountingTree([...ownBalances(catalog).values()], pipeId) ?? [];
}

type AllocationTree = ReturnType<typeof allocationTree>;
type Endpoint = AllocationTree[number];

function funding(endpoint: Endpoint, after?: { own: number; total: number }) {
  const balance = (before: number, after?: number) =>
    after === undefined || before === after ? formatAmount(before) : `${formatAmount(before)} → ${formatAmount(after)}`;
  const details = [`Own funding ${balance(endpoint.fed, after?.own)}`];
  if (endpoint.fed !== endpoint.pipe.fed || after?.own !== after?.total) {
    details.push(`Total ${balance(endpoint.pipe.fed, after?.total)}`);
  }
  if (endpoint.capacity > 0) details.push(`Target ${formatAmount(endpoint.capacity)}`);
  if (endpoint.capacity < 0) details.push(`Borrowing limit ${formatAmount(-endpoint.capacity)}`);
  return details.join(" · ");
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
  return {
    command,
    from: funding(source, outcome.from),
    to: funding(destination, outcome.to),
    warnings,
  };
}
