import { Text, View } from "react-native";
import type { MonthlyFunding } from "@domain/statistics/monthlyFunding";
import { AmountRow } from "../AmountRow/AmountRow";

export function MonthlyFundingDetails({ funding }: { funding: MonthlyFunding | undefined }) {
  if (!funding) {
    return <Text className="text-muted text-sm">Loading monthly funding…</Text>;
  }

  return (
    <View className="gap-2" style={{ width: 320, maxWidth: "100%" }}>
      <AmountRow label="Received" value={funding.receivedCents} />
      <AmountRow label="Released" value={funding.releasedCents} />
      <View className="border-t border-border pt-2">
        <AmountRow label="Net funding" value={funding.netCents} signed />
      </View>
      <Text className="text-text text-sm">
        Counts feeds, transfers and allocations this UTC month for this pipe and all its children.
        {" "}Moves within this group are excluded.
      </Text>
      <Text className="text-muted text-sm">
        In the first month of tracking, earlier allocations may be missing.
      </Text>
    </View>
  );
}
