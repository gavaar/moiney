import { Text, View } from "react-native";
import { Icon, safeIconName } from "@ui/Icon";
import { colors } from "@/lib/styles";
import { formatAmount } from "@/lib/format";
import { HistoryEventMarker } from "@features/transactions/components/HistoryEventMarker/HistoryEventMarker";
import type { AllocationEntry } from "@features/transactions/history/events/event-groups";

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function AllocationHistoryRow({ event }: { event: AllocationEntry }) {
  const target = { name: event.targetName, icon: event.targetIcon };
  const [from, to] = event.amountCents < 0 ? [event, target] : [target, event];
  const amount = formatAmount(Math.abs(event.amountCents));
  const date = dateFormatter.format(event.occurredAt);
  const description = event.type === "allocation" ? event.description : undefined;
  const label = [`Allocated ${amount} from ${from.name} to ${to.name}`, date, description].filter(Boolean).join(", ");

  return <View className="flex-row gap-1">
    <HistoryEventMarker eventType={event.type} color={colors.secondary} />
    <View accessible accessibilityLabel={label} className="flex-1 gap-1 rounded-2xl border border-text bg-secondaryMuted p-2">
      <View className="flex-row items-center gap-1">
        <Icon name={safeIconName(from.icon)} size={16} color={colors.muted} />
        <Text numberOfLines={1} className="text-text text-sm shrink">{from.name}</Text>
        <Icon name="chevron-forward" size={12} color={colors.text} />
        <Icon name={safeIconName(to.icon)} size={16} color={colors.muted} />
        <Text numberOfLines={1} className="text-text text-sm shrink">{to.name}</Text>
        <View className="flex-1" />
        <Text className="text-text text-sm shrink-0">{amount}</Text>
      </View>
      <View className="flex-row items-center justify-between gap-1">
        <Text className="flex-1 text-muted text-xs">{description}</Text>
        <Text className="text-muted text-xs shrink-0">{date}</Text>
      </View>
    </View>
  </View>;
}
