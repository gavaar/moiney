import { computePipeTree, recalculatePipes, type FundingMode } from "@domain/pipes";
import { buildPipeRulePatch } from "@domain/pipes/rules";
import type { PipeModel } from "@features/pipes/data/pipes";
import { formatAmount } from "@/lib/format";
import type { PipeCommand } from "./pipe-form-policy";

type FundingPipe = {
  _id: string;
  parentId?: string;
  fundingMode?: FundingMode;
  priority: number;
  capacity: number;
  fed: number;
};

/** Reconciliation needs own balances. Each direct child's catalog totals already include its descendants. */
function ownBalances(catalog: readonly PipeModel[]) {
  const pipes = new Map<string, FundingPipe>();
  for (const { id, parentId, fundingMode, priority, capacity, fed } of catalog) {
    pipes.set(id, { _id: id, parentId, fundingMode, priority, capacity, fed });
  }
  for (const child of catalog) {
    const parent = child.parentId && pipes.get(child.parentId);
    if (!parent) continue;
    parent.capacity -= child.capacity;
    parent.fed -= child.fed;
  }
  return pipes;
}

export function automaticFundingWarning(command: PipeCommand, catalog: readonly PipeModel[], now: number) {
  if (command.type === "addFeed" || command.args.fundingMode !== "automatic") return;
  const pipes = ownBalances(catalog);
  let target: FundingPipe;
  let before = 0;
  if (command.type === "addPipe") {
    const { parentId, priority, capacity } = command.args;
    const owner = pipes.get(parentId);
    if (!owner) return;
    if (!catalog.some(pipe => pipe.parentId === parentId)) owner.capacity = 0;
    target = { _id: "new-child", parentId, priority, capacity, fed: 0, fundingMode: "automatic" };
    pipes.set(target._id, target);
  } else {
    const { pipeId, priority, capacity } = command.args;
    const current = pipes.get(pipeId);
    const saved = catalog.find(pipe => pipe.id === pipeId);
    if (!current || !saved) return;
    before = saved.fed;
    target = current;
    target.fundingMode = "automatic";
    target.priority = priority ?? current.priority;
    target.capacity = capacity ?? current.capacity;
  }

  const { ruleConfig } = command.args;
  if (ruleConfig?.rule === "cron") {
    try {
      target.capacity = buildPipeRulePatch(target, ruleConfig, now)?.capacity ?? target.capacity;
    } catch {
      // A backdated credit outside the supported range cannot be saved.
      return;
    }
  }
  const projected = recalculatePipes([...pipes.values()]).map(update => ({
    ...update, parentId: pipes.get(update._id)?.parentId,
  }));
  const after = computePipeTree(projected).get(target._id)!.fed;
  if (before === after) return;
  const direction = after > before ? "from" : "to";
  const movement = `Saving would move ${formatAmount(Math.abs(after - before))} ${direction} the owner.`;
  return after < 0 && after < before
    ? `${movement} This leaves the pipe ${formatAmount(-after)} in debt.`
    : `${movement} Funding will change from ${formatAmount(before)} to ${formatAmount(after)}.`;
}
