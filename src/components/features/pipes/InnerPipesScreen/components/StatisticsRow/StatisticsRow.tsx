import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { Pressable, Text, useWindowDimensions, View, type ViewInstance } from "react-native";
import { Popover } from "@ui/Popover";
import { Icon, type IconName } from "@ui/Icon";
import { cn, colors } from "@/lib/styles";
import { formatAmount, formatSignedAmount } from "@/lib/format";
import type { PipeModel } from "@features/pipes/data/pipes";
import { AmountRow } from "./components/AmountRow/AmountRow";
import { MonthlyTargetDetails } from "./components/MonthlyTargetDetails/MonthlyTargetDetails";
import { MonthlyFundingDetails } from "./components/MonthlyFundingDetails/MonthlyFundingDetails";
import { capacityComparison, repaymentProgress } from "./capacity-comparison";
import { RemainingCapacityDetails } from "./components/RemainingCapacityDetails/RemainingCapacityDetails";
import { CoverageDetails, CoverageProvidedDetails } from "./CoverageDetails";
import { monthlySpendingProgress } from "@domain/statistics/monthlySpendingProgress";
import type { MonthlyFunding } from "@domain/statistics/monthlyFunding";
import { remainingCapacity } from "@domain/statistics/remainingCapacity";

const DAY_MS = 24 * 60 * 60 * 1000;
const GRID_GAP = 8;

type StatItem = {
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
> & {
  monthlySpent: number | undefined;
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

export function StatisticsRow({
  fed,
  spent,
  monthlySpent,
  monthlyFunding,
  capacity,
  pendingFedAdjustment = 0,
  sourceType,
  contributedFed = 0,
  rule,
  cronNextDate,
  coverage,
  coverageProvided,
  now,
}: Props) {
  const { fontScale } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);
  const progress = monthlySpent === undefined ? undefined : monthlySpendingProgress(capacity, monthlySpent, now);
  const pace = progress?.pace;
  const target = progress?.target;
  const recovery = target?.recovery;
  const growth =
    sourceType === "boiler" && contributedFed !== 0
      ? ((fed - contributedFed) / contributedFed) * 100
      : null;
  const growthLabel = growth === null ? "N/A" : formatGrowthPercentage(growth);
  const remaining = sourceType === "boiler" ? null : remainingStat({ capacity, fed, spent, pendingFedAdjustment });
  const [selectedStatId, setSelectedStatId] = useState<string | null>(null);
  if (selectedStatId === "remaining" && !remaining) setSelectedStatId(null);

  const daysLeft =
    (rule === "cron" || rule === "self_destruct") && cronNextDate != null
      ? Math.max(0, Math.ceil((cronNextDate - now) / DAY_MS))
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
    {
      displayValue: pace ? formatAmount(Math.round(pace.dailyAverageCents)) : "Loading",
      title: capacity > 0 ? "Spent this month per day" : "Daily net spending",
      description: pace ? (
        <View className="gap-2">
          <Text className="text-text text-sm">
            {pace.dailyAverageCents < 0 ? "Net spending averaged " : "An average of "}
            <Text className="text-errorMuted">{formatAmount(Math.round(pace.dailyAverageCents))}</Text>
            {pace.dailyAverageCents < 0 ? " per day over " : " was spent per day over "}
            <Text className="text-secondary">{pace.elapsedDays}</Text>
            {" "}{pace.elapsedDays === 1 ? "day" : "days"} this month.
          </Text>
          <Text className="text-text text-sm">
            Projected net spending for the month is{" "}
            <Text className={pace.projectedCents > capacity ? "text-errorDark" : "text-primaryDark"}>
              {formatAmount(pace.projectedCents)}
            </Text>.
          </Text>
          {capacity !== 0 ? (
            <Text className="text-text text-sm">
              You would finish{" "}
              <Text className={pace.projectedCents > capacity ? "text-error" : "text-primary"}>
                {capacityComparison(capacity, pace.projectedCents)}
              </Text>.
            </Text>
          ) : null}
        </View>
      ) : <Text className="text-muted text-sm">Loading monthly spending…</Text>,
      icon: "calculate",
      id: "pace",
    },
    {
      displayValue: target === undefined ? "Loading"
        : capacity < 0 ? repaymentProgress(target.difference).displayValue
        : formatAmount(Math.round(target.difference)),
      title: capacity < 0 ? "Repayment progress" : capacity === 0 ? "Refunds minus expenses" : "Accumulated allowance",
      tone: target === undefined ? undefined : target.difference < 0 ? "negative" : "positive",
      description: <MonthlyTargetDetails target={target} />,
      guidance: recovery?.status === "recovering"
        ? `Assuming no further spending, this value will be positive again in ${recovery.days} ${recovery.days === 1 ? "day" : "days"}.`
        : recovery?.status === "exhausted"
          ? "You’ve used up this month’s allowance. Avoid further spending this month."
          : undefined,
      icon: "playlist-add",
      id: "target",
    },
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
    ...(daysLeft != null && cronNextDate != null
      ? [
        {
          displayValue: String(daysLeft),
          title: "Days left",
          description: `This pipe will ${rule === "self_destruct" ? "self-destroy" : "settle"} automatically in ${daysLeft} ${daysLeft === 1 ? "day" : "days"} (${new Date(cronNextDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}).`,
          icon: "timer-outline" as IconName,
          id: "daysLeft",
        },
      ]
      : []),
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
