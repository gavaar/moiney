import { parseMoney } from "@domain/money";
import { formBuilder, type FormPage } from "@ui/Form";
import type { PipeModel } from "@features/pipes/data/pipes";
import { buildPipeTree, PipeTreeItem } from "@features/pipes/PipeTree";
import type { TreeItemState } from "@ui/TreeList";
import { buildRuleRows } from "@features/pipes/rules/rule-form";
import { pipeRuleDraft, type PipeDraft } from "./pipe-draft";
import { isFeedKind, PIPE_KINDS } from "@features/pipes/rules/config";
import { validateOpeningMoney, validatePipeCapacity, validatePipeName, type PipeFormPolicy } from "./pipe-form-policy";

export type PipeFormValues = Omit<PipeDraft, "kind"> & { kind: string | null; warningsAcknowledged: boolean };

function pipeOption(item: { name: string; icon: string }, state?: TreeItemState) {
  return <PipeTreeItem pipe={item} state={state} />;
}

function fundingDescription(automatic: boolean, loan: boolean) {
  if (loan) {
    return automatic
      ? "Automatic funding draws credit up to the limit and can borrow again after a repayment."
      : "Setting the limit leaves funding unchanged. Allocate funding from this pipe to borrow.";
  }
  return automatic
    ? "Take available funds from the owner up to capacity and return any excess."
    : "This pipe won’t automatically take funds from its owner or return excess funds.";
}

export function buildPipeForm({ pipes, catalog, disabled, loading, draft, now, policy, typePickerInitiallyExpanded }: {
  pipes: readonly PipeModel[]; catalog: readonly PipeModel[]; disabled: boolean; loading: boolean; draft: PipeDraft; now: number;
  policy: PipeFormPolicy;
  typePickerInitiallyExpanded: boolean;
}): readonly FormPage<PipeFormValues>[] {
  const { form, page, row, input } = formBuilder<PipeFormValues>({ defaults: { disabled } });
  const { editing, root, contingencyOptions, invalidContingency, nameMinimum } = policy;

  const choice = draft.kind && PIPE_KINDS[draft.kind];
  const allChoices = Object.values(PIPE_KINDS);
  const choices = allChoices.filter(item => !editing || !isFeedKind(item.id));
  const owner = pipes.find(pipe => pipe.id === draft.ownerId);
  const contingency = buildPipeTree(catalog, contingencyOptions.map(pipe => pipe.id));

  const capacity = draft.capacity && !validatePipeCapacity(draft.capacity) ? parseMoney(draft.capacity) : 0;
  const ruleRows = buildRuleRows(pipeRuleDraft(draft), { capacity, disabled, now });
  const { kind, icon, name, description, priority, automaticFunding, contributed, amount, ownerId, pipeCapacity, contingencyPipeId } = {
    kind: input("kind",
      {
        type: "collapsible-select",
        label: "Pipe type",
        initiallyExpanded: typePickerInitiallyExpanded && draft.kind === null,
        validator: value => allChoices.some(item => item.id === value) ? undefined : "Pipe type required",
        items: choices.map(item => ({
          ...item,
          iconColor: item.color,
        })),
        isItemDisabled: item => isFeedKind(item.id) ? !policy.allowRootCreation : !policy.hasFeed || loading,
        groups: [
          ...(!editing ? [
            {
              id: "feeds",
              title: "Feeds",
              itemIds: allChoices.filter(item => item.group === "feeds").map(item => item.id),
              info: "Where money enters your pipe network. Choose a basic feed or a boiler that also tracks contributions." +
                (!policy.allowRootCreation ? " To create a feed, choose Add new pipe from the feed list." : ""),
            },
          ] : []),
          {
            id: "inner",
            title: "Inner pipes",
            itemIds: allChoices.filter(item => item.group === "inner").map(item => item.id),
            info: "Pipes inside a feed's network. Each has an owner pipe, which may itself be an inner pipe. Create a feed before adding inner pipes." +
              "\n\nAt settlement, a pipe keeps the balance between zero and its updated capacity. The rest increases or decreases the owner’s funding.",
          },
        ],
      },
      { description: choice?.shortDescription },
    ),
    icon: input("icon", { type: "icon", label: "Icon" }),
    name: input("name", { label: "Name", placeholder: root ? "Feed name" : "Pipe name", validator: value => validatePipeName(value, nameMinimum) }, { grow: 4 }),
    description: input("description", { label: "Description", placeholder: "Optional description", multiline: true, numberOfLines: 3 }),
    priority: input("priority",
      { type: "number", label: "Priority", min: 0, step: 1 },
      { description: draft.automaticFunding ? "Lower numbers receive funds first." : "Sets list and settlement order." },
    ),
    automaticFunding: input("automaticFunding",
      {
        type: "toggle",
        options: [
          { label: "Manual funding", icon: "gesture-tap-hold" },
          { label: "Automatic funding", icon: "flash-outline" },
        ],
      },
      { description: fundingDescription(draft.automaticFunding, policy.accountingEditable && capacity < 0) },
    ),
    contributed: input("contributed",
      { type: "decimal", label: "Contributed amount", placeholder: "0.00", validator: validateOpeningMoney },
      {
        description: `Funds contributed, excluding gains or losses.
Independe of current funds. Leave blank to set to zero.`,
      },
    ),
    amount: input("amount",
      { type: "decimal", label: "Initial amount", placeholder: "0.00", validator: validateOpeningMoney },
      { description: "Available funds at creation time. Leave blank to set to zero." },
    ),
    ownerId: input("ownerId",
      {
        type: "select",
        label: "Owner pipe",
        ...buildPipeTree(catalog, pipes.map(pipe => pipe.id)),
        loading,
        disabled: disabled || editing,
        validator: value => pipes.some(pipe => pipe.id === value) ? undefined : "Select an owner pipe",
        renderItem: pipeOption,
      },
      { description: editing && `Owner: ${owner?.name ?? "Unavailable"}. Ownership cannot be changed.` },
    ),
    pipeCapacity: input("capacity", {
        type: "decimal",
        label: editing ? "Capacity" : "Starting capacity?",
        placeholder: "0.00",
        allowNegative: true,
        validator: value => validatePipeCapacity(value, editing),
      },
      {
        grow: 2,
        description: "Use a positive amount for a budget or a negative amount for a loan.",
      },
    ),
    contingencyPipeId: input("contingencyPipeId", {
        type: "select",
        label: "Contingency",
        items: [
          { id: "none", name: "No contingency", icon: "shield" },
          ...contingency.items,
        ],
        tree: [{ id: "none", label: "No contingency", selectable: true }, ...contingency.tree],
        renderItem: pipeOption,
      },
      {
        description: invalidContingency ? 'Selected contingency is no longer eligible. Choose another or clear it.'
          : "Choose a pipe to cover funding shortfalls, including existing debt, up to its available funds.",
      },
    ),
  };

  switch(policy.mode) {
    case 'edit-details':
      return form(
        page(
          row(icon, name),
          policy.fundingEditable && row(priority),
          policy.fundingEditable && row(automaticFunding),
          row(description),
        ),
      );
    case 'create-root':
      return form(
        page(
          row(kind),
          row(icon, name),
          draft.kind === 'boiler' && row(contributed),
          row(amount),
          row(description),
        ),
      );
    case 'unselected':
      return form(
        page(
          row(kind),
          row(icon, name),
        ),
      );
    default:
      return form(
        page(
          row(kind),
          draft.kind && row(ownerId),
          draft.kind && row(icon, name),
          draft.kind && row(priority, pipeCapacity),
          row(automaticFunding),
        ),
        page(
          ...ruleRows,
          row(contingencyPipeId),
          row(description),
        ),
      );
  }
}
