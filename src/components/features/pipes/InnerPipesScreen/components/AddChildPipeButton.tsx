import { useState } from "react";
import { Text, TouchableOpacity } from "react-native";
import { colors } from "@/lib/styles";
import { Icon } from "@ui/Icon";
import type { PipeModel } from "@features/pipes/data/pipes";
import { AddPipeModal } from "./AddPipeModal/AddPipeModal";

export function AddChildPipeButton({ parentId }: { parentId: PipeModel["id"] }) {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <TouchableOpacity
        onPress={() => setVisible(true)}
        accessibilityRole="button"
        accessibilityLabel="Add child pipe"
        className="min-h-11 flex-row items-center justify-center gap-2 rounded-lg border border-border px-3 py-2"
        activeOpacity={0.5}
      >
        <Icon name="add" size={16} color={colors.secondarySoft} />
        <Text className="text-secondarySoft text-sm">Add child pipe</Text>
      </TouchableOpacity>
      <AddPipeModal parentId={parentId} visible={visible} onClose={() => setVisible(false)} />
    </>
  );
}
