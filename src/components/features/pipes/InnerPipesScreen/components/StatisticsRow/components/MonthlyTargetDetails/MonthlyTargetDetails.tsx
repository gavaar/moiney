import { Text, View } from "react-native";
import { formatAmount } from "@/lib/format";
import type { monthlySpendingProgress } from "@domain/statistics/monthlySpendingProgress";
import { repaymentProgress } from "../../capacity-comparison";

type Props = {
  target: ReturnType<typeof monthlySpendingProgress>["target"] | undefined;
};

export function MonthlyTargetDetails({ target }: Props) {
  if (!target) {
    return <Text className="text-muted text-sm">Loading monthly spending…</Text>;
  }

  const { capacityCents: capacity, spentCents: monthlySpent, dailyTarget, targetToDate, difference } = target;
  if (capacity === 0) {
    return (
      <Text className="text-text text-sm">
        This pipe has zero capacity. Refunds minus expenses this month total {formatAmount(difference)}.
      </Text>
    );
  }

  if (capacity < 0) {
    const progress = repaymentProgress(difference);
    return (
      <View className="gap-2">
        <Text className="text-text text-sm">
          A repayment target of {formatAmount(-capacity)} works out to {formatAmount(Math.round(-dailyTarget))} per day
          {" and "}{formatAmount(Math.round(-targetToDate))} through today.
        </Text>
        <Text className="text-text text-sm">
          Your net spending this month is {formatAmount(monthlySpent)}, putting you{" "}
          <Text className={difference < 0 ? "text-error" : "text-primary"}>{progress.description}</Text>.
        </Text>
        <Text className="text-muted text-sm">
          Progress compares expenses and refunds with your target. Transfers and funding are excluded.
        </Text>
      </View>
    );
  }

  return (
    <View className="gap-2">
      <Text className="text-text text-sm">
        A capacity of <Text className="text-secondary">{formatAmount(capacity)}</Text>
        {" gives you "}<Text className="text-secondary">{formatAmount(Math.round(dailyTarget))}</Text> per day this month.
      </Text>
      <Text className="text-text text-sm">
        Adding up to today, that gives you an allowance of{" "}
        <Text className="text-primary">{formatAmount(Math.round(targetToDate))}</Text>.
      </Text>
      <Text className="text-text text-sm">
        You’ve spent <Text className="text-errorMuted">{formatAmount(monthlySpent)}</Text> this month,
        {" leaving an accumulated allowance of "}
        <Text className={difference < 0 ? "text-error" : "text-primary"}>
          {formatAmount(Math.round(difference))}
        </Text>.
      </Text>
    </View>
  );
}
