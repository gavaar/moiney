import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { cn } from "@/lib/styles";

const TAB_MIN_HEIGHT = 32;

type Props<T extends string> = {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  trailingControl?: ReactNode;
};

export function PillGroup<T extends string>({ options, value, onChange, accessibilityLabel, trailingControl }: Props<T>) {
  return (
    <View
      className="overflow-hidden rounded-md bg-surface border border-border max-w-[960px]"
      style={{ width: "100%", flexDirection: "row" }}
    >
      <ScrollView
        horizontal
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, minWidth: 0, minHeight: TAB_MIN_HEIGHT }}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        {options.map(option => (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: value === option.value }}
            aria-selected={value === option.value}
            onPress={() => onChange(option.value)}
            className={cn("items-center justify-center", value === option.value && "bg-primaryDark/25")}
            style={{ minHeight: TAB_MIN_HEIGHT, minWidth: 100, flexGrow: 1, flexShrink: 1, flexBasis: 0 }}
          >
            <Text className="text-text font-medium" numberOfLines={1}>{option.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {trailingControl}
    </View>
  );
}
