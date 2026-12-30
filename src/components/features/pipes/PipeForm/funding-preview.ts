import { computePipeTree, outstandingDebt, pipeFundingMode, recalculatePipes, type FundingMode } from "@domain/pipes";
import { buildPipeRulePatch } from "@domain/pipes/rules";
import { ownBalances } from "@features/pipes/data/ownBalances";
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

export function automaticFundingWarning(command: PipeCommand, catalog: readonly PipeModel[], now: number) {
  if (command.type === "addFeed") return;
  let before = 0;
  let spent = 0;
  if (command.type === "update") {
    const { pipeId, fundingMode, capacity, priority, ruleConfig } = command.args;
    if (!fundingMode && capacity === undefined && priority === undefined && !ruleConfig) return;
    const saved = catalog.find(pipe => pipe.id === pipeId);
    if (!saved || (fundingMode ?? pipeFundingMode(saved)) !== "automatic") return;
    before = saved.fed;
    spent = saved.spent;
  } else if (command.args.fundingMode !== "automatic") return;

  const pipes: Map<string, FundingPipe> = ownBalances(catalog);
  let target: FundingPipe;
  if (command.type === "addPipe") {
    const { parentId, priority, capacity } = command.args;
    const owner = pipes.get(parentId);
    if (!owner) return;
    if (!catalog.some(pipe => pipe.parentId === parentId)) owner.capacity = 0;
    target = { _id: "new-child", parentId, priority, capacity, fed: 0, fundingMode: "automatic" };
    pipes.set(target._id, target);
  } else {
    const { pipeId, priority, capacity } = command.args;
    target = pipes.get(pipeId)!;
    target.fundingMode = "automatic";
    target.priority = priority ?? target.priority;
    target.capacity = capacity ?? target.capacity;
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
  const debt = outstandingDebt({ fed: after, spent });
  return debt > 0 && after < before
    ? `${movement} This leaves the pipe ${formatAmount(debt)} in debt.`
    : `${movement} Funding will change from ${formatAmount(before)} to ${formatAmount(after)}.`;
}
