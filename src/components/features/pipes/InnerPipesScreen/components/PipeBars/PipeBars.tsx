import { DimensionValue, Text, View } from "react-native";
import { formatAmount } from "@/lib/format";
import { colors } from "@/lib/styles";
import { ownPipeSpending } from "@domain/pipes";
import { Icon } from "@ui/Icon";
import { SpendingBreakdown, type SpendingSource } from "./components/SpendingBreakdown/SpendingBreakdown";

type PipeBarsProps = {
  fed: number;
  spent: number;
  capacity: number;
  contributedFed?: number;
  /** Omit while inactive. Changing pipeId dismisses an open breakdown. */
  breakdown?: {
    pipeId: SpendingSource["id"];
    children: readonly SpendingSource[];
  };
  pendingFedAdjustment?: number;
  instantLeaf?: boolean;
  coverageProvidedCents?: number;
};

// todo: unify BarRow and FedBarRow into a single component that can handle both cases, since they share a lot of logic and styling.
function BarRow({
  label,
  value,
  maxAbs,
  color,
  dashed,
  showInfo,
  coverageProvidedCents = 0,
}: {
  label: string;
  value: number;
  maxAbs: number;
  color: string;
  dashed?: boolean;
  showInfo?: boolean;
  coverageProvidedCents?: number;
}) {
  const w = `${(Math.abs(value) / maxAbs) * 100}%` as DimensionValue;
  const anchorClass = value < 0 ? "right-0" : "left-0";

  return (
    <View className="flex-row items-center" accessible={coverageProvidedCents > 0} accessibilityLabel={coverageProvidedCents > 0 ? `${formatAmount(value)} spent, ${formatAmount(coverageProvidedCents)} possible coverage provided` : undefined}>
      <Text className="text-muted text-xs w-16">
        {label}{showInfo ? <> <Icon name="information-circle-outline" size={14} color={colors.muted} /></> : null}
      </Text>
      <View className="flex-1 relative h-1">
        <View
          testID={`bar-${label}-fill`}
          className={`absolute ${anchorClass}`}
          style={
            dashed
              ? {
                  width: w,
                  top: 1.5,
                  borderTopWidth: 1,
                  borderStyle: "dashed",
                  borderColor: color,
                }
              : {
                  width: w,
                  top: 0,
                  bottom: 0,
                  backgroundColor: color,
                  borderRadius: 1,
                }
          }
        />
        {coverageProvidedCents > 0 ? (
          <View
            testID={`bar-${label}-coverage-fill`}
            className="absolute"
            style={{
              left: `${(Math.max(0, value) / maxAbs) * 100}%`,
              width: `${(coverageProvidedCents / maxAbs) * 100}%`,
              top: 0,
              bottom: 0,
              backgroundColor: colors.warningMuted,
              borderRadius: 1,
            }}
          />
        ) : null}
      </View>
      <Text className="text-xs w-16 text-right text-text">
        {formatAmount(value + coverageProvidedCents)}
      </Text>
    </View>
  );
}

function FedBarRow({
  fed,
  pendingFedAdjustment,
  maxAbs,
}: {
  fed: number;
  pendingFedAdjustment: number;
  maxAbs: number;
}) {
  const fedWidth = (Math.abs(fed) / maxAbs) * 100;
  const adjustmentWidth =
    (Math.min(Math.abs(pendingFedAdjustment), Math.abs(fed)) / maxAbs) * 100;
  const fedStart = fed < 0 ? 100 - fedWidth : 0;
  const adjustmentStart =
    pendingFedAdjustment > 0 ? fedStart : fedStart + fedWidth - adjustmentWidth;

  return (
    <View className="flex-row items-center">
      <Text className="text-muted text-xs w-16">fed</Text>
      <View className="flex-1 relative h-1">
        <View
          testID="bar-fed-fill"
          className={`absolute ${fed < 0 ? "right-0" : "left-0"}`}
          style={{
            width: `${fedWidth}%`,
            top: 0,
            bottom: 0,
            backgroundColor: fed < 0 ? colors.error : colors.primary,
            borderRadius: 1,
          }}
        />
        {pendingFedAdjustment !== 0 && adjustmentWidth > 0 ? (
          <View
            testID="bar-fed-adjustment-fill"
            className="absolute"
            style={{
              left: `${adjustmentStart}%`,
              width: `${adjustmentWidth}%`,
              top: 0,
              bottom: 0,
              backgroundColor: colors.accent,
              borderRadius: 1,
            }}
          />
        ) : null}
      </View>
      <Text className="text-xs w-16 text-right text-text">
        {formatAmount(fed)}
      </Text>
    </View>
  );
}

export function PipeBars({
  fed,
  spent,
  capacity,
  contributedFed = 0,
  breakdown,
  pendingFedAdjustment = 0,
  instantLeaf = false,
  coverageProvidedCents = 0,
}: PipeBarsProps) {
  const showSpent = !instantLeaf || spent !== 0 || coverageProvidedCents > 0;
  const maxAbs = Math.max(
    1,
    Math.abs(fed),
    Math.abs(capacity),
    Math.abs(contributedFed),
    Math.abs(spent) + coverageProvidedCents,
  );
  const ownSpent = ownPipeSpending(spent, breakdown?.children ?? []);
  const hasBreakdown = breakdown !== undefined && breakdown.children.length > 0 && ownSpent !== 0;
  const spentBar = (
    <BarRow
      label="spent"
      value={spent}
      maxAbs={maxAbs}
      color={spent < 0 ? colors.primary : colors.error}
      coverageProvidedCents={coverageProvidedCents}
      showInfo={hasBreakdown}
    />
  );
  return (
    <View className="gap-1">
      <FedBarRow
        fed={fed}
        pendingFedAdjustment={pendingFedAdjustment}
        maxAbs={maxAbs}
      />
      <BarRow
        label="capacity"
        value={capacity}
        maxAbs={maxAbs}
        color={capacity < 0 ? colors.errorDark : colors.error}
        dashed
      />
      {contributedFed !== 0 ? (
        <BarRow
          label="contributed"
          value={contributedFed}
          maxAbs={maxAbs}
          color={contributedFed < 0 ? colors.errorDark : colors.primary}
          dashed
        />
      ) : null}
      {showSpent && (hasBreakdown ? (
        <SpendingBreakdown key={breakdown.pipeId} own={ownSpent} total={spent} childPipes={breakdown.children}>
          {spentBar}
        </SpendingBreakdown>
      ) : spentBar)}
    </View>
  );
}
