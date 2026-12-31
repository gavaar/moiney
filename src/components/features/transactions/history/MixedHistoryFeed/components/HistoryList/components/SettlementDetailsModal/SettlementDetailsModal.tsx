import { ScrollView, Text, View } from "react-native";
import { fundingShortfall } from "@domain/pipes";
import { Icon, safeIconName } from "@ui/Icon";
import { ModalShell } from "@ui/Modal";
import { colors } from "@/lib/styles";
import { formatAmount } from "@/lib/format";
import type { SettlementEntry } from "@features/transactions/history/events/event-groups";
import { causeIcon, coverageDescription, settlementPresentation, storedCoverage } from "../../settlement-presentation";

const detailDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
});

function AmountBar({ label, accessibilityLabel = label, amount, scale, color, icon, signed }: {
  label: string; accessibilityLabel?: string; amount: number; scale: number; color: string; icon?: string; signed?: boolean;
}) {
  const tint = amount < 0 ? colors.errorMuted : color;
  const displayed = `${signed && amount > 0 ? "+" : ""}${formatAmount(amount)}`;
  return <View accessible accessibilityLabel={`${accessibilityLabel}: ${displayed}`} className="flex-row items-center gap-3">
    <View className="w-36 shrink flex-row items-center gap-1">
      {icon ? <Icon name={safeIconName(icon)} size={16} color={colors.muted} /> : null}
      <Text className="text-muted text-sm shrink">{label}</Text>
    </View>
    <View className="h-1 flex-1 rounded-full bg-border overflow-hidden">
      <View className="h-1 rounded-full" style={{ backgroundColor: tint, width: `${Math.abs(amount) / scale * 100}%` }} />
    </View>
    <Text className="text-sm text-right min-w-14 shrink-0" style={{ color: tint }}>{displayed}</Text>
  </View>;
}

export function SettlementDetailsModal({ event, onClose }: { event: SettlementEntry; onClose: () => void }) {
  const coverage = storedCoverage(event);
  const mirror = event.type === "settlement_coverage";
  const { coverageOnly, title } = settlementPresentation(event);
  const parentTransfer = mirror ? undefined : event.parentTransfer;
  const remainingShortfall = mirror ? 0 : Math.max(0, fundingShortfall(event.before) - (coverage?.amountCents ?? 0));
  const pending = event.before.pendingFedAdjustment;
  const funding = mirror ? event.after.fed - event.after.spent : event.after.fed;
  const scale = Math.max(1, Math.abs(event.before.capacity), Math.abs(event.before.fed), Math.abs(event.before.spent),
    Math.abs(pending), Math.abs(funding), Math.abs(event.after.capacity), remainingShortfall, coverage?.amountCents ?? 0,
    Math.abs(parentTransfer?.amountCents ?? 0), coverageOnly ? Math.abs(event.after.spent) : 0);
  return <ModalShell visible onClose={onClose}>
    <ScrollView contentContainerClassName="gap-4">
      <View className="gap-1">
        <View className="flex-row items-center gap-2">
          <Icon name={causeIcon(event)} size={20} color={colors.secondary} />
          <Text className="text-text text-lg font-bold flex-1">{title}</Text>
        </View>
        <View className="flex-row items-center gap-1">
          <Icon name={safeIconName(event.icon)} size={16} color={colors.muted} />
          <Text className="text-text flex-1">{event.name}</Text>
        </View>
        <Text className="text-muted text-sm">{detailDateFormatter.format(event.occurredAt)}</Text>
      </View>
      <View className="gap-3">
        <Text className="text-muted text-xs">{coverageOnly ? "Before coverage" : "Before settlement"}</Text>
        <AmountBar label="Capacity" accessibilityLabel={`Capacity before ${coverageOnly ? "coverage" : "settlement"}`} amount={event.before.capacity} scale={scale} color={colors.secondary} />
        <AmountBar label="Funding" accessibilityLabel={`Funding before ${coverageOnly ? "coverage" : "settlement"}`} amount={event.before.fed} scale={scale} color={colors.primaryMuted} />
        <AmountBar label="Spent" accessibilityLabel={`Spent before ${coverageOnly ? "coverage" : "settlement"}`} amount={event.before.spent} scale={scale} color={colors.errorMuted} />
      </View>
      {coverage ? <View accessible accessibilityLabel={coverageDescription(coverage)} className="flex-row items-center gap-3">
        <View className="w-36 shrink flex-row items-center flex-wrap gap-1">
          <Icon name="shield" size={16} color={colors.warning} />
          <Text className="text-muted text-sm">Covered {mirror ? "for" : "by"}</Text>
          <Icon name={safeIconName(coverage.icon)} size={16} color={colors.muted} />
          <Text className="text-text text-sm shrink">{coverage.name}</Text>
        </View>
        <View className="h-1 flex-1 rounded-full bg-border overflow-hidden">
          <View className="h-1 rounded-full" style={{ backgroundColor: colors.errorMuted, width: `${coverage.amountCents / scale * 100}%` }} />
        </View>
        <Text className="text-errorMuted text-sm text-right min-w-14 shrink-0">{formatAmount(coverage.amountCents)}</Text>
      </View> : null}
      <View className="gap-3">
        {!mirror && remainingShortfall > 0 ? <AmountBar label="Remaining shortfall" amount={remainingShortfall} scale={scale} color={colors.errorMuted} /> : null}
        {!mirror && pending !== 0 ? <AmountBar label={pending > 0 ? "Paid from elsewhere" : "Refunded elsewhere"}
          amount={Math.abs(pending)} scale={scale} color={colors.muted} /> : null}
        <Text className="text-muted text-xs">{coverageOnly ? "After coverage" : "After settlement"}</Text>
        {coverageOnly ? <AmountBar label="Spent after coverage" amount={event.after.spent} scale={scale} color={colors.errorMuted} /> : null}
        <AmountBar label={mirror ? "Available funding" : coverageOnly ? "Funding" : "Leftover funding"} amount={funding} scale={scale} color={colors.primaryMuted} />
        {parentTransfer ? <AmountBar
          label={`Funding change for ${parentTransfer.name}`}
          icon={parentTransfer.icon}
          amount={parentTransfer.amountCents}
          signed
          scale={scale}
          color={colors.primaryMuted}
        /> : null}
        <AmountBar label={coverageOnly ? "Capacity after coverage" : "New capacity"} amount={event.after.capacity} scale={scale} color={colors.secondary} />
      </View>
      <Text className="text-muted text-xs">{mirror ? "Coverage changes tracked spending, not funding. Original expenses stay with the spending pipe."
        : coverageOnly ? "The parent receives funding and remaining spending separately when this pipe is deleted."
        : "Rule effects before tree redistribution. This event is not an expense."}</Text>
    </ScrollView>
  </ModalShell>;
}
