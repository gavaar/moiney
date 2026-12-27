import { assertAmountLimit, assertSafeAmount } from "../money";
import { settlementBalance } from "./pipes";
import type { PipeRule } from "./rules";

type CoverageSource = { fed: number; spent: number; pendingFedAdjustment?: number; rule?: PipeRule };
type CoverageDonor = { fed: number; spent: number };

/** External payments offset source spending at settlement, but do not fund a donor. */
export function fundingShortfall(source: CoverageSource): number {
  return Math.max(0, -settlementBalance(source));
}

function demand(source: CoverageSource): number {
  const shortfall = fundingShortfall(source);
  return source.rule === "instant_settlement" ? 0 : shortfall;
}

export function availableContingencyFunding(donor: CoverageDonor): number {
  const available = assertSafeAmount(donor.fed) - assertSafeAmount(donor.spent);
  return Math.max(0, assertSafeAmount(available));
}

export function calculateContingencyCoverage(source: CoverageSource, donor: CoverageDonor): number {
  return Math.min(demand(source), availableContingencyFunding(donor));
}

/** An allocated share can exceed the transaction limit. Both resulting spending balances must fit. */
export function applyAllocatedCoverage(
  source: { spent: number },
  donor: { spent: number },
  amountCents: number,
) {
  const donorSpent = assertAmountLimit(donor.spent + amountCents);
  const sourceSpent = assertAmountLimit(source.spent - amountCents);
  return { sourceSpent, donorSpent };
}

export type ContingencyClaim<PipeId extends string> = CoverageSource & { sourceId: PipeId };

/** Caller groups one donor's claims by scheduled occurrence and priority first. */
export function allocateContingencyCoverage<PipeId extends string>(
  claims: readonly ContingencyClaim<PipeId>[], donor: CoverageDonor,
): { sourceId: PipeId; coverageCents: number }[] {
  if (new Set(claims.map(claim => claim.sourceId)).size !== claims.length) throw new Error("Duplicate contingency source");
  let remaining = availableContingencyFunding(donor);
  let active = claims.map(claim => ({ sourceId: claim.sourceId, demandCents: demand(claim) }))
    .filter(claim => claim.demandCents > 0)
    .sort((a, b) => a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0);
  const allocations = new Map<PipeId, number>();

  while (remaining > 0 && active.length > 0) {
    const share = Math.floor(remaining / active.length);
    const capped = active.filter(claim => claim.demandCents <= share);
    if (capped.length > 0) {
      for (const claim of capped) {
        allocations.set(claim.sourceId, claim.demandCents);
        remaining -= claim.demandCents;
      }
      active = active.filter(claim => claim.demandCents > share);
      continue;
    }
    const remainder = remaining % active.length;
    active.forEach((claim, index) => allocations.set(claim.sourceId, share + (index < remainder ? 1 : 0)));
    break;
  }
  return [...allocations].filter(([, amount]) => amount > 0)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([sourceId, coverageCents]) => ({ sourceId, coverageCents }));
}
