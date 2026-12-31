import { useRef, useState, type ReactNode } from "react";
import { FlatList, Pressable, Text, View, type ViewInstance } from "react-native";
import { formatAmount } from "@/lib/format";
import { cn, colors } from "@/lib/styles";
import type { PipeModel } from "@features/pipes/data/pipes";
import { Icon, safeIconName } from "@ui/Icon";
import { Popover } from "@ui/Popover";

export type SpendingSource = Pick<PipeModel, "id" | "name" | "icon" | "spent">;

type Props = {
  total: number;
  own: number;
  childPipes: readonly SpendingSource[];
  children: ReactNode;
};

function SpendingRow({ label, amount, icon, total = false }: {
  label: string;
  amount: number;
  icon?: string;
  total?: boolean;
}) {
  const value = formatAmount(amount);
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      className={cn("flex-row items-center gap-2", total && "border-t border-border pt-2")}
    >
      {icon ? <Icon name={safeIconName(icon)} size={16} color={colors.muted} /> : null}
      <Text className={cn("flex-1 text-text text-sm", total && "font-bold")}>{label}</Text>
      <Text
        className={cn("text-sm text-right shrink", amount < 0 ? "text-primary" : "text-text", total && "font-bold")}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
    </View>
  );
}

export function SpendingBreakdown({ total, own, childPipes, children }: Props) {
  const [visible, setVisible] = useState(false);
  const anchorRef = useRef<ViewInstance>(null);

  return (
    <>
      <Pressable
        ref={anchorRef}
        accessibilityRole="button"
        accessibilityLabel={`Spent ${formatAmount(total)}, show spending breakdown`}
        accessibilityState={{ expanded: visible }}
        aria-expanded={visible}
        onPress={() => setVisible(true)}
        className="min-h-8 justify-center"
      >
        {children}
      </Pressable>
      <Popover visible={visible} onClose={() => setVisible(false)} anchorRef={anchorRef} anchorPosition="bottom" scrollable={false}>
        <FlatList
          data={childPipes}
          keyExtractor={pipe => pipe.id}
          style={{ width: 320, maxWidth: "100%", flexGrow: 0 }}
          contentContainerStyle={{ gap: 8 }}
          ListHeaderComponent={(
            <View className="gap-2">
              <Text accessibilityRole="header" className="font-bold text-md text-primaryMuted">Spending breakdown</Text>
              <SpendingRow label="This pipe" amount={own} />
              <Text className="text-muted text-xs">This pipe includes any spending inherited from deleted pipes.</Text>
            </View>
          )}
          renderItem={({ item }) => <SpendingRow label={item.name} icon={item.icon} amount={item.spent} />}
          ListFooterComponent={<SpendingRow label="Total" amount={total} total />}
        />
      </Popover>
    </>
  );
}
