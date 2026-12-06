import type { ReactNode } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { Icon } from "@ui/Icon";
import { PillGroup } from "@ui/PillGroup/PillGroup";

type TabOption<T extends string> = {
  value: T;
  label: string;
  /** Hidden panels stay mounted. Use visibility to pause work while hidden. */
  renderContent: (visible: boolean) => ReactNode;
};

type Props<T extends string> = {
  options: readonly TabOption<T>[];
  value: T;
  expanded: boolean;
  onChange: (value: T, expanded: boolean) => void;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
};

export function ContentTabs<T extends string>({
  options,
  value,
  expanded,
  onChange,
  accessibilityLabel,
  style,
}: Props<T>) {
  return (
    <View className="gap-2" style={style}>
      <PillGroup
        options={options}
        value={value}
        onChange={(next) => onChange(next, true)}
        accessibilityLabel={accessibilityLabel}
        trailingControl={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${expanded ? "Collapse" : "Expand"} ${accessibilityLabel}`}
            accessibilityState={{ expanded }}
            aria-expanded={expanded}
            onPress={() => onChange(value, !expanded)}
            className="items-center justify-center border-l border-border"
            style={{ minWidth: 32 }}
          >
            <Icon name={expanded ? "chevron-down" : "chevron-up"} size={16} />
          </Pressable>
        }
      />
      {options.map((option) => {
        const visible = expanded && option.value === value;
        return (
          <View
            key={option.value}
            role="tabpanel"
            accessibilityLabel={option.label}
            style={{
              display: visible ? "flex" : "none",
              flexGrow: 1,
              flexShrink: 1,
              minHeight: 0,
            }}
          >
            {option.renderContent(visible)}
          </View>
        );
      })}
    </View>
  );
}
