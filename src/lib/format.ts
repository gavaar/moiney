const MONEY_FORMATTER = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "auto",
});

export function formatAmount(value: number | bigint): string {
  // Totals across several safe movements can exceed the exact range of a number.
  if (typeof value === "bigint") {
    const magnitude = value < 0n ? -value : value;
    const whole = (magnitude / 100n).toLocaleString("en-US");
    const fraction = String(magnitude % 100n).padStart(2, "0");
    return `${value < 0n ? "-" : ""}${whole}.${fraction}`;
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error("Money must be a safe integer amount");
  }
  return MONEY_FORMATTER.format(value / 100);
}

export function formatSignedAmount(value: number): string {
  const formatted = formatAmount(value);
  return value > 0 ? `+${formatted}` : formatted;
}
