import { Text, View } from "react-native";
import { availableContingencyFunding, fundingShortfall } from "@domain/pipes";
import { formatAmount } from "@/lib/format";
import { colors } from "@/lib/styles";
import { Icon, safeIconName, type IconName } from "@ui/Icon";

function AmountRow({ label, value, highlighted = false, icon }: { label: string; value: number; highlighted?: boolean; icon?: IconName }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${formatAmount(value)}`} className="flex-row items-start justify-between gap-1">
      {icon ? <Icon name={icon} size={12} color={colors.text} /> : null}
      <Text className="text-text text-sm flex-1">{label}</Text>
      <Text className={highlighted ? "text-warning text-sm" : "text-text text-sm"}>
        {formatAmount(value)}
      </Text>
    </View>
  );
}

type CoverageProps = {
  source: { fed: number; spent: number; pendingFedAdjustment: number };
  donor: { name: string; icon: string; fed: number; spent: number };
  amountCents: number;
};

export function CoverageDetails({ source, donor, amountCents }: CoverageProps) {
  const demand = fundingShortfall(source);
  const available = availableContingencyFunding(donor);
  const uncovered = demand - amountCents;

  return (
    <View className="gap-2" style={{ width: 320, maxWidth: "100%" }}>
      <Text className="text-warning text-sm">Estimate · Funding is not reserved</Text>
      <AmountRow label="Funding shortfall" value={demand} />
      <View className="gap-1">
        <AmountRow label={`${donor.name} funding`} value={available} icon={safeIconName(donor.icon)} />
        <Text className="text-muted text-xs">check donor pipe details for current breakdown</Text>
      </View>
      <AmountRow label="Possible coverage" value={amountCents} highlighted />
      <View className="gap-1">
        <AmountRow label="Still uncovered" value={uncovered} />
        <Text className="text-muted text-xs">The shortfall includes existing debt and accounts for payments and refunds made elsewhere.</Text>
      </View>
      <View className="border-t border-border" />
      <Text className="text-muted text-sm">Applied at settlement. Original expenses stay attributed to this pipe.</Text>
      <Text className="text-muted text-sm">Changing balances and settlement order, including scheduled sharing, can reduce actual coverage.</Text>
    </View>
  );
}

type CoverageProvidedProps = {
  donor: { fed: number; spent: number };
  allocations: readonly { source: { id: string; name: string }; amountCents: number }[];
  amountCents: number;
};

export function CoverageProvidedDetails({ donor, allocations, amountCents }: CoverageProvidedProps) {
  const available = availableContingencyFunding(donor);

  return (
    <View className="gap-2" style={{ width: 320, maxWidth: "100%" }}>
      <Text className="text-warning text-sm">Estimate · Funding is not reserved</Text>
      <AmountRow label="Available funding" value={available} />
      <View className="gap-2 border-y border-border py-2">
        {allocations.length > 0 ? allocations.map(({ source, amountCents: allocation }) => (
          <AmountRow key={source.id} label={source.name} value={allocation} highlighted />
        )) : <Text className="text-muted text-sm">No pipes could receive coverage right now.</Text>}
      </View>
      <AmountRow label="Possible coverage" value={amountCents} highlighted />
      <AmountRow label="Funding left if applied" value={available - amountCents} />
      <Text className="text-muted text-sm">Applied at settlement. These pipes share the available funds. Original expenses stay attributed to them.</Text>
      <Text className="text-muted text-sm">Changing balances and settlement order, including scheduled sharing, can change these allocations.</Text>
    </View>
  );
}
