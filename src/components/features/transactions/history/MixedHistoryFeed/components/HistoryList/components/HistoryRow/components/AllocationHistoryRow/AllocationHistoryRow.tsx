import { Pressable, Text, View } from "react-native";
import { Icon, safeIconName } from "@ui/Icon";
import { colors } from "@/lib/styles";
import { formatAmount } from "@/lib/format";
import { HistoryEventMarker } from "@features/transactions/components/HistoryEventMarker/HistoryEventMarker";
import { allocationEndpoints, type AllocationEntry, type AutomaticMovement, type EventHistoryRow } from "@features/transactions/history/events/event-groups";

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const rowClass = "flex-1 rounded-2xl border border-border bg-secondaryMuted px-2";

type Route = ReturnType<typeof allocationEndpoints>;

function AllocationRoute({ from, to, mode }: Route & { mode: "summary" | "movement" | "expanded" }) {
  const lines = mode === "expanded" ? undefined : 1;
  return <View className="shrink flex-row items-center gap-1">
    {mode !== "summary" && <Icon name={safeIconName(from.icon)} size={16} color={colors.muted} />}
    <Text numberOfLines={lines} className="shrink text-text text-sm">{from.name}</Text>
    <Text className="shrink-0 text-secondarySoft text-sm">→</Text>
    {mode !== "summary" && <Icon name={safeIconName(to.icon)} size={16} color={colors.muted} />}
    <Text numberOfLines={lines} className="shrink text-text text-sm">{to.name}</Text>
  </View>;
}

type Expansion = {
  expanded: boolean;
  onToggle: () => void;
};

type Props = (Expansion & { row: Extract<EventHistoryRow, { kind: "allocation" | "reconciliation" }> }) |
  { movement: AutomaticMovement; destinationOnly: boolean };

function ReconciliationRow({ row, expanded, onToggle }: Expansion & { row: Extract<EventHistoryRow, { kind: "reconciliation" }> }) {
  const { movements, latestDate, sources } = row;
  const { from, to } = allocationEndpoints(movements[0]);
  const amount = formatAmount(row.redistributedCents);
  const date = dateFormatter.format(latestDate);
  const count = `${movements.length} ${movements.length === 1 ? "movement" : "movements"}`;
  const single = movements.length === 1;
  const source = sources.length === 1 ? sources[0].name : sources.length ? `${sources.length} sources` : "Redistribution";
  const preview = single ? `${from.name} → ${to.name}` : source;

  return <View className="flex-row gap-1">
    <HistoryEventMarker eventType="automatic_allocation" color={colors.secondary} />
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Automatic allocation, ${count}, ${preview}, ${amount} redistributed, ${date}`}
      accessibilityState={{ expanded }}
      aria-expanded={expanded}
      onPress={onToggle}
      className={`${rowClass} flex-row flex-wrap items-center gap-x-2 py-2`}>
      <View className="grow basis-24 flex-row items-center gap-1">
        {single
          ? <AllocationRoute from={from} to={to} mode="summary" />
          : <Text numberOfLines={1} className="shrink text-text text-sm">{source}</Text>}
        <Text className="shrink-0 rounded-md bg-secondary/20 px-1 text-center text-secondarySoft text-xs font-semibold">{movements.length}</Text>
      </View>
      <View className="ml-auto max-w-full flex-row flex-wrap items-center justify-end gap-1">
        <Text className="text-text text-sm font-semibold">{amount}</Text>
        <View className="flex-row items-center gap-1">
          <Text className="text-muted text-xs">{shortDate.format(latestDate)}</Text>
          <Icon name={expanded ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
        </View>
      </View>
    </Pressable>
  </View>;
}

function movementDetails(event: AllocationEntry) {
  const { from, to } = allocationEndpoints(event);
  const amount = formatAmount(Math.abs(event.amountCents));
  const date = dateFormatter.format(event.occurredAt);
  const movement = `Allocated ${amount} from ${from.name} to ${to.name}`;
  return { from, to, amount, date, movement };
}

export function AllocationHistoryRow(props: Props) {
  if ("movement" in props) {
    const { from, to, amount, date, movement } = movementDetails(props.movement);
    return <View accessible accessibilityLabel={`${movement}, ${date}`} className="flex-row flex-wrap items-center gap-x-2 px-2 py-0.5">
      <View className="grow basis-24 flex-row items-center gap-1">
        {props.destinationOnly ? <>
          <Icon name={safeIconName(to.icon)} size={16} color={colors.muted} />
          <Text className="shrink text-text text-sm">{to.name}</Text>
        </> : <AllocationRoute from={from} to={to} mode="movement" />}
      </View>
      <Text className="ml-auto max-w-full text-text text-sm">{amount}</Text>
    </View>;
  }

  const { row, expanded, onToggle } = props;
  if (row.kind === "reconciliation") return <ReconciliationRow row={row} expanded={expanded} onToggle={onToggle} />;

  const { event } = row;
  const { from, to, amount, date, movement } = movementDetails(event);
  const { capacityMovedCents, description } = event;
  const capacity = capacityMovedCents ? formatAmount(capacityMovedCents) : null;
  const detail = capacity ? `Capacity moved ${capacity}` : "Funding only";
  const label = [movement, detail, date, description].filter(Boolean).join(", ");
  const day = shortDate.format(event.occurredAt);

  return <View className="flex-row gap-1">
    <HistoryEventMarker eventType={event.type} color={colors.secondary} />
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      aria-expanded={expanded}
      onPress={onToggle}
      className={`${rowClass} gap-0.5 ${expanded ? "py-1" : "py-2"}`}>
      <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
        <View className={expanded ? "grow basis-32 flex-row" : "grow basis-20 flex-row"}>
          <AllocationRoute from={from} to={to} mode={expanded ? "expanded" : "summary"} />
        </View>
        <View className="ml-auto max-w-full flex-row flex-wrap items-center justify-end gap-1">
          <Text className="text-text text-sm font-semibold">{amount}</Text>
          {!expanded && capacity && <Text className="text-muted text-xs">({capacity} cap)</Text>}
          <View className="flex-row items-center gap-1">
            {!expanded && <Text className="text-muted text-xs">{day}</Text>}
            <Icon name={expanded ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
          </View>
        </View>
      </View>
      {expanded && <>
        <View className="flex-row flex-wrap items-center justify-between gap-x-2">
          <Text className="text-muted text-xs">{detail}</Text>
          <Text className="text-muted text-xs">{day}</Text>
        </View>
        {description && <Text className="text-text text-xs">{description}</Text>}
      </>}
    </Pressable>
  </View>;
}
