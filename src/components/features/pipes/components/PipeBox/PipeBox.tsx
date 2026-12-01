import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { selfDestructProgress } from "@domain/pipes/rules";
import { computeCronIntervalProgress } from "@domain/scheduling";
import type { PipeModel } from "@features/pipes/data/pipes";
import { PIPE_KINDS, type PipeKind } from "@features/pipes/rules/config";
import { Icon, safeIconName, type IconName } from "@ui/Icon";
import { ProgressRing } from "@ui/ProgressRing";
import { colors } from "@/lib/styles";
import { formatAmount } from "@/lib/format";
import { Liquidity, MiniChildBox } from "./components";

type ChildSnapshot = Pick<PipeModel, "id" | "icon" | "fed" | "spent">;

type PipeBoxProps = Pick<PipeModel, "name" | "icon" | "priority" | "fed" | "capacity" | "spent" | "cronNextDate" | "cronInterval"> & {
  kind?: PipeKind | "container";
  now?: number;
  showPriority: boolean;
  childPreviews?: readonly ChildSnapshot[];
  coverageDonor?: Pick<PipeModel, "name" | "icon">;
  coverageAmountCents?: number;
  coverageProvidedCents?: number;
  action?: { icon: IconName; accessibilityLabel: string; onPress: () => void; testID?: string };
  onPress?: () => void;
  onLongPress?: () => void;
  onEdit?: () => void;
  onEditType?: () => void;
  editDisabled?: boolean;
};

const ROW_PADDING = 12;
const PIPE_HEADER_ICON_SIZE = 16;
const PIPE_HEADER_ACTION_SIZE = 24;
const TYPE_BUTTON_SIZE = 20;
const PRIORITY_SIZE = 20;
const HEADER_ACTION_GAP = 3;
const SHIELD_SIZE = 22;
const DONOR_ICON_SIZE = 10;

function getRuleProgress({
  kind, capacity, spent, now, cronNextDate, cronInterval,
}: Pick<PipeBoxProps, "kind" | "capacity" | "spent" | "now" | "cronNextDate" | "cronInterval">) {
  if (kind === "spend_overflow" && capacity > 0) {
    return Math.min(1, Math.max(0, spent / capacity));
  }
  if (now === undefined || cronNextDate === undefined || !cronInterval) return undefined;
  if (kind === "cron") {
    return computeCronIntervalProgress(cronNextDate, cronInterval.interval, cronInterval.unit, now);
  }
  if (kind === "self_destruct" && cronInterval.unit === "days") {
    return selfDestructProgress(cronNextDate, cronInterval.interval, now);
  }
  return undefined;
}

export function PipeBox({
  name, icon, priority, fed, capacity, spent, cronNextDate, cronInterval,
  kind = "none", now, showPriority, childPreviews, coverageDonor, coverageAmountCents = 0,
  coverageProvidedCents = 0, action, onPress, onLongPress, onEdit, onEditType, editDisabled = false,
}: PipeBoxProps) {
  const isContainer = kind === "container";
  const onTypeBadgePress = onEditType ?? onEdit;
  const type = isContainer ? { icon: "pipe-fork", color: colors.muted } as const : PIPE_KINDS[kind];
  const progress = getRuleProgress({ kind, capacity, spent, now, cronNextDate, cronInterval });
  const priorityLabel = String(priority);
  const widePriority = showPriority && priorityLabel.length > 2;
  const headerTop = widePriority ? PRIORITY_SIZE + 2 : 3;
  const hasActiveCoverage = coverageAmountCents > 0;
  const displayedSpent = spent + coverageProvidedCents;
  const baselineLabel = kind === "boiler" ? "contributed" : capacity < 0 ? "debt cap" : "goal";
  const [measuredHeaderHeight, setMeasuredHeaderHeight] = useState(0);
  const minHeaderHeight = PIPE_HEADER_ACTION_SIZE;
  const headerHeight = Math.max(minHeaderHeight, measuredHeaderHeight);
  const headerActionsWidth =
    (Number(Boolean(action)) + Number(Boolean(onEdit))) * PIPE_HEADER_ACTION_SIZE +
    (action && onEdit ? HEADER_ACTION_GAP : 0);

  return (
    <View
      className="relative flex-1 rounded-xl border border-border bg-surface"
      style={isContainer ? undefined : { borderLeftWidth: 4, borderLeftColor: type.color }}
    >
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel={coverageDonor ? `${name}, contingency donor ${coverageDonor.name}` : name}
        accessibilityHint={coverageProvidedCents > 0 ? `Spending shows ${formatAmount(spent)} actual and ${formatAmount(coverageProvidedCents)} possible coverage provided.` : undefined}
        accessibilityActions={[{ name: "longpress", label: `Options for ${name}` }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "longpress") onLongPress?.();
        }}
        className="gap-1.5 rounded-xl pb-2 active:opacity-70"
        style={{ paddingHorizontal: ROW_PADDING, paddingTop: headerTop }}
      >
        <View
          onLayout={({ nativeEvent }) => setMeasuredHeaderHeight(nativeEvent.layout.height)}
          className="flex-row items-center gap-x-3"
          style={{
            minHeight: minHeaderHeight,
            paddingLeft: TYPE_BUTTON_SIZE + 8,
            paddingRight: headerActionsWidth ? headerActionsWidth + 8 : 0,
          }}
        >
          <View className="flex-1 flex-row items-center gap-1.5" style={{ flexBasis: 64, minWidth: 64 }}>
            <Icon name={safeIconName(icon)} size={16} color={colors.text} />
            <Text className="min-w-0 shrink font-semibold text-text" style={{ fontSize: PIPE_HEADER_ICON_SIZE }} numberOfLines={1}>{name}</Text>
            {coverageDonor && (
              <View
                className="h-6 w-6 shrink-0 items-center justify-center"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <View className="relative items-center justify-center" style={{ width: SHIELD_SIZE, height: SHIELD_SIZE }}>
                  <Icon
                    testID="coverage-shield"
                    name="shield"
                    size={SHIELD_SIZE}
                    color={hasActiveCoverage ? colors.warning : colors.secondaryMuted}
                    style={{ lineHeight: SHIELD_SIZE, includeFontPadding: false }}
                  />
                  <View
                    className="absolute inset-0 items-center justify-center"
                    // Center over the shield's face, slightly above its tapered tip.
                    style={{ transform: [{ translateY: -1 }] }}
                  >
                    <Icon
                      testID="coverage-donor-icon"
                      name={safeIconName(coverageDonor.icon)}
                      size={DONOR_ICON_SIZE}
                      color={hasActiveCoverage ? colors.background : colors.text}
                      style={{ lineHeight: DONOR_ICON_SIZE, includeFontPadding: false }}
                    />
                  </View>
                </View>
              </View>
            )}
          </View>

          <View className="min-w-0 shrink flex-row flex-wrap items-baseline justify-end gap-x-1">
            <Text className={`shrink text-right text-lg font-bold ${fed < 0 ? "text-errorBright" : "text-text"}`}>
              {displayedSpent ? `${formatAmount(displayedSpent)} / ` : ""}{formatAmount(fed)}
            </Text>
            <Text className="shrink text-right text-xs text-muted">
              ({baselineLabel}: {formatAmount(capacity)})
            </Text>
          </View>
        </View>

        <View className="gap-1">
          <View className="h-2 overflow-hidden rounded-full bg-border">
            <Liquidity capacity={capacity} fed={fed} spent={spent} coverageProvidedCents={coverageProvidedCents} />
          </View>

          <View className="min-h-2 flex-row items-center gap-1 overflow-hidden">
            {childPreviews?.map((child) => (
              <View key={child.id} className="h-5 w-5 shrink-0">
                <MiniChildBox icon={child.icon} fed={child.fed} spent={child.spent} />
              </View>
            ))}
          </View>
        </View>
      </Pressable>

      {showPriority && (
        <View
          className={`absolute items-center justify-center rounded-full bg-border ${widePriority ? "px-2" : ""}`}
          style={{
            pointerEvents: "none",
            left: -PRIORITY_SIZE / 2 - 4,
            top: 0,
            height: PRIORITY_SIZE,
            width: widePriority ? undefined : PRIORITY_SIZE,
          }}
        >
          <Text className="text-xs font-bold text-text">{priorityLabel}</Text>
        </View>
      )}

      <Pressable
        accessibilityRole={onTypeBadgePress ? "button" : undefined}
        accessibilityLabel={onTypeBadgePress ? `Edit ${onEditType ? "type" : "details"} for ${name}` : undefined}
        disabled={!onTypeBadgePress || editDisabled}
        accessibilityState={{ disabled: editDisabled }}
        onPress={onTypeBadgePress}
        hitSlop={4}
        className="absolute items-center justify-center rounded-full"
        style={{
          width: TYPE_BUTTON_SIZE,
          height: TYPE_BUTTON_SIZE,
          top: headerTop + (headerHeight - TYPE_BUTTON_SIZE) / 2,
          left: ROW_PADDING,
          backgroundColor: isContainer ? undefined : `${type.color}24`,
        }}
      >
        {progress !== undefined && (
          <View className="absolute inset-0 items-center justify-center">
            <ProgressRing size={TYPE_BUTTON_SIZE - 2} strokeWidth={1} progress={progress} color={type.color} />
          </View>
        )}
        <Icon name={type.icon} size={PIPE_HEADER_ICON_SIZE} color={type.color} />
      </Pressable>

      <View
        className="absolute flex-row items-center"
        style={{ right: ROW_PADDING, top: headerTop, height: headerHeight, columnGap: HEADER_ACTION_GAP }}
      >
        {action && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.accessibilityLabel}
            testID={action.testID}
            onPress={action.onPress}
            hitSlop={5}
            style={{ width: PIPE_HEADER_ACTION_SIZE, height: PIPE_HEADER_ACTION_SIZE }}
            className="items-center justify-center"
          >
            <Icon name={action.icon} size={20} color={colors.muted} />
          </Pressable>
        )}
        {onEdit && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit ${name}`}
            disabled={editDisabled}
            accessibilityState={{ disabled: editDisabled }}
            onPress={onEdit}
            hitSlop={5}
            style={{ width: PIPE_HEADER_ACTION_SIZE, height: PIPE_HEADER_ACTION_SIZE }}
            className={`items-center justify-center ${editDisabled ? "opacity-50" : ""}`}
          >
            <Icon name="settings-outline" size={PIPE_HEADER_ICON_SIZE} color={colors.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}
