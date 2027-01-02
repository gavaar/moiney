import { useRef, useState } from "react";
import { Pressable, Text, View, type ViewInstance } from "react-native";
import { type Id } from "@convex/_generated/dataModel";
import { Popover } from "@ui/Popover";
import { Icon } from "@ui/Icon";
import { colors } from "@/lib/styles";
import { DeletePipeConfirmation } from "@features/pipes/InnerPipesScreen/components/DeletePipeConfirmation";
import { EditPipeModal } from "@features/pipes/components/EditPipeModal";
import { AddPipeModal } from "@features/pipes/InnerPipesScreen/components/AddPipeModal";
import { usePipeSelection } from "@features/pipes/context/PipeSelectionContext";
import { DistributionModal } from "./components/DistributionModal/DistributionModal";
import { AllocationModal } from "./components/AllocationModal/AllocationModal";

type OptionsButtonProps = {
  pipeId: Id<"pipes">;
  hasChildren?: boolean;
  disabled?: boolean;
  onAllocated?: (pipeId: Id<"pipes">) => void;
};

export function OptionsButton({ pipeId, hasChildren, disabled = false, onAllocated }: OptionsButtonProps) {
  const { selectedPipePath, selectPipe } = usePipeSelection();
  const [showOptions, setShowOptions] = useState(false);
  const [funding, setFunding] = useState<{ action: "allocate" | "distribute"; pipeId: Id<"pipes"> } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePipeId, setDeletePipeId] = useState(pipeId);
  const gearRef = useRef<ViewInstance>(null);

  return (
    <>
      <Pressable
        ref={gearRef}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Pipe options"
        accessibilityState={{ disabled, expanded: showOptions }}
        aria-expanded={showOptions}
        className={disabled ? "opacity-50" : undefined}
        onPress={() => setShowOptions(true)}
      >
        <Icon name="settings-outline" size={16} color={colors.muted} />
      </Pressable>

      <Popover
        visible={showOptions}
        onClose={() => setShowOptions(false)}
        anchorRef={gearRef}
        anchorPosition="left-start"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add pipe"
          className="flex-row items-center gap-2 px-2 py-1"
          onPress={() => {
            setShowOptions(false);
            setShowAddModal(true);
          }}
        >
          <Icon name="pipe-wrench" size={20} color={colors.text} />
          <Text className="text-text text-sm">Add pipe</Text>
        </Pressable>
        <View className="h-2" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Allocate funding"
          className="flex-row items-center gap-2 px-2 py-1"
          onPress={() => {
            setShowOptions(false);
            setFunding({ action: "allocate", pipeId });
          }}
        >
          <Icon name="swap-horizontal-outline" size={20} color={colors.secondary} />
          <Text className="text-text text-sm">Allocate funding</Text>
        </Pressable>
        {hasChildren && <>
          <View className="h-2" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Distribute available funding"
            className="flex-row items-center gap-2 px-2 py-1"
            onPress={() => {
              setShowOptions(false);
              setFunding({ action: "distribute", pipeId });
            }}
          >
            <Icon name="flash-outline" size={20} color={colors.secondary} />
            <Text className="text-text text-sm shrink">Distribute available funding</Text>
          </Pressable>
        </>}
        <View className="h-2" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit"
          className="flex-row items-center gap-2 px-2 py-1"
          onPress={() => {
            setShowOptions(false);
            setShowEditModal(true);
          }}
        >
          <Icon name="pencil-outline" size={20} color={colors.secondary} />
          <Text className="text-text text-sm">Edit</Text>
        </Pressable>
        <View className="h-2" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete"
          className="flex-row items-center gap-2 px-2 py-1"
          onPress={() => {
            setShowOptions(false);
            setDeletePipeId(pipeId);
            setShowDeleteModal(true);
          }}
        >
          <Icon name="trash-bin-outline" size={20} color={colors.error} />
          <Text className="text-text text-sm">Delete</Text>
        </Pressable>
      </Popover>

      {funding?.action === "allocate" && (
        <AllocationModal pipeId={funding.pipeId} onClose={() => setFunding(null)} onAllocated={onAllocated} />
      )}
      {funding?.action === "distribute" && <DistributionModal pipeId={funding.pipeId} onClose={() => setFunding(null)} />}

      <AddPipeModal
        parentId={pipeId}
        visible={showAddModal}
        onClose={() => setShowAddModal(false)}
      />

      {showEditModal && (
        <EditPipeModal
          visible={showEditModal}
          onClose={() => setShowEditModal(false)}
          pipeId={pipeId}
        />
      )}

      <DeletePipeConfirmation
        visible={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        pipeId={deletePipeId}
        onDeleted={() => {
          const deletedIndex = selectedPipePath.indexOf(deletePipeId);
          if (deletedIndex >= 0) selectPipe(selectedPipePath.slice(0, deletedIndex));
          setShowDeleteModal(false);
        }}
      />
    </>
  );
}
