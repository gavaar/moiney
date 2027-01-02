import { Pressable, Text, View } from "react-native";
import { Icon, safeIconName } from "@ui/Icon";
import { colors } from "@/lib/styles";
import { formatAmount } from "@/lib/format";
import { HistoryEventMarker } from "@features/transactions/components/HistoryEventMarker/HistoryEventMarker";
import type { AllocationEntry } from "@features/transactions/history/events/event-groups";

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function endpoints(event: AllocationEntry) {
  const target = { name: event.targetName, icon: event.targetIcon };
  return event.amountCents < 0 ? { from: event, to: target } : { from: target, to: event };
}

type ReconciliationProps = {
  movements: readonly Extract<AllocationEntry, { type: "automatic_allocation" }>[];
  expanded: boolean;
  onToggle: () => void;
};

function ReconciliationRow({ movements, expanded, onToggle }: ReconciliationProps) {
  const { from, to } = endpoints(movements[0]);
  const date = dateFormatter.format(movements[0].occurredAt);
  const count = `${movements.length} ${movements.length === 1 ? "movement" : "movements"}`;
  const preview = `${from.name} → ${to.name}${movements.length > 1 ? " …" : ""}`;

  return <View className="flex-row gap-1">
    <HistoryEventMarker eventType="automatic_allocation" color={colors.secondary} />
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Automatic allocation, ${count}, ${preview}, ${date}`}
      accessibilityState={{ expanded }}
      aria-expanded={expanded}
      onPress={onToggle}
      className="flex-1 gap-1 rounded-2xl border border-secondary bg-secondaryMuted p-2">
      <View className="flex-row items-center gap-1">
        <Text className="flex-1 text-text text-sm font-bold">Automatic allocation</Text>
        <Text className="text-muted text-xs">{count}</Text>
        <Icon name={expanded ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
      </View>
      <View className="flex-row items-center gap-2">
        <Text numberOfLines={1} className="flex-1 text-muted text-xs">{preview}</Text>
        <Text className="text-muted text-xs">{date}</Text>
      </View>
    </Pressable>
  </View>;
}

export function AllocationHistoryRow(props: ReconciliationProps | { event: AllocationEntry }) {
  if ("movements" in props) return <ReconciliationRow {...props} />;

  const { event } = props;
  const { from, to } = endpoints(event);
  const amount = formatAmount(Math.abs(event.amountCents));
  const date = dateFormatter.format(event.occurredAt);
  const description = event.type === "allocation" ? event.description : undefined;
  const detail = event.type === "allocation"
    ? event.capacityMovedCents ? `Capacity moved ${formatAmount(event.capacityMovedCents)}` : "Funding only"
    : undefined;
  const label = [`Allocated ${amount} from ${from.name} to ${to.name}`, detail, date, description].filter(Boolean).join(", ");

  return <View className="flex-row gap-1">
    {event.type === "allocation" && <HistoryEventMarker eventType={event.type} color={colors.secondary} />}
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
      {detail && <Text className="text-muted text-xs">{detail}</Text>}
      <View className="flex-row items-center justify-between gap-1">
        <Text className="flex-1 text-muted text-xs">{description}</Text>
        <Text className="text-muted text-xs shrink-0">{date}</Text>
      </View>
    </View>
  </View>;
}
