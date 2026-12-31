import { Text, View } from "react-native";
import { formatAmount, formatSignedAmount } from "@/lib/format";
import { colors } from "@/lib/styles";
import { Icon, type IconName } from "@ui/Icon";

type Props = {
  label: string;
  value: number;
  highlighted?: boolean;
  signed?: boolean;
  icon?: IconName;
};

export function AmountRow({ label, value, highlighted, signed, icon }: Props) {
  const amount = signed ? formatSignedAmount(value) : formatAmount(value);
  return (
    <View accessible accessibilityLabel={`${label}, ${amount}`} className="flex-row items-start justify-between gap-1">
      {icon ? <Icon name={icon} size={12} color={colors.text} /> : null}
      <Text className="text-text text-sm flex-1">{label}</Text>
      <Text className={highlighted ? "text-warning text-sm" : "text-text text-sm"} style={{ fontVariant: ["tabular-nums"] }}>
        {amount}
      </Text>
    </View>
  );
}
