import { useIsFocused } from "expo-router/react-navigation";
import { useUtcMonthStart } from "@/lib/useUtcMonthStart";
import { MixedHistoryFeed } from "@features/transactions/history/MixedHistoryFeed/MixedHistoryFeed";
import { HistoryFilterControls } from "./components/HistoryFilterControls";
import { useHistoryFilters } from "./useHistoryFilters";

export function HistoryContent() {
  const monthStart = useUtcMonthStart(useIsFocused());
  const { activeFilters, controls } = useHistoryFilters(monthStart);

  return (
    <>
      <HistoryFilterControls {...controls} />
      <MixedHistoryFeed filters={activeFilters} />
    </>
  );
}
