import { Text, View } from "react-native";
import type { Id } from "@convex/_generated/dataModel";
import { usePipeCatalog } from "@features/pipes/context/PipeCatalogContext";
import { buildPipeTree, PipeTreeItem } from "@features/pipes/PipeTree";
import type { HistoryFilters } from "@features/transactions/history/data/history-filters";
import { Button } from "@ui/Button";
import { Input } from "@ui/Input";

const activityOptions = [
  { id: "any", label: "All activity" },
  { id: "all", label: "All allocations" },
  { id: "manual", label: "Manual allocations" },
  { id: "automatic", label: "Automatic allocations" },
] as const;

type Props = {
  title: string;
  allocations: HistoryFilters["allocations"];
  setAllocations: (mode: HistoryFilters["allocations"]) => void;
  pipeIds: readonly Id<"pipes">[];
  fromDate: Date | null;
  toDate: Date | null;
  dateError: string | null;
  setTitle: (title: string) => void;
  setPipes: (ids: Id<"pipes">[]) => void;
  setFromDate: (day: Date) => void;
  setToDate: (day: Date) => void;
  clear: () => void;
};

export function HistoryFilterControls({
  title, allocations, pipeIds, fromDate, toDate, dateError, setTitle, setAllocations, setPipes, setFromDate, setToDate, clear,
}: Props) {
  const { allPipes } = usePipeCatalog();

  return (
    <View className="gap-2 border-b border-border px-4 pb-3">
      <View className="flex-row flex-wrap items-center gap-3">
        <View className="w-40 max-w-full grow">
          <Input
            type="text"
            accessibilityLabel="Title contains"
            value={title}
            onChange={setTitle}
            placeholder="Any title"
          />
        </View>
        <View className="w-40 max-w-full grow">
          <Input
            type="select-multiple"
            accessibilityLabel="Pipes"
            {...buildPipeTree(allPipes ?? [])}
            renderItem={(pipe, state) => <PipeTreeItem pipe={pipe} state={state} />}
            value={pipeIds}
            onChange={ids => setPipes(ids as Id<"pipes">[])}
            commitOn="close"
            placeholder="Any pipe"
          />
        </View>
        <View className="relative w-72 max-w-full grow flex-row items-center">
          <View className="w-1/2 pr-3">
            <Input
              type="date"
              accessibilityLabel="From date"
              value={fromDate}
              onChange={setFromDate}
              placeholder="From"
            />
          </View>
          <View className="w-1/2 pl-3">
            <Input
              type="date"
              accessibilityLabel="To date"
              value={toDate}
              onChange={setToDate}
              placeholder="To"
            />
          </View>
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <Text className="text-muted" aria-hidden>-</Text>
          </View>
        </View>
        <View className="w-48 max-w-full grow">
          <Input
            type="select"
            accessibilityLabel="Activity"
            items={activityOptions}
            renderItem={item => <Text className="text-text text-sm">{item.label}</Text>}
            value={allocations ?? "any"}
            onChange={id => {
              const choice = activityOptions.find(option => option.id === id);
              if (choice) setAllocations(choice.id === "any" ? undefined : choice.id);
            }}
          />
        </View>
        <Button
          title="Clear"
          accessibilityLabel="Clear filters"
          icon="eraser"
          variant="muted"
          className="border border-muted"
          onPress={clear}
        />
      </View>
      {dateError ? (
        <Text accessibilityRole="alert" className="text-sm text-error">
          {dateError}
        </Text>
      ) : null}
    </View>
  );
}
