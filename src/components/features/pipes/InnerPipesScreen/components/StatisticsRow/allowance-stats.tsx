import { Text, View } from "react-native";
import type { pipeAllowance } from "@domain/statistics/pipeAllowance";
import { formatAmount } from "@/lib/format";
import type { StatItem } from "./StatisticsRow";

type Allowance = ReturnType<typeof pipeAllowance>;

function formatRate(cents: number, negativeLabel: string) {
  if (cents < 0 && cents > -1) return `<0.01 ${negativeLabel}`;
  if (cents > 0 && cents < 1) return "<0.01";
  return formatAmount(cents < 0 ? -Math.round(-cents) : Math.round(Math.abs(cents)));
}

function rateMagnitude(cents: number) {
  const magnitude = Math.abs(cents);
  return magnitude > 0 && magnitude < 1 ? "less than 0.01" : formatAmount(Math.round(magnitude));
}

export function dailyStat(allowance: Allowance, hasChildren: boolean, pending: number): StatItem {
  const repayment = allowance != null && allowance.currentBalanceCents < 0;
  const stat = {
    id: "daily",
    title: repayment ? "Daily repayment" : "Daily allowance",
    icon: repayment ? "trending-down-outline" : "wallet-outline",
  } as const;
  if (!allowance) return { ...stat, displayValue: "Unavailable", description: "The next deadline is unknown." };

  const { dailyAllowanceCents: rate, currentBalanceCents, period: { remainingDays: days } } = allowance;
  if (rate === null) {
    return { ...stat, displayValue: "Due", description: "This period has ended. Daily guidance stops on the scheduled date." };
  }

  const amount = Math.abs(rate) >= 1 ? `about ${rateMagnitude(rate)}` : rateMagnitude(rate);
  return {
    ...stat,
    displayValue: formatRate(rate, "owed"),
    description: (
      <View className="gap-2">
        <Text className="text-sm text-text">
          {rate === 0 ? "There is no balance left to spread over this period."
            : `With a balance of ${formatAmount(currentBalanceCents)}, you can ${repayment ? "repay" : "spend"} ${amount} per day.`}
        </Text>
        <Text className="text-sm text-muted">
          {days} {days === 1 ? "day remains" : "days remain"} including today.
          {hasChildren ? " The balance includes all children. The daily amount uses the days left this month." : ""}
          {pending !== 0 ? " Pending adjustments apply at settlement." : ""}
        </Text>
      </View>
    ),
  };
}

function missingProgress(loading: boolean) {
  return {
    displayValue: loading ? "Loading" : "Unavailable",
    description: loading ? "Loading monthly spending…" : "The period dates are missing or leave no days to measure.",
  };
}

export function paceStat(allowance: Allowance): StatItem {
  const stat = { id: "pace", title: "Daily net spending", icon: "calculate" } as const;
  const pace = allowance ? allowance.pace : null;
  if (!pace) return { ...stat, ...missingProgress(pace === undefined) };

  const average = formatRate(pace.dailyAverageCents, "refunded");
  return {
    ...stat,
    displayValue: average,
    description: (
      <View className="gap-2">
        <Text className="text-sm text-text">
          Net spending averaged {average} per day over {pace.elapsedDays} {pace.elapsedDays === 1 ? "day" : "days"} this period.
        </Text>
        <Text className="text-sm text-text">
          {pace.projectedCents === null ? "Projection unavailable for this amount."
            : `Projected net spending for this period is ${formatAmount(pace.projectedCents)}.`}
        </Text>
      </View>
    ),
  };
}

function repaymentProgress(difference: number) {
  if (difference === 0) return { displayValue: formatAmount(0), description: "on target" };

  const direction = difference < 0 ? "behind" : "ahead";
  return {
    displayValue: Math.abs(difference) < 1 ? `<0.01 ${direction}` : formatRate(difference, direction),
    description: `${rateMagnitude(difference)} ${direction}`,
  };
}

export function targetStat(allowance: Allowance): StatItem {
  const stat = { id: "target", title: "Accumulated allowance", icon: "playlist-add" } as const;
  const target = allowance ? allowance.target : null;
  if (!target) return { ...stat, ...missingProgress(target === undefined) };

  const { budgetCents, spentCents, dailyTargetCents, targetToDateCents, accumulatedAllowanceCents, recovery } = target;
  const period = allowance?.period.progress;
  const progress = budgetCents < 0 ? repaymentProgress(accumulatedAllowanceCents) : null;
  const displayValue = progress?.displayValue ?? formatRate(accumulatedAllowanceCents, "over");
  const tone = accumulatedAllowanceCents < 0 ? "negative" : "positive";
  if (budgetCents === 0) {
    return {
      ...stat,
      title: "Refunds minus expenses",
      displayValue,
      tone,
      description: `With a budget of zero, refunds minus expenses total ${displayValue} this period.`,
    };
  }

  return {
    ...stat,
    title: progress ? "Repayment progress" : stat.title,
    displayValue,
    tone,
    description: (
      <View className="gap-2">
        <Text className="text-sm text-text">
          A {progress ? "repayment target" : "budget"} of {formatAmount(Math.abs(budgetCents))} works out to{" "}
          {rateMagnitude(dailyTargetCents)} per day and {rateMagnitude(targetToDateCents)} through today.
        </Text>
        <Text className="text-sm text-text">
          Net spending this period is {formatAmount(spentCents)}.{" "}
          {progress ? `You’re ${progress.description}.` : `Your accumulated allowance is ${displayValue}.`}
        </Text>
        <Text className="text-sm text-muted">
          {period ? `${period.elapsedDays} of ${period.totalDays} days counted. ` : ""}
          Funding changes update the target for the entire period.
          {progress ? " Progress compares expenses and refunds with that target." : ""}
        </Text>
      </View>
    ),
    guidance: recovery?.status === "recovering"
      ? `Assuming no further spending, this value will be positive again in ${recovery.days} ${recovery.days === 1 ? "day" : "days"}.`
      : recovery?.status === "exhausted"
        ? "You’ve used up this period’s allowance. It won’t recover before the period ends."
        : undefined,
  };
}
