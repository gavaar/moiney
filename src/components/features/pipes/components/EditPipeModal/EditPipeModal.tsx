import type { Id } from "@convex/_generated/dataModel";
import { usePipeCatalog } from "@features/pipes/context/PipeCatalogContext";
import { PipeFormModal } from "@features/pipes/PipeForm/PipeFormModal";

export type PipeEditorEntry = "settings" | "typeOverview";

type Props = {
  visible: boolean;
  onClose: () => void;
  pipeId: Id<"pipes">;
  /** Roots and parents have a single details page for either entry. */
  entry?: PipeEditorEntry;
};

export function EditPipeModal({ visible, onClose, pipeId, entry = "settings" }: Props) {
  const { pipesById } = usePipeCatalog();
  const pipe = pipesById?.[pipeId];
  const initialStep = entry === "typeOverview" ? 0 : 1;
  return visible && pipe ? <PipeFormModal key={pipeId} mode="edit" pipe={pipe} initialStep={initialStep} onClose={onClose} /> : null;
}
