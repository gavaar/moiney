import { useState } from "react";
import { FlatList, Text, View } from "react-native";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { planFundingDistribution } from "@domain/pipes";
import { usePipeCatalog } from "@features/pipes/context/PipeCatalogContext";
import { ownBalances } from "@features/pipes/data/ownBalances";
import type { PipeModel } from "@features/pipes/data/pipes";
import { useEventHistoryCache } from "@features/transactions/cache/EventHistoryCacheContext";
import { formatAmount } from "@/lib/format";
import { Button } from "@ui/Button";
import { ModalShell } from "@ui/Modal";

type PipeId = PipeModel["id"];

function previewDistribution(pipes: ReturnType<typeof ownBalances>, pipeId: PipeId) {
  try {
    const plan = planFundingDistribution([...pipes.values()], pipeId);
    if (!("error" in plan)) return plan;
    return {
      error: plan.error === "ALLOCATION_TREE_FROZEN"
        ? "Wait for pipe deletion to finish before distributing funding."
        : "This pipe is no longer available for distribution.",
    };
  } catch {
    return { error: "These balances are too large to distribute safely." };
  }
}

export function DistributionModal({ pipeId, onClose }: { pipeId: PipeId; onClose: () => void }) {
  const { allPipes } = usePipeCatalog();
  const { invalidateHistory } = useEventHistoryCache();
  const distribute = useMutation(api.pipes.distributeFunding);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pipes = ownBalances(allPipes ?? []);
  const preview = previewDistribution(pipes, pipeId);
  const plan = "error" in preview ? undefined : preview;
  const error = "error" in preview ? preview.error : failed
    ? "Couldn’t distribute funding. Review the current amounts and try again." : undefined;

  async function submit() {
    if (busy || !plan?.movements.length) return;
    setBusy(true);
    setFailed(false);
    try {
      await distribute({ pipeId, movements: plan.movements });
      void invalidateHistory().catch(() => undefined);
      onClose();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  return <ModalShell visible onClose={() => { if (!busy) onClose(); }}>
    <View className="shrink gap-3">
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-text text-lg font-bold">Distribute available funding</Text>
        <Text className="text-muted text-sm">
          Fund children once by priority, including manual children. Only automatic funding continues to deeper pipes.
        </Text>
      </View>
      {plan && <>
        <View className="gap-1">
          <Text className="text-text font-semibold">{pipes.get(pipeId)!.pipe.name}</Text>
          <Text className="text-muted text-sm">{formatAmount(plan.available)} available · {formatAmount(plan.remaining)} remaining</Text>
        </View>
        {plan.movements.length ? <FlatList
          className="shrink"
          contentContainerClassName="gap-2"
          data={plan.movements}
          keyExtractor={move => move.to}
          renderItem={({ item }) => {
            const from = pipes.get(item.from)!.pipe.name;
            const to = pipes.get(item.to)!.pipe.name;
            const amount = formatAmount(item.amountCents);
            return <View accessible accessibilityLabel={`${from} to ${to}, ${amount}`}
              className="flex-row items-center gap-2 rounded-xl bg-secondaryMuted px-3 py-2">
              <Text className="flex-1 text-text text-sm">{from} → {to}</Text>
              <Text className="text-text font-semibold">{amount}</Text>
            </View>;
          }}
        /> : <Text className="text-muted text-sm">
          {plan.available ? "No funding targets need a top-up at this level." : "This pipe has no funding available."}
        </Text>}
      </>}
      {error && <Text accessibilityRole="alert" className="text-error text-sm">{error}</Text>}
      <Button title="Distribute" variant="outline" loading={busy} disabled={!plan?.movements.length} onPress={() => void submit()} />
    </View>
  </ModalShell>;
}
