import { useState } from "react";
import { AddPipeListButton } from "@features/pipes/components/AddPipeListButton/AddPipeListButton";
import type { PipeModel } from "@features/pipes/data/pipes";
import { AddPipeModal } from "./AddPipeModal/AddPipeModal";

export function AddChildPipeButton({ parentId }: { parentId: PipeModel["id"] }) {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <AddPipeListButton label="Add child pipe" onPress={() => setVisible(true)} />
      <AddPipeModal parentId={parentId} visible={visible} onClose={() => setVisible(false)} />
    </>
  );
}
