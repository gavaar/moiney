import { assertSafeAmount } from "../money";

type Balances = { capacity: number; fed: number; spent: number };

export function remainingCapacity({ capacity, fed, spent }: Balances) {
  if (capacity === 0) return null;
  if (capacity > 0) {
    return { kind: "budget", remainingCents: assertSafeAmount(capacity - spent) } as const;
  }

  // Only a negative current balance uses credit. Pending adjustments apply at settlement.
  const limitCents = -capacity;
  const debtCents = Math.max(0, assertSafeAmount(spent - fed));
  return { kind: "loan", limitCents, debtCents, remainingCents: limitCents - debtCents } as const;
}
