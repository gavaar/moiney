import { Text, TouchableOpacity } from "react-native";
import { colors } from "@/lib/styles";
import { Icon } from "@ui/Icon";

type Props = {
  label: string;
  onPress: () => void;
};

export function AddPipeListButton({ label, onPress }: Props) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="min-h-11 flex-row items-center justify-center gap-2 rounded-lg border border-border px-3 py-2"
      activeOpacity={0.5}
    >
      <Icon name="add" size={16} color={colors.secondarySoft} />
      <Text className="shrink text-center text-secondarySoft text-sm">{label}</Text>
    </TouchableOpacity>
  );
}
