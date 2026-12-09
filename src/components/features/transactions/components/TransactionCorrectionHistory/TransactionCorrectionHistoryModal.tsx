import { usePaginatedQuery } from "convex/react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";
import { api } from "@convex/_generated/api";
import { Button } from "@ui/Button";
import { ModalShell } from "@ui/Modal";
import { formatAmount } from "@/lib/format";
import { colors } from "@/lib/styles";
import type { Id } from "@convex/_generated/dataModel";

type Props = {
  visible: boolean;
  operationId: Id<"events">;
  transactionTitle: string;
  getPipeName: (pipeId: Id<"pipes">) => string | undefined;
  onClose: () => void;
};

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
};

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-US", DATE_FORMAT);
}

function displayTitle(title: string): string {
  return title.charAt(0).toUpperCase() + title.slice(1);
}

export function TransactionCorrectionHistoryModal({
  visible,
  operationId,
  transactionTitle,
  getPipeName,
  onClose,
}: Props) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.operationCorrections.list,
    { operationId },
    { initialNumItems: 20 },
  );

  function formatPayer(pipeId: Id<"pipes"> | undefined): string {
    return pipeId === undefined ? "No external payer" : getPipeName(pipeId) ?? "Unavailable pipe";
  }

  return (
    <ModalShell visible={visible} onClose={onClose}>
      <View className="gap-4" style={{ flexShrink: 1 }}>
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <Text className="text-text text-lg font-bold">Edit history</Text>
            <Text className="text-muted text-sm" numberOfLines={1}>
              {displayTitle(transactionTitle)}
            </Text>
          </View>
        </View>

        {status === "LoadingFirstPage" ? (
          <View className="items-center py-8">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : results.length === 0 ? (
          <Text className="text-muted">No edit history available.</Text>
        ) : (
          <FlatList
            data={results}
            keyExtractor={correction => correction.correctionId}
            className="max-h-96"
            style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerClassName="gap-3"
            renderItem={({ item: correction }) => (
              <View
                className="gap-2 rounded-xl border border-border bg-background p-3"
              >
                <Text className="text-muted text-xs">
                  {formatDate(correction.editedAt)}
                </Text>

                {correction.previous.value !== correction.current.value ? (
                  <View>
                    <Text className="text-text text-sm font-semibold">Amount changed</Text>
                    <Text className="text-muted text-sm">
                      {formatAmount(correction.previous.value)} → {formatAmount(correction.current.value)}
                    </Text>
                  </View>
                ) : null}

                {correction.previous.title !== correction.current.title ? (
                  <View>
                    <Text className="text-text text-sm font-semibold">Title changed</Text>
                    <Text className="text-muted text-sm">
                      {displayTitle(correction.previous.title)} → {displayTitle(correction.current.title)}
                    </Text>
                  </View>
                ) : null}

                {correction.previous.date !== correction.current.date ? (
                  <View>
                    <Text className="text-text text-sm font-semibold">Date changed</Text>
                    <Text className="text-muted text-sm">
                      {formatDate(correction.previous.date)} → {formatDate(correction.current.date)}
                    </Text>
                  </View>
                ) : null}

                {correction.previous.paidFrom !== correction.current.paidFrom ? (
                  <View>
                    <Text className="text-text text-sm font-semibold">Paid by</Text>
                    <Text className="text-muted text-sm">
                      {formatPayer(correction.previous.paidFrom)} → {formatPayer(correction.current.paidFrom)}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
          />
        )}

        {status === "CanLoadMore" ? (
          <Button title="Load older edits" variant="secondary" onPress={() => loadMore(20)} />
        ) : null}
      </View>
    </ModalShell>
  );
}
