import type { Ionicons, MaterialCommunityIcons, MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import type { InternalIconName } from "./components/InternalIcon/InternalIcon";

type CuratedIcon =
  | { family: "Ionicons"; name: ComponentProps<typeof Ionicons>["name"] }
  | { family: "MaterialCommunityIcons"; name: ComponentProps<typeof MaterialCommunityIcons>["name"] }
  | { family: "MaterialIcons"; name: ComponentProps<typeof MaterialIcons>["name"] }
  | { family: "Internal"; name: InternalIconName };

const CURATED_ICONS = [
  { name: "add", family: "Ionicons" as const },
  { name: "add-circle-outline", family: "Ionicons" as const },
  { name: "airplane-outline", family: "Ionicons" as const },
  { name: "align-horizontal-left", family: "MaterialCommunityIcons" as const },
  { name: "arrow-back", family: "Ionicons" as const },
  { name: "bank", family: "MaterialCommunityIcons" as const },
  { name: "bar-chart-outline", family: "Ionicons" as const },
  { name: "cafe", family: "Ionicons" as const },
  { name: "calendar-outline", family: "Ionicons" as const },
  { name: "calculate", family: "MaterialIcons" as const },
  { name: "camera-outline", family: "Ionicons" as const },
  { name: "car-sport-outline", family: "Ionicons" as const },
  { name: "card-multiple", family: "MaterialCommunityIcons" as const },
  { name: "card-outline", family: "Ionicons" as const },
  { name: "cart-outline", family: "Ionicons" as const },
  { name: "cash-outline", family: "Ionicons" as const },
  { name: "chatbubble-outline", family: "Ionicons" as const },
  { name: "checkmark", family: "Ionicons" as const },
  { name: "checkmark-circle", family: "Ionicons" as const },
  { name: "checkmark-done-outline", family: "Ionicons" as const },
  { name: "chevron-back", family: "Ionicons" as const },
  { name: "chevron-down", family: "Ionicons" as const },
  { name: "chevron-forward", family: "Ionicons" as const },
  { name: "chevron-up", family: "Ionicons" as const },
  { name: "information-circle-outline", family: "Ionicons" as const },
  { name: "close", family: "Ionicons" as const },
  { name: "close-circle", family: "Ionicons" as const },
  { name: "circle-half-full", family: "MaterialCommunityIcons" as const },
  { name: "document-text-outline", family: "Ionicons" as const },
  { name: "download-outline", family: "Ionicons" as const },
  { name: "eraser", family: "MaterialCommunityIcons" as const },
  { name: "ellipsis-vertical", family: "Ionicons" as const },
  { name: "eye", family: "Ionicons" as const },
  { name: "eye-off", family: "Ionicons" as const },
  { name: "film-outline", family: "Ionicons" as const },
  { name: "file-tree", family: "MaterialCommunityIcons" as const },
  { name: "filter", family: "Ionicons" as const },
  { name: "fitness-outline", family: "Ionicons" as const },
  { name: "flash-outline", family: "Ionicons" as const },
  { name: "food-apple", family: "MaterialCommunityIcons" as const },
  { name: "game-controller-outline", family: "Ionicons" as const },
  { name: "gift-outline", family: "Ionicons" as const },
  { name: "gesture-tap-hold", family: "MaterialCommunityIcons" as const },
  { name: "history", family: "MaterialCommunityIcons" as const },
  { name: "home-outline", family: "Ionicons" as const },
  { name: "home-sharp", family: "Ionicons" as const },
  { name: "laptop-outline", family: "Ionicons" as const },
  { name: "location-outline", family: "Ionicons" as const },
  { name: "lock-open-outline", family: "Ionicons" as const },
  { name: "lock-closed-outline", family: "Ionicons" as const },
  { name: "log-out", family: "Ionicons" as const },
  { name: "medkit-outline", family: "Ionicons" as const },
  { name: "musical-notes-outline", family: "Ionicons" as const },
  { name: "notifications-outline", family: "Ionicons" as const },
  { name: "paw-outline", family: "Ionicons" as const },
  { name: "pencil-outline", family: "Ionicons" as const },
  { name: "person-outline", family: "Ionicons" as const },
  { name: "phone-portrait-outline", family: "Ionicons" as const },
  { name: "piggy-bank", family: "MaterialCommunityIcons" as const },
  { name: "pipe", family: "MaterialCommunityIcons" as const },
  { name: "pipe-disconnected", family: "MaterialCommunityIcons" as const },
  { name: "pipe-leak", family: "MaterialCommunityIcons" as const },
  { name: "pipe-valve", family: "MaterialCommunityIcons" as const },
  { name: "pipe-wrench", family: "MaterialCommunityIcons" as const },
  { name: "playlist-add", family: "MaterialIcons" as const },
  { name: "ray-end-arrow", family: "MaterialCommunityIcons" as const },
  { name: "ray-start-arrow", family: "MaterialCommunityIcons" as const },
  { name: "reload-outline", family: "Ionicons" as const },
  { name: "repeat", family: "Ionicons" as const },
  { name: "repeat-once", family: "MaterialCommunityIcons" as const },
  { name: "restaurant-outline", family: "Ionicons" as const },
  { name: "restore", family: "MaterialCommunityIcons" as const },
  { name: "school-outline", family: "Ionicons" as const },
  { name: "search", family: "Ionicons" as const },
  { name: "settings-outline", family: "Ionicons" as const },
  { name: "share-outline", family: "Ionicons" as const },
  { name: "shield", family: "MaterialCommunityIcons" as const },
  { name: "shirt-outline", family: "Ionicons" as const },
  { name: "swap-horizontal-outline", family: "Ionicons" as const },
  { name: "trash-bin-outline", family: "Ionicons" as const },
  { name: "trash-outline", family: "Ionicons" as const },
  { name: "trending-down-outline", family: "Ionicons" as const },
  { name: "trending-up", family: "Ionicons" as const },
  { name: "trending-up-outline", family: "Ionicons" as const },
  { name: "timer-outline", family: "Ionicons" as const },
  { name: "tv-outline", family: "Ionicons" as const },
  { name: "upload", family: "MaterialCommunityIcons" as const },
  { name: "wallet-outline", family: "Ionicons" as const },
  { name: "water-outline", family: "Ionicons" as const },
  { name: "water-boiler", family: "MaterialCommunityIcons" as const },
  { name: "warning-outline", family: "Ionicons" as const },
  { name: "boiler", family: "Internal" as const },
  { name: "bomb-pipe", family: "Internal" as const },
  { name: "feed-pipe", family: "Internal" as const },
  { name: "instant-pipe", family: "Internal" as const },
  { name: "overflow-pipe", family: "Internal" as const },
  { name: "pipe-creation", family: "Internal" as const },
  { name: "pipe-deletion", family: "Internal" as const },
  { name: "pipe-fork", family: "Internal" as const },
  { name: "settlement", family: "Internal" as const },
  { name: "valve", family: "Internal" as const },
] as const satisfies readonly CuratedIcon[];

type IconDefinition = (typeof CURATED_ICONS)[number];
type IconName = IconDefinition["name"];

const iconsByName = new Map<string, IconDefinition>(CURATED_ICONS.map(icon => [icon.name, icon]));

export function isIconName(name: string | undefined | null): name is IconName {
  return typeof name === "string" && iconsByName.has(name);
}

export function getIcon(name: IconName): IconDefinition {
  const icon = iconsByName.get(name);
  if (!icon) throw new Error(`Unsupported icon: ${name}`);
  return icon;
}

export function safeIconName(
  name: string | undefined | null,
  fallback: IconName = "pipe",
): IconName {
  if (isIconName(name)) return name;
  return fallback;
}

export { CURATED_ICONS };
export type { IconName };
