import { useState } from "react";
import { AddPipeListButton } from "@features/pipes/components/AddPipeListButton/AddPipeListButton";
import { PipeFormModal } from "@features/pipes/PipeForm/PipeFormModal";

export function AddFeedButton() {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <AddPipeListButton label="Add new pipe" onPress={() => setVisible(true)} />
      {visible ? <PipeFormModal mode="create" typePickerInitiallyExpanded onClose={() => setVisible(false)} /> : null}
    </>
  );
}
