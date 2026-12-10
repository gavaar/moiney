import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import { usePipeSelection } from "@features/pipes/context/PipeSelectionContext";
import { usePipeCatalog } from "@features/pipes/context/PipeCatalogContext";
import type { PipeModel } from "@features/pipes/data/pipes";
import { expectedMonthlyCapacity } from "@domain/statistics/expectedMonthlyCapacity";
import { getSubtreePipeIds } from "@features/pipes/data/subtree";
import { prepareContingencyPreview } from "@features/pipes/data/contingencyPreview";
import { PipesList } from "@features/pipes/components/PipesList";
import { AmountForm } from "@features/components/AmountForm";
import { MixedHistoryFeed } from "@features/transactions/history/MixedHistoryFeed/MixedHistoryFeed";
import { ContentTabs } from "@ui/ContentTabs/ContentTabs";
import { Breadcrumb } from "./components/Breadcrumb";
import { OptionsButton } from "./components/OptionsButton";
import { PipeBars } from "./components/PipeBars";
import { StatisticsRow } from "./components/StatisticsRow";
import { AddChildPipeButton } from "./components/AddChildPipeButton";
import { useRuleClock } from "@features/pipes/rules/use-rule-clock";
import { useMonthlyPipeSpending } from "@features/statistics/useMonthlyPipeSpending";

type DetailsTab = "stats" | "latest";
const initialDetails: { value: DetailsTab; expanded: boolean } = { value: "stats", expanded: true };

export function InnerPipesScreen({ openPipeId }: { openPipeId?: string }) {
  const [details, setDetails] = useState(initialDetails);
  const [lastOpenPipeId, setLastOpenPipeId] = useState(openPipeId);
  if (lastOpenPipeId !== openPipeId) {
    setLastOpenPipeId(openPipeId);
    if (openPipeId) setDetails(initialDetails);
  }
  const { selectedPipe, selectedPipePath, selectPipe } = usePipeSelection();
  const { childrenByParent, allPipes } = usePipeCatalog();

  const fed = selectedPipe?.fed ?? 0;
  const spent = selectedPipe?.spent ?? 0;
  const pendingFedAdjustment = selectedPipe?.pendingFedAdjustment ?? 0;
  const capacity = selectedPipe?.capacity ?? 0;
  const visualCapacity =
    selectedPipe?.sourceType === "boiler"
      ? (selectedPipe.contributedFed ?? 0)
      : capacity;
  const isDeleting = Boolean(selectedPipe?.deletionJobId);

  const selectedId = selectedPipePath[selectedPipePath.length - 1];
  const coverageProvided = selectedId ? prepareContingencyPreview(allPipes ?? []).forDonor(selectedId) : undefined;
  const children = childrenByParent.get(selectedId) ?? [];
  const expensePipe = !isDeleting && children.length === 0 ? selectedPipe : null;
  const focused = useIsFocused();
  const expensePipeId = expensePipe?.id ?? null;
  const activeExpensePipeId = useRef<PipeModel["id"] | null>(null);
  useLayoutEffect(() => {
    activeExpensePipeId.current = focused ? expensePipeId : null;
    return () => { activeExpensePipeId.current = null; };
  }, [expensePipeId, focused]);
  const ruleNow = useRuleClock(Boolean(selectedPipe));
  const monthlySpent = useMonthlyPipeSpending(selectedId ?? null, ruleNow);
  const expected = selectedPipe
    ? expectedMonthlyCapacity(
        { ...selectedPipe, capacity },
        childrenByParent,
        ruleNow,
      )
    : 0;

  const handleSelectPipe = useCallback(
    (id: PipeModel["id"]) => selectPipe([...selectedPipePath, id]),
    [selectedPipePath, selectPipe],
  );

  return (
    <View className="flex-1">
      <View className="flex-row items-center gap-3 pr-5 pb-3">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-1">
          <Breadcrumb />
        </ScrollView>
        <OptionsButton pipeId={selectedId} disabled={isDeleting} />
      </View>

      <View style={{ flex: 3, minHeight: 0 }}>
        {isDeleting ? (
          <View className="items-center justify-center p-6">
            <Text className="text-muted text-sm">
              Pipe deletion in progress
            </Text>
          </View>
        ) : expensePipe ? (
          <View style={{ flex: 1 }}>
            <AmountForm
              pipeId={expensePipe.id}
              variant="spend"
              onSuccess={() => {
                if (activeExpensePipeId.current === expensePipe.id) {
                  setDetails({ value: "latest", expanded: true });
                }
              }}
            />
          </View>
        ) : null}
        {children.length > 0 ? (
          <PipesList
            pipes={children}
            priority
            now={ruleNow}
            onSelectPipe={handleSelectPipe}
            footer={!isDeleting && selectedId ? <AddChildPipeButton key={selectedId} parentId={selectedId} /> : null}
          />
        ) : null}
      </View>
      <ContentTabs
        accessibilityLabel="Pipe details"
        value={details.value}
        expanded={details.expanded}
        onChange={(value, expanded) => setDetails({ value, expanded })}
        style={[
          { marginTop: 12, flexGrow: 0 },
          details.expanded && { minHeight: "30%", maxHeight: "40%", flexGrow: 1 },
        ]}
        options={[
          {
            value: "stats",
            label: "Stats",
            renderContent: () => (
              <ScrollView
                style={{ flexGrow: 0 }}
                contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
                keyboardShouldPersistTaps="handled"
              >
                <PipeBars
                  fed={fed}
                  spent={spent}
                  capacity={visualCapacity}
                  expected={expected}
                  pendingFedAdjustment={pendingFedAdjustment}
                  rule={selectedPipe?.rule}
                  sourceType={selectedPipe?.sourceType}
                  coverageProvidedCents={coverageProvided?.amountCents}
                />
                <View className="px-[20px]">
                  <StatisticsRow
                    fed={fed}
                    spent={spent}
                    monthlySpent={monthlySpent}
                    expected={expected}
                    pendingFedAdjustment={pendingFedAdjustment}
                    sourceType={selectedPipe?.sourceType}
                    contributedFed={selectedPipe?.contributedFed}
                    now={ruleNow}
                  />
                </View>
              </ScrollView>
            ),
          },
          {
            value: "latest",
            label: "Latest",
            renderContent: (visible) => allPipes && selectedId ? (
              <MixedHistoryFeed
                recent
                enabled={visible}
                filters={{ pipeIds: getSubtreePipeIds(childrenByParent, selectedId) ?? [] }}
              />
            ) : null,
          },
        ]}
      />
    </View>
  );
}
