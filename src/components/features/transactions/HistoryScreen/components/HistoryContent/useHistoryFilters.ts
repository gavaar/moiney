import { useEffect, useEffectEvent, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import type { HistoryFilters } from "@features/transactions/history/data/history-filters";
import { INVERTED_DATE_RANGE_MESSAGE, TITLE_FILTER_DELAY_MS } from "./history-filters.config";
import {
  getFilterDraft,
  hasInvertedDates,
  type HistoryFilterState,
  updateHistoryFilters,
  utcDayBoundary,
} from "./history-filters.helpers";

export function useHistoryFilters(monthStart: number) {
  const [state, setState] = useState<HistoryFilterState>({ applied: null, pending: {} });
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const defaultFilters = { fromDate: monthStart };
  const draft = getFilterDraft(state, defaultFilters);

  function update(change: Partial<HistoryFilters>) {
    setState(current => updateHistoryFilters(current, defaultFilters, change));
  }

  const settleTitle = useEffectEvent((text: string) => {
    update({ title: text.trim().toLowerCase() || undefined });
  });

  useEffect(() => {
    if (titleDraft === null) return;
    const timer = setTimeout(() => settleTitle(titleDraft), TITLE_FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [titleDraft]);

  function clear() {
    setTitleDraft(null);
    setState({ applied: {}, pending: {} });
  }

  return {
    activeFilters: state.applied ?? defaultFilters,
    controls: {
      title: titleDraft ?? "",
      allocations: draft.allocations,
      pipeIds: draft.pipeIds ?? [],
      fromDate: draft.fromDate === undefined ? null : new Date(draft.fromDate),
      toDate: draft.toDate === undefined ? null : new Date(draft.toDate),
      dateError: hasInvertedDates(draft) ? INVERTED_DATE_RANGE_MESSAGE : null,
      setTitle: setTitleDraft,
      setAllocations: (allocations: HistoryFilters["allocations"]) => update({ allocations }),
      setPipes: (ids: Id<"pipes">[]) => update({ pipeIds: ids.length ? ids : undefined }),
      setFromDate: (day: Date) => update({ fromDate: utcDayBoundary(day, "start") }),
      setToDate: (day: Date) => update({ toDate: utcDayBoundary(day, "end") }),
      clear,
    },
  };
}
