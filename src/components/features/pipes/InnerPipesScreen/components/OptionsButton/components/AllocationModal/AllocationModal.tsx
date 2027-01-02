import { useLayoutEffect, useState } from "react";
import { Text, View } from "react-native";
import { useMutation } from "convex/react";
import { pipeFundingMode } from "@domain/pipes";
import { api } from "@convex/_generated/api";
import { usePipeCatalog } from "@features/pipes/context/PipeCatalogContext";
import type { PipeModel } from "@features/pipes/data/pipes";
import { buildPipeTree, PipeTreeItem } from "@features/pipes/PipeTree";
import { useEventHistoryCache } from "@features/transactions/cache/EventHistoryCacheContext";
import { Button } from "@ui/Button";
import { Form, FormActionRow, formBuilder } from "@ui/Form";
import { useFormDismissal } from "@ui/Form/use-form-dismissal";
import { Icon } from "@ui/Icon";
import { ModalShell } from "@ui/Modal";
import type { TreeItemState } from "@ui/TreeList";
import { colors } from "@/lib/styles";
import { allocationTree, previewAllocation } from "./allocation-preview";

type Draft = { from: string | null; to: string | null; amount: string; description: string };
type Fields = Draft & { acknowledged: boolean };

function pipeOption(pipe: PipeModel, state?: TreeItemState) {
  return <PipeTreeItem pipe={pipe} state={state} />;
}

type AllocationModalProps = {
  pipeId: PipeModel["id"];
  onClose: () => void;
  onAllocated?: (pipeId: PipeModel["id"]) => void;
};

export function AllocationModal({ pipeId, onClose, onAllocated }: AllocationModalProps) {
  const { allPipes } = usePipeCatalog();
  const tree = allocationTree(allPipes ?? [], pipeId);
  const pipes = tree.map(node => node.pipe);
  const [initial] = useState<Draft>(() => {
    const selected = pipes.find(pipe => pipe.id === pipeId);
    const empty = { amount: "", description: "" };
    if (!selected?.parentId) return { ...empty, from: pipeId, to: null };
    const from = pipeFundingMode(selected) === "manual" ? selected.parentId : null;
    return { ...empty, from, to: pipeId };
  });
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const allocate = useMutation(api.pipes.allocateFunding);
  const { invalidateHistory } = useEventHistoryCache();
  const { onDismissStateChange, requestClose } = useFormDismissal(onClose);
  const dirty = draft.from !== initial.from || draft.to !== initial.to || !!draft.amount || !!draft.description;
  useLayoutEffect(() => onDismissStateChange(dirty, busy), [dirty, busy, onDismissStateChange]);

  const preview = previewAllocation(tree, draft.from, draft.to, draft.amount);
  const { confirmationKey } = preview;
  const [accepted, setAccepted] = useState<string>();
  if (accepted && accepted !== confirmationKey) setAccepted(undefined);
  const acknowledged = confirmationKey !== undefined && accepted === confirmationKey;

  function change({ acknowledged: checked, ...next }: Fields) {
    if (busy) return;
    setSubmitError(undefined);
    setDraft(next);
    setAccepted(checked ? confirmationKey : undefined);
  }

  async function submit() {
    if (busy || !acknowledged || !preview.command) return;
    setBusy(true);
    setSubmitError(undefined);
    const description = draft.description.trim();
    try {
      await allocate({ ...preview.command, ...(description ? { description } : {}) });
      void invalidateHistory().catch(() => undefined);
      onClose();
      onAllocated?.(pipeId);
    } catch {
      setSubmitError("Couldn’t allocate funding. Check the current balances and try again.");
      setBusy(false);
    }
  }

  const { form, page, row, input } = formBuilder<Fields>({ defaults: { disabled: busy } });
  function picker(exclude: string | null) {
    return buildPipeTree(pipes, pipes.filter(pipe => pipe.id !== exclude).map(pipe => pipe.id));
  }
  const pages = form(page(
    row(input("from", {
      type: "select",
      label: "From",
      placeholder: "Choose a source",
      ...picker(draft.to),
      renderItem: pipeOption,
      suffix: {
        accessibilityLabel: "Swap pipes",
        content: <Icon name="swap-horizontal-outline" size={18} color={colors.secondary} />,
        disabled: busy || (!draft.from && !draft.to),
        onPress: () => change({ ...draft, from: draft.to, to: draft.from, acknowledged: false }),
      },
    }, { description: preview.from })),
    row(input("to", {
      type: "select",
      label: "To",
      placeholder: "Choose a destination",
      ...picker(draft.from),
      renderItem: pipeOption,
    }, { description: preview.to })),
    row(input("amount", {
      type: "decimal",
      label: "Amount",
      placeholder: "0.00",
      allowNegative: false,
      supportingText: preview.error
        ? <Text accessibilityRole="alert" className="text-sm text-error">{preview.error}</Text>
        : preview.warnings.length > 0 && <View className="gap-1">
          {preview.warnings.map(message => <Text key={message} accessibilityRole="alert" className="text-sm text-warning">{message}</Text>)}
        </View>,
    })),
    !!confirmationKey && row(input("acknowledged", { type: "checkbox", checkboxLabel: "I understand" })),
    row(input("description", { label: "Description", placeholder: "Optional" })),
  ));

  return <ModalShell visible onClose={() => void requestClose()}>
    <Form
      header={{ title: "Allocate funding", icon: "swap-horizontal-outline" }}
      pages={pages}
      value={{ ...draft, acknowledged }}
      onChange={change}
      actions={<View className="gap-1">
        {submitError ? <Text accessibilityRole="alert" className="text-sm text-error">{submitError}</Text> : null}
        <FormActionRow clearDisabled={busy} onClear={() => change({ ...initial, acknowledged: false })}>
          <Button title="Allocate" variant="outline" loading={busy} disabled={!acknowledged}
            onPress={() => void submit()} />
        </FormActionRow>
      </View>}
    />
  </ModalShell>;
}
