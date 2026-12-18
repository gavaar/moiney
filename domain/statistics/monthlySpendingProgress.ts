/**
 * Compare net monthly spending with signed capacity through today, inclusive in UTC.
 * Only the month-end projection rounds to whole cents. Keep fractional cents for
 * target comparisons and recovery until the values are displayed.
 */
export function monthlySpendingProgress(capacityCents: number, spentCents: number, now: number) {
  const date = new Date(now);
  const elapsedDays = date.getUTCDate();
  const daysInMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();

  const dailyAverageCents = spentCents / elapsedDays;
  const projectedCents = Math.round(spentCents + dailyAverageCents * (daysInMonth - elapsedDays));
  const dailyTarget = capacityCents / daysInMonth;
  const targetToDate = capacityCents * elapsedDays / daysInMonth;
  const difference = targetToDate - spentCents;

  function allowanceRecovery() {
    if (capacityCents <= 0) return null;
    if (difference >= 0) return { status: "available" as const };

    // The accrued allowance must strictly exceed spending, including fractional cents.
    const firstPositiveDay = Math.floor(spentCents * daysInMonth / capacityCents) + 1;
    return firstPositiveDay <= daysInMonth
      ? { status: "recovering" as const, days: firstPositiveDay - elapsedDays }
      : { status: "exhausted" as const };
  }

  return {
    pace: { elapsedDays, dailyAverageCents, projectedCents },
    target: { capacityCents, spentCents, dailyTarget, targetToDate, difference, recovery: allowanceRecovery() },
  };
}
