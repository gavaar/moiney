import { formatAmount } from "@/lib/format";

/** Only an exact match is on target, even when the gap is smaller than a cent. */
export function repaymentProgress(difference: number) {
  if (difference === 0) return { displayValue: formatAmount(0), description: "on target" };

  const direction = difference < 0 ? "behind" : "ahead";
  if (Math.abs(difference) < 1) {
    const gap = `${formatAmount(1)} ${direction}`;
    return { displayValue: `<${gap}`, description: `less than ${gap}` };
  }

  const cents = Math.round(difference);
  return {
    displayValue: formatAmount(cents),
    description: `${formatAmount(Math.abs(cents))} ${direction}`,
  };
}

export function capacityComparison(capacity: number, spent: number) {
  const difference = capacity - spent;
  const amount = formatAmount(Math.abs(difference));
  if (capacity < 0) {
    if (difference === 0) return "exactly at the repayment target";
    return `${amount} ${difference < 0 ? "short of" : "beyond"} the repayment target`;
  }

  if (difference === 0) return "exactly at capacity";
  return `${amount} ${difference < 0 ? "above" : "below"} capacity`;
}
