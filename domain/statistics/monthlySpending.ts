import { assertSafeAmount } from "../money";
import { canonicalizeTransactionTitle } from "../transactions/identity";

export type MonthlySpendingSummary = {
  totalIncomeCents: number;
  grossSpendingCents: number;
  refundCents: number;
  spendingTransactionCount: number;
  refundTransactionCount: number;
  largestSpendingTransactionCents: number;
  nextLargestSpendingCents?: number[];
  largestSpendingTransactions?: { title: string; amountCents: number }[];
};

export type TitleSpending = { title: string; count: number; netSpendingCents: number };

export function monthlyTitleSpending(transactions: (SpendingTransaction & { title: string })[]): TitleSpending[] {
  const totals = new Map<string, TitleSpending>();
  for (const transaction of transactions) {
    if (transaction.kind !== "expense") continue;
    const title = canonicalizeTransactionTitle(transaction.title);
    const previous = totals.get(title);
    totals.set(title, {
      title,
      count: (previous?.count ?? 0) + 1,
      netSpendingCents: (previous?.netSpendingCents ?? 0) - transaction.value,
    });
  }
  return [...totals.values()];
}

export function mergeTitleSpending(...pages: TitleSpending[][]): TitleSpending[] {
  const totals = new Map<string, TitleSpending>();
  for (const page of pages) for (const entry of page) {
    const previous = totals.get(entry.title);
    totals.set(entry.title, {
      title: entry.title,
      count: (previous?.count ?? 0) + entry.count,
      netSpendingCents: (previous?.netSpendingCents ?? 0) + entry.netSpendingCents,
    });
  }
  return [...totals.values()];
}

export function mostRepeatedTransaction(totals: TitleSpending[]): TitleSpending | null {
  return totals.filter((entry) => entry.count >= 2).sort((a, b) =>
    b.count - a.count || b.netSpendingCents - a.netSpendingCents || a.title.localeCompare(b.title)
  )[0] ?? null;
}

export type PipeSpending = { pipeId: string; netSpendingCents: number; externallyPaidCents?: number };
export type MonthlySpendingTotals = { netSpendingCents: number; externallyPaidCents: number };
export type MonthlyOffender = {
  pipeId: string;
  name: string;
  netSpendingCents: number;
  capacityCents: number;
  overageCents: number;
};

type SpendingPipe = { id: string; parentId?: string; name: string; capacity: number };

export function rankMonthlyOffenders(
  pipes: SpendingPipe[],
  spending: PipeSpending[],
): MonthlyOffender[] {
  const parents = new Set(pipes.map((pipe) => pipe.parentId));
  const totals = new Map<string, number>();
  for (const { pipeId, netSpendingCents } of spending) {
    totals.set(pipeId, (totals.get(pipeId) ?? 0) + netSpendingCents);
  }
  return pipes.flatMap((pipe) => {
    if (!pipe.parentId || parents.has(pipe.id)) return [];
    const netSpendingCents = totals.get(pipe.id) ?? 0;
    const capacityCents = Math.max(0, pipe.capacity);
    const overageCents = netSpendingCents - capacityCents;
    return overageCents > 0
      ? [{ pipeId: pipe.id, name: pipe.name, netSpendingCents, capacityCents, overageCents }]
      : [];
  }).sort((a, b) =>
    b.overageCents - a.overageCents ||
    b.netSpendingCents - a.netSpendingCents ||
    a.name.localeCompare(b.name) ||
    a.pipeId.localeCompare(b.pipeId)
  ).slice(0, 3);
}

export function monthlyPipeSpending(transactions: (SpendingTransaction & { from?: string; paidFrom?: string })[]): PipeSpending[] {
  const entries: PipeSpending[] = [];
  for (const transaction of transactions) {
    if (transaction.kind !== "expense" || !transaction.from) continue;
    entries.push({
      pipeId: transaction.from,
      netSpendingCents: -transaction.value,
      externallyPaidCents: transaction.paidFrom === undefined ? 0 : -transaction.value,
    });
  }
  return mergePipeSpending(entries);
}

function addSpending(total: MonthlySpendingTotals, entry: PipeSpending) {
  total.netSpendingCents = assertSafeAmount(total.netSpendingCents + entry.netSpendingCents);
  total.externallyPaidCents = assertSafeAmount(total.externallyPaidCents + (entry.externallyPaidCents ?? 0));
}

export function mergePipeSpending(...pages: PipeSpending[][]): PipeSpending[] {
  const totals = new Map<string, MonthlySpendingTotals>();
  for (const page of pages) for (const entry of page) {
    const total = totals.get(entry.pipeId) ?? { netSpendingCents: 0, externallyPaidCents: 0 };
    addSpending(total, entry);
    totals.set(entry.pipeId, total);
  }
  return Array.from(totals, ([pipeId, total]) => ({ pipeId, ...total }));
}

export function monthlySpendingForScope(entries: readonly PipeSpending[], scope: ReadonlySet<string>): MonthlySpendingTotals {
  const total = { netSpendingCents: 0, externallyPaidCents: 0 };
  for (const entry of entries) {
    if (scope.has(entry.pipeId)) addSpending(total, entry);
  }
  return total;
}

export function mergeMonthlySpending(a: MonthlySpendingSummary, b: MonthlySpendingSummary): MonthlySpendingSummary {
  const largest = [
    a.largestSpendingTransactionCents,
    ...(a.nextLargestSpendingCents ?? []),
    b.largestSpendingTransactionCents,
    ...(b.nextLargestSpendingCents ?? [])
  ]
    .filter((amount) => amount > 0).sort((left, right) => right - left).slice(0, 3);
  return {
    totalIncomeCents: a.totalIncomeCents + b.totalIncomeCents,
    grossSpendingCents: a.grossSpendingCents + b.grossSpendingCents,
    refundCents: a.refundCents + b.refundCents,
    spendingTransactionCount: a.spendingTransactionCount + b.spendingTransactionCount,
    refundTransactionCount: a.refundTransactionCount + b.refundTransactionCount,
    largestSpendingTransactionCents: largest[0] ?? 0,
    nextLargestSpendingCents: largest.slice(1),
    ...(a.largestSpendingTransactions && b.largestSpendingTransactions ? {
      largestSpendingTransactions: [...a.largestSpendingTransactions, ...b.largestSpendingTransactions]
        .sort((left, right) => right.amountCents - left.amountCents || left.title.localeCompare(right.title))
        .slice(0, 3),
    } : {}),
  };
}

type SpendingTransaction = {
  kind: "feed" | "expense" | "transfer";
  value: number;
  title?: string;
};

type FeedSnapshot = {
  parentId?: unknown;
  fed: number;
  spent: number;
  pendingFedAdjustment?: number;
  contributedFed?: number;
};

/** Each root must already include its descendants' balances. */
export function summarizeRootFeedSnapshot(pipes: readonly FeedSnapshot[]) {
  return pipes.reduce(
    (summary, pipe) => {
      if (pipe.parentId !== undefined) return summary;
      const spentFromFeed = pipe.spent - (pipe.pendingFedAdjustment ?? 0);
      summary.volumeCents += pipe.fed - spentFromFeed;
      summary.producedCents += (pipe.contributedFed ?? pipe.fed) - spentFromFeed;
      return summary;
    },
    { volumeCents: 0, producedCents: 0 },
  );
}

export function summarizeMonthlySpending(
  transactions: SpendingTransaction[],
): MonthlySpendingSummary {
  return transactions.reduce<MonthlySpendingSummary>(
    (summary, transaction) => {
      if (transaction.kind === "feed") {
        summary.totalIncomeCents += transaction.value;
        return summary;
      }
      if (transaction.kind !== "expense") return summary;

      if (transaction.value < 0) {
        const amount = -transaction.value;
        summary.grossSpendingCents += amount;
        summary.spendingTransactionCount += 1;
        const largest = [summary.largestSpendingTransactionCents, ...(summary.nextLargestSpendingCents ?? []), amount]
          .filter((value) => value > 0).sort((a, b) => b - a).slice(0, 3);
        summary.largestSpendingTransactionCents = largest[0] ?? 0;
        summary.nextLargestSpendingCents = largest.slice(1);
        if (transaction.title && summary.largestSpendingTransactions) {
          summary.largestSpendingTransactions = [
            ...summary.largestSpendingTransactions, {
              title: transaction.title, amountCents: amount,
            }
          ].sort((left, right) => right.amountCents - left.amountCents || left.title.localeCompare(right.title)).slice(0, 3);
        }
      } else {
        summary.refundCents += transaction.value;
        summary.refundTransactionCount += 1;
      }

      return summary;
    },
    {
      totalIncomeCents: 0,
      grossSpendingCents: 0,
      refundCents: 0,
      spendingTransactionCount: 0,
      refundTransactionCount: 0,
      largestSpendingTransactionCents: 0,
      nextLargestSpendingCents: [],
      largestSpendingTransactions: [],
    },
  );
}
