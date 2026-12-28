import type { HistoryFilters } from "@features/transactions/history/data/history-filters";

export type HistoryFilterState = {
  /** Null follows the current UTC month until the first valid change. An empty object means Clear. */
  applied: HistoryFilters | null;
  /** Changes withheld from the feed while the edited range is inverted. */
  pending: Partial<HistoryFilters>;
};

export function hasInvertedDates({ fromDate, toDate }: HistoryFilters) {
  return fromDate !== undefined && toDate !== undefined && fromDate > toDate;
}

export function getFilterDraft(state: HistoryFilterState, defaultFilters: HistoryFilters) {
  return { ...(state.applied ?? defaultFilters), ...state.pending };
}

export function updateHistoryFilters(
  state: HistoryFilterState,
  defaultFilters: HistoryFilters,
  change: Partial<HistoryFilters>,
): HistoryFilterState {
  const previous = getFilterDraft(state, defaultFilters);
  const next = { ...previous, ...change };
  if (
    next.fromDate === previous.fromDate &&
    next.toDate === previous.toDate &&
    next.title === previous.title &&
    next.allocations === previous.allocations &&
    next.pipeIds === previous.pipeIds
  ) {
    return state;
  }
  if (hasInvertedDates(next)) return { ...state, pending: { ...state.pending, ...change } };
  return { applied: next, pending: {} };
}

export function utcDayBoundary(day: Date, boundary: "start" | "end") {
  const date = new Date(day);
  return boundary === "start" ? date.setUTCHours(0, 0, 0, 0) : date.setUTCHours(23, 59, 59, 999);
}
