import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler, View } from "react-native";
import { StackActions, useFocusEffect } from "expo-router/react-navigation";
import { useNavigation } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppScreenHeader } from "@features/app/AppScreenHeader";
import { SlideToggle } from "@ui/SlideToggle";
import { useTreeCollapse } from "@ui/TreeList";
import { CurrentMonthStatisticsCard } from "@features/statistics/CurrentMonthStatisticsCard";
import { useMonthlyCardPreference } from "@features/statistics/preferences/MonthlyCardPreference";
import { usePipeCatalog } from "@features/pipes/context/PipeCatalogContext";
import { usePipeSelection } from "@features/pipes/context/PipeSelectionContext";
import { InnerPipesScreen } from "@features/pipes/InnerPipesScreen";
import { PipeTreeView } from "@features/pipes/PipeTreeView";
import { FeedListScreen } from "@features/pipes/FeedListScreen";
import { orderFeedsByEventTreeUsage } from "@features/transactions/history/events/event-usage";
import { useEventHistoryCache } from "@features/transactions/cache/EventHistoryCacheContext";
import { useEventHistory } from "@features/transactions/cache/useEventHistory";
import { usePipesStackReturn } from "@features/app/PipesNavigationProvider/PipesNavigationProvider";

export function PipesScreen({ openPipeId, onPipeOpened, onOpenCurrentReport }: { openPipeId?: string; onPipeOpened?: () => void; onOpenCurrentReport?: () => void } = {}) {
  const navigation = useNavigation();
  const [treeMode, setTreeMode] = useState(false);
  const treeCollapse = useTreeCollapse();
  const { selectedName, selectedPipePath, selectPipe, deselectPipe } = usePipeSelection();
  const returnToIndex = useCallback(() => navigation.dispatch(StackActions.popTo("index")), [navigation]);
  usePipesStackReturn(returnToIndex);
  const { allPipes, feeds, isLoading } = usePipeCatalog();
  const resolvedOpenPipeId = openPipeId && allPipes?.some((pipe) => pipe.id === openPipeId) ? openPipeId : undefined;
  const [lastOpenPipeId, setLastOpenPipeId] = useState(resolvedOpenPipeId);
  if (lastOpenPipeId !== resolvedOpenPipeId) {
    setLastOpenPipeId(resolvedOpenPipeId);
    if (resolvedOpenPipeId) {
      setTreeMode(false);
    }
  }
  const { ready, showInMain } = useMonthlyCardPreference();
  useEffect(() => {
    if (!openPipeId || !allPipes) return;
    const path: NonNullable<typeof allPipes>[number]["id"][] = [];
    let pipe = allPipes.find((candidate) => candidate.id === openPipeId);
    while (pipe && !path.includes(pipe.id)) {
      path.unshift(pipe.id);
      pipe = pipe.parentId ? allPipes.find((candidate) => candidate.id === pipe!.parentId) : undefined;
    }
    if (path.length > 0) {
      selectPipe(path);
    }
    onPipeOpened?.();
  }, [allPipes, openPipeId, onPipeOpened, selectPipe]);
  const { eventHistory: historySnapshot } = useEventHistoryCache();
  const { entries: historyEntries } = useEventHistory(
    {
      enabled: historySnapshot.updatedAt > 0 && !treeMode && !selectedName,
      minimumCachedRows: 100,
    },
  );
  const orderedFeeds = useMemo(
    () =>
      orderFeedsByEventTreeUsage(
        feeds,
        allPipes ?? [],
        historyEntries,
      ),
    [allPipes, feeds, historyEntries],
  );

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        if (selectedPipePath.length > 0) {
          selectPipe(selectedPipePath.slice(0, -1));
          return true;
        }
        return false;
      };
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        onBackPress,
      );
      return () => {
        subscription.remove();
      };
    }, [selectedPipePath, selectPipe]),
  );

  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background pb-1">
      <AppScreenHeader
        title="Pipes"
        right={
          <SlideToggle
            options={[
              { value: "bar", label: "Bar view", icon: "align-horizontal-left" },
              { value: "tree", label: "Tree view", icon: "file-tree" },
            ]}
            value={treeMode ? "tree" : "bar"}
            onChange={(v) => {
              setTreeMode(v === "tree");
              if (v === "tree") deselectPipe();
            }}
          />
        }
      />

      {ready && showInMain && !treeMode && !selectedName ? (
        <View className="px-2 pb-3">
          <CurrentMonthStatisticsCard onPress={onOpenCurrentReport} />
        </View>
      ) : null}
      <View className="flex-1 px-2">
        {treeMode ? (
          <PipeTreeView
            collapse={treeCollapse}
            onSelectPipe={(path) => {
              selectPipe(path);
              setTreeMode(false);
            }}
          />
        ) : selectedName ? (
          <InnerPipesScreen openPipeId={resolvedOpenPipeId} />
        ) : (
          <FeedListScreen
            isLoading={isLoading}
            pipes={orderedFeeds}
            onSelectFeed={(id) => selectPipe([id])}
          />
        )}
      </View>

    </SafeAreaView>
  );
}
