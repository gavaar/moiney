import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { Pressable, Text, useWindowDimensions, View, type ViewInstance } from "react-native";
import { Popover } from "@ui/Popover";
import { Icon, type IconName } from "@ui/Icon";
import { cn, colors } from "@/lib/styles";
import { formatAmount, formatSignedAmount } from "@/lib/format";
import type { PipeModel } from "@features/pipes/data/pipes";
import { AmountRow } from "./components/AmountRow/AmountRow";
import { MonthlyFundingDetails } from "./components/MonthlyFundingDetails/MonthlyFundingDetails";
import { RemainingCapacityDetails } from "./components/RemainingCapacityDetails/RemainingCapacityDetails";
import { CoverageDetails, CoverageProvidedDetails } from "./CoverageDetails";
import type { MonthlyFunding } from "@domain/statistics/monthlyFunding";
import { remainingCapacity } from "@domain/statistics/remainingCapacity";
import { pipeAllowance } from "@domain/statistics/pipeAllowance";
import { remainingUtcDays } from "@domain/statistics/accountingPeriod";
import type { MonthlySpendingTotals } from "@domain/statistics/monthlySpending";
import { dailyStat, paceStat, targetStat } from "./allowance-stats";

const GRID_GAP = 8;

export type StatItem = {
  displayValue: string;
  estimated?: boolean;
  title: string;
  description: ReactNode;
  guidance?: string;
  id: string;
  icon: IconName;
  testID?: string;
  tone?: "external" | "negative" | "positive" | "growth-non-negative" | "warning";
};

type Props = Pick<PipeModel,
  "fed" | "spent" | "capacity" | "pendingFedAdjustment" | "sourceType" | "contributedFed" | "rule" | "cronNextDate"
  | "createdAt" | "balancePeriodStart"
> & {
  hasChildren: boolean;
  monthlySpending: MonthlySpendingTotals | undefined;
  monthlyFunding: MonthlyFunding | undefined;
  coverage?: Omit<ComponentProps<typeof CoverageDetails>, "source">;
  coverageProvided?: Omit<ComponentProps<typeof CoverageProvidedDetails>, "donor">;
  now: number;
};

function formatGrowthPercentage(value: number): string {
  const rounded = Number(value.toFixed(2));
  if (rounded === 0) return "0%";
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

function remainingStat(balances: Required<Pick<Props, "capacity" | "fed" | "spent" | "pendingFedAdjustment">>): StatItem | null {
  const remaining = remainingCapacity(balances);
  if (!remaining) return null;
  if (remaining.kind === "budget") {
    return {
      id: "remaining",
      title: "Remaining capacity",
      icon: "circle-half-full",
      displayValue: formatAmount(remaining.remainingCents),
      description: <RemainingCapacityDetails {...balances} remainingCents={remaining.remainingCents} />,
    };
  }

  const exceeded = remaining.remainingCents < 0;
  const title = exceeded ? "Over borrowing limit" : "Unused borrowing limit";
  const amount = Math.abs(remaining.remainingCents);
  return {
    id: "remaining",
    title,
    icon: exceeded ? "warning-outline" : "card-outline",
    tone: exceeded ? "warning" : undefined,
    displayValue: formatAmount(amount),
    description: (
      <View className="gap-2" style={{ width: 320, maxWidth: "100%" }}>
        <View className="gap-1">
          <AmountRow label="Funding" value={balances.fed} />
          <AmountRow label="Tracked spending" value={balances.spent} />
        </View>
        <View className="gap-1 border-t border-border pt-2">
          <AmountRow label="Outstanding debt" value={remaining.debtCents} />
          <AmountRow label="Borrowing limit" value={remaining.limitCents} />
        </View>
        <View className="border-t border-border pt-2">
          <AmountRow label={title} value={amount} highlighted={exceeded} />
        </View>
        <Text className="text-sm text-text">
          Only a negative balance uses credit. The limit is a guide and does not block borrowing.
        </Text>
        {balances.pendingFedAdjustment !== 0 ? (
          <Text className="text-sm text-muted">Pending adjustments apply at settlement.</Text>
        ) : null}
      </View>
    ),
  };
}

function deadlineStat(rule: "cron" | "self_destruct", deadline: number, now: number): StatItem {
  const days = remainingUtcDays(now, deadline);
  const event = rule === "self_destruct" ? "self-destroy" : "settle";
  const date = new Date(deadline).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  return {
    id: "daysLeft",
    title: "Days left",
    icon: "timer-outline",
    displayValue: String(days),
    description: days === 0
      ? `This pipe is due to ${event} automatically (scheduled for ${date} UTC).`
      : `This pipe will ${event} automatically in ${days} ${days === 1 ? "day" : "days"} (${date} UTC).`,
  };
}

export function StatisticsRow(props: Props) {
  const {
    fed,
    spent,
    monthlySpending,
    monthlyFunding,
    capacity,
    pendingFedAdjustment = 0,
    sourceType,
    contributedFed = 0,
    rule,
    cronNextDate,
    coverage,
    coverageProvided,
    hasChildren,
    now,
  } = props;
  const allowance = pipeAllowance(props, { hasChildren, now, monthly: monthlySpending });
  const { fontScale } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);
  const growth =
    sourceType === "boiler" && contributedFed !== 0
      ? ((fed - contributedFed) / contributedFed) * 100
      : null;
  const growthLabel = growth === null ? "N/A" : formatGrowthPercentage(growth);
  const remaining = sourceType === "boiler" ? null : remainingStat({ capacity, fed, spent, pendingFedAdjustment });
  const [selectedStatId, setSelectedStatId] = useState<string | null>(null);
  if (selectedStatId === "remaining" && !remaining) setSelectedStatId(null);

  const deadline = (rule === "cron" || rule === "self_destruct") && cronNextDate != null && Number.isFinite(cronNextDate)
    ? deadlineStat(rule, cronNextDate, now)
    : null;

  const stats: StatItem[] = [
    ...(sourceType === "boiler"
      ? [
        {
          displayValue: growthLabel,
          title: "Growth",
          description: `This pipe has received ${formatAmount(contributedFed)} value, but now holds ${formatAmount(fed)}, meaning it has grown ${growthLabel}.`,
          icon: "trending-up" as IconName,
          id: "growth",
          testID: "boiler-growth-chip",
          tone:
                growth !== null && growth < 0
                   ? ("negative" as const)
                  : ("growth-non-negative" as const),
        },
      ]
      : []),
    ...(remaining ? [remaining] : []),
    {
      displayValue: monthlyFunding ? formatSignedAmount(monthlyFunding.netCents) : "Loading",
      title: "Monthly net funding",
      description: <MonthlyFundingDetails funding={monthlyFunding} />,
      icon: "cash-outline",
      id: "monthlyFunding",
    },
    dailyStat(allowance, hasChildren, pendingFedAdjustment),
    paceStat(allowance),
    targetStat(allowance),
    ...(pendingFedAdjustment !== 0
      ? [
        {
          displayValue: formatSignedAmount(pendingFedAdjustment),
          title:
                pendingFedAdjustment > 0
                  ? "Paid elsewhere"
                  : "Refunded elsewhere",
          description: (
            <View className="gap-2">
              <Text className="text-text text-sm">
                {pendingFedAdjustment > 0
                  ? "Expenses were added and counted towards this pipe’s spending budget, but actual funding was taken from somewhere else."
                  : "Refunds were added and reduced this pipe’s spending, but actual funding was received somewhere else."}
              </Text>
              <Text className="text-text text-sm">
                The settlement calculation {pendingFedAdjustment > 0 ? "adds" : "subtracts"}{" "}
                <Text className="text-accent">{formatAmount(Math.abs(pendingFedAdjustment))}</Text> before checking for a funding shortfall.
              </Text>
            </View>
          ),
          icon: "swap-horizontal-outline" as IconName,
          id: "external",
          testID: "external-adjustment-chip",
          tone: "external" as const,
        },
      ]
      : []),
    ...(coverageProvided ? [
      {
        displayValue: formatAmount(coverageProvided.amountCents),
        title: "Possible coverage provided",
        estimated: true,
        tone: "warning" as const,
        description: <CoverageProvidedDetails donor={{ fed, spent }} {...coverageProvided} />,
        icon: "shield" as IconName,
        id: "coverageProvided",
      }
    ] : []),
    ...(coverage ? [
      {
        displayValue: formatAmount(coverage.amountCents),
        title: "Possible coverage",
        estimated: true,
        tone: "warning" as const,
        description: <CoverageDetails source={{ fed, spent, pendingFedAdjustment }} {...coverage} />,
        icon: "shield" as IconName,
        id: "coverage",
      }
    ] : []),
    ...(deadline ? [deadline] : []),
  ];

  // Reserve room for the icon, padding, and the longest amount without shrinking text.
  let longestValueLength = 0;
  for (const { displayValue, estimated } of stats) {
    longestValueLength = Math.max(longestValueLength, displayValue.length + (estimated ? 2 : 0));
  }
  const minPillWidth = Math.max(96, 36 + longestValueLength * 8 * fontScale);
  const columns = Math.max(2, Math.min(
    fontScale <= 1.2 ? 4 : 2,
    Math.floor((gridWidth + GRID_GAP) / (minPillWidth + GRID_GAP)),
  ));

  return (
    <View
      className="flex-row flex-wrap items-stretch justify-start"
      style={{ columnGap: GRID_GAP, rowGap: 4 }}
      onLayout={({ nativeEvent }) => setGridWidth(nativeEvent.layout.width)}
    >
      {stats.map((stat) => (
        <View
          key={stat.id}
          style={{ width: gridWidth > 0 ? Math.max(0, (gridWidth - GRID_GAP * (columns - 1)) / columns) : "48%" }}
        >
          <StatPill
            stat={stat}
            visible={selectedStatId === stat.id}
            onOpen={() => setSelectedStatId(stat.id)}
            onClose={() => setSelectedStatId(null)}
          />
        </View>
      ))}
    </View>
  );
}

function StatPill({ stat, visible, onOpen, onClose }: {
  stat: StatItem;
  visible: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const anchorRef = useRef<ViewInstance>(null);
  return (
    <>
      <Pressable
        ref={anchorRef}
        testID={stat.testID}
        className={cn(
          "grow flex-row items-center justify-center gap-1 border px-2 py-1 rounded-md min-h-8",
          stat.tone === "negative"
             ? "border-errorMuted/40 bg-errorMuted/5"
            : stat.tone === "positive"
               ? "border-primaryMuted/40 bg-primaryMuted/5"
            : stat.tone === "growth-non-negative"
               ? "border-secondarySoft/40 bg-secondarySoft/5"
              : stat.tone === "external"
                 ? "border-accentMuted/40 bg-accentMuted/5"
                : stat.tone === "warning"
                   ? "border-warningSoft/40 bg-warningSoft/5"
                  : "border-muted/50",
        )}
        accessibilityRole="button"
        accessibilityLabel={`${stat.title}, ${stat.displayValue}${stat.estimated ? ", estimated" : ""}`}
        onPress={onOpen}
      >
        <Icon
          name={stat.icon}
          size={14}
          color={
            stat.tone === "negative"
               ? colors.errorMuted
              : stat.tone === "positive"
                 ? colors.primaryMuted
              : stat.tone === "growth-non-negative"
                 ? colors.secondarySoft
                : stat.tone === "external"
                   ? colors.accentMuted
                  : stat.tone === "warning"
                     ? colors.warningSoft
                    : colors.text
          }
        />
        <Text
          className={cn(
            "text-sm shrink",
            stat.tone === "negative"
               ? "text-errorMuted"
              : stat.tone === "positive"
                 ? "text-primaryMuted"
              : stat.tone === "growth-non-negative"
                 ? "text-secondarySoft"
                : stat.tone === "external"
                   ? "text-accentMuted"
                  : stat.tone === "warning"
                     ? "text-warningSoft"
                    : "text-text",
          )}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {stat.displayValue}
          {stat.estimated ? <Text className="text-muted text-sm"> ?</Text> : null}
        </Text>
      </Pressable>

      <Popover
        visible={visible}
        onClose={onClose}
        anchorRef={anchorRef}
        anchorPosition="bottom"
      >
        <Text className="font-bold text-md text-primaryMuted mb-2">{stat.title}:</Text>
        {typeof stat.description === "string"
          ? <Text className="text-text text-sm">{stat.description}</Text>
          : stat.description}
        {stat.guidance ? <Text className="text-text text-sm mt-1">{stat.guidance}</Text> : null}
      </Popover>
    </>
  );
}
