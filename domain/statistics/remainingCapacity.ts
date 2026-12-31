import { assertSafeAmount } from "../money";
import { outstandingDebt } from "../pipes";

type Balances = { capacity: number; fed: number; spent: number };

export function remainingCapacity({ capacity, fed, spent }: Balances) {
  if (capacity === 0) return null;
  if (capacity > 0) {
    return { kind: "budget", remainingCents: assertSafeAmount(capacity - spent) } as const;
  }

  const limitCents = -capacity;
  const debtCents = outstandingDebt({ fed, spent });
  return { kind: "loan", limitCents, debtCents, remainingCents: limitCents - debtCents } as const;
}
