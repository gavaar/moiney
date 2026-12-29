import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { assertAmountLimit } from "../../../domain/money";
import {
  pipeFundingMode, planFundingAllocation, planFundingDistribution,
  type FundingAllocation, type FundingMode, type FundingMovement,
} from "../../../domain/pipes";
import { childAdditionImpact } from "../../../domain/pipes/contingencyEligibility";
import { monthlyParentRule, type RuleConfiguration } from "../../../domain/pipes/rules";
import { rulePatch } from "./ruleConfig";
import { MAX_PIPES_PER_USER } from "../constants";
import { ensureLivePipeCreationHistory } from "../pipeHistory";
import { assertPipeNotDeleting } from "./delete";
import { executePipeRule, reconcileAffectedPipeRoots } from "./pipes";
import { assertContingencyTarget } from "./contingency";
import { recordAllocationHistory, recordReconciliation } from "../events/allocation";
import { loadAccountPipes } from "./snapshot";

async function checkPipeLimit(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<Doc<"pipes">[]> {
  const pipes = await ctx.db
    .query("pipes")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .take(MAX_PIPES_PER_USER);
  if (pipes.length >= MAX_PIPES_PER_USER) {
    throw new ConvexError({ code: "PIPE_LIMIT_REACHED" });
  }
  return pipes;
}

async function applyFundingPlan(
  ctx: MutationCtx,
  pipes: Doc<"pipes">[],
  plan: { movements: FundingMovement<Id<"pipes">>[]; changes: { _id: Id<"pipes">; fed: number }[] },
  now: number,
): Promise<null> {
  await recordReconciliation(ctx, pipes, plan.movements, now);
  await Promise.all(plan.changes.map(({ _id, fed }) => ctx.db.patch("pipes", _id, { fed })));
  return null;
}

export async function distributeFundingOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  { pipeId, movements }: { pipeId: Id<"pipes">; movements: FundingMovement<Id<"pipes">>[] },
  now: number,
) {
  const pipes = await loadAccountPipes(ctx, userId);
  const plan = planFundingDistribution(pipes, pipeId);
  if ("error" in plan) throw new ConvexError({ code: plan.error });

  // Compare the entire preview, including intermediate hops, before committing the server's plan.
  if (movements.length !== plan.movements.length || plan.movements.some((move, index) => {
    const expected = movements[index];
    return move.from !== expected.from || move.to !== expected.to || move.amountCents !== expected.amountCents;
  })) throw new ConvexError({ code: "DISTRIBUTION_CHANGED" });
  return applyFundingPlan(ctx, pipes, plan, now);
}

export async function allocateFundingOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  command: FundingAllocation<Id<"pipes">> & { description?: string },
  now: number,
): Promise<null> {
  const pipes = await loadAccountPipes(ctx, userId);
  const plan = planFundingAllocation(pipes, command);
  if ("error" in plan) throw new ConvexError({ code: plan.error });
  const source = pipes.find(pipe => pipe._id === command.from)!;
  const destination = pipes.find(pipe => pipe._id === command.to)!;
  await recordAllocationHistory(ctx, source, destination, command.amountCents, now, command.description);
  return applyFundingPlan(ctx, pipes, plan, now);
}

export type AddFeedCommand = {
  name: string;
  icon: string;
  description?: string;
  sourceType?: "feed" | "boiler";
  initialFed?: number;
  contributedFed?: number;
};

export async function addFeedOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  command: AddFeedCommand,
): Promise<Id<"pipes">> {
  const initialFed = assertAmountLimit(command.initialFed ?? 0);
  const contributedFed =
    command.sourceType === "boiler"
      ? assertAmountLimit(command.contributedFed ?? 0)
      : undefined;
  if (initialFed < 0 || (contributedFed ?? 0) < 0) {
    throw new ConvexError({ code: "INVALID_INITIAL_PIPE_VALUE" });
  }
  await checkPipeLimit(ctx, userId);
  const pipeId = await ctx.db.insert("pipes", {
    userId,
    parentId: undefined,
    name: command.name,
    icon: command.icon,
    description: command.description,
    priority: 0,
    capacity: 0,
    fed: initialFed,
    spent: 0,
    pendingFedAdjustment: 0,
    sourceType: command.sourceType ?? "feed",
    contributedFed,
    rule: "instant_settlement",
  });
  await ensureLivePipeCreationHistory(ctx, (await ctx.db.get("pipes", pipeId))!);
  return pipeId;
}

export type AddPipeCommand = {
  name: string;
  icon: string;
  description?: string;
  priority: number;
  fundingMode?: FundingMode;
  capacity: number;
  parentId: Id<"pipes">;
  ruleConfig?: RuleConfiguration;
  contingencyPipeId?: Id<"pipes">;
};

export async function addPipeOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  command: AddPipeCommand,
  now: number = Date.now(),
): Promise<Id<"pipes">> {
  const parent = await ctx.db.get("pipes", command.parentId);
  if (!parent || parent.userId !== userId) {
    throw new ConvexError({ code: "PIPE_NOT_FOUND" });
  }
  assertPipeNotDeleting(parent);

  const allPipes = await checkPipeLimit(ctx, userId);
  const { firstChild, releasedSources } = childAdditionImpact(allPipes, {
    id: parent._id,
    contingencyPipeId: parent.contingencyPipeId,
  });

  const capacity = assertAmountLimit(command.capacity);
  const initialRule = rulePatch({ capacity }, command.ruleConfig ?? {}, now);
  const childId = await ctx.db.insert("pipes", {
    userId,
    parentId: command.parentId,
    name: command.name,
    icon: command.icon,
    description: command.description,
    priority: command.priority,
    fundingMode: command.fundingMode ?? "manual",
    balancePeriodStart: now,
    capacity,
    fed: 0,
    spent: 0,
    pendingFedAdjustment: 0,
    ...initialRule,
  });

  if (firstChild) {
    await ctx.db.patch("pipes", parent._id, {
      capacity: 0,
      ...monthlyParentRule(now),
      contingencyPipeId: undefined,
    });
  } else if (!parent.rule) {
    await ctx.db.patch("pipes", parent._id, monthlyParentRule(now));
  }
  for (const source of releasedSources) {
    await ctx.db.patch("pipes", source._id, { contingencyPipeId: undefined });
  }
  if (command.contingencyPipeId !== undefined) {
    await assertContingencyTarget(ctx, userId, childId, command.contingencyPipeId);
    await ctx.db.patch("pipes", childId, { contingencyPipeId: command.contingencyPipeId });
  }
  await reconcileAffectedPipeRoots(ctx, [command.parentId], { now });
  await ensureLivePipeCreationHistory(ctx, (await ctx.db.get("pipes", childId))!);
  return childId;
}

export type UpdatePipeRuleCommand = RuleConfiguration & {
  pipeId: Id<"pipes">;
};

async function assertEditTopology(
  ctx: MutationCtx,
  pipe: Doc<"pipes">,
  { capacity, ruleConfig }: Pick<UpdatePipeCommand, "capacity" | "ruleConfig">,
) {
  if (capacity === undefined && ruleConfig === undefined) return;
  const child = await ctx.db.query("pipes").withIndex("by_parentId", q => q.eq("parentId", pipe._id)).first();
  if (ruleConfig?.rule === "self_destruct" && (!pipe.parentId || child)) {
    throw new ConvexError({ code: "SELF_DESTRUCT_REQUIRES_CHILD_LEAF" });
  }
  if (child) throw new ConvexError({ code: ruleConfig ? "RULE_REQUIRES_LEAF" : "CAPACITY_REQUIRES_LEAF" });
  if (ruleConfig && !pipe.parentId && (ruleConfig.rule !== "instant_settlement" || ruleConfig.capUpdateValue !== undefined)) {
    throw new ConvexError({ code: "ROOT_REQUIRES_INSTANT_SETTLEMENT" });
  }
}

export async function updatePipeRuleOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  command: UpdatePipeRuleCommand,
  now: number,
): Promise<null> {
  const pipe = await ctx.db.get("pipes", command.pipeId);
  if (!pipe || pipe.userId !== userId) {
    throw new ConvexError({ code: "PIPE_NOT_FOUND" });
  }
  assertPipeNotDeleting(pipe);

  await assertEditTopology(ctx, pipe, { ruleConfig: command });
  const patch = rulePatch(pipe, command, now);
  if (!patch) return null;
  await ctx.db.patch("pipes", command.pipeId, {
    ...patch,
    ...(patch.rule === "instant_settlement" ? { contingencyPipeId: undefined } : {}),
  });
  await reconcileAffectedPipeRoots(ctx, [command.pipeId], { now });
  return null;
}

export type UpdatePipeCommand = {
  pipeId: Id<"pipes">;
  name?: string;
  icon?: string;
  description?: string | null;
  priority?: number;
  fundingMode?: FundingMode;
  capacity?: number;
  contingencyPipeId?: Id<"pipes"> | null;
  ruleConfig?: RuleConfiguration;
};

export async function updatePipeOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  command: UpdatePipeCommand,
  now: number = Date.now(),
): Promise<null> {
  const pipe = await ctx.db.get("pipes", command.pipeId);
  if (!pipe || pipe.userId !== userId) {
    throw new ConvexError({ code: "PIPE_NOT_FOUND" });
  }
  assertPipeNotDeleting(pipe);

  const patch: Partial<Doc<"pipes">> = {};
  if (command.name !== undefined) patch.name = command.name;
  if (command.icon !== undefined) patch.icon = command.icon;
  if (command.description !== undefined) {
    patch.description = command.description ?? undefined;
  }
  if (command.priority !== undefined) patch.priority = command.priority;
  if (command.fundingMode !== undefined) {
    if (!pipe.parentId) throw new ConvexError({ code: "FUNDING_MODE_REQUIRES_PARENT" });
    if (command.fundingMode !== pipeFundingMode(pipe)) patch.fundingMode = command.fundingMode;
  }
  if (command.capacity !== undefined) {
    patch.capacity = assertAmountLimit(command.capacity);
  }
  await assertEditTopology(ctx, pipe, command);
  if (command.ruleConfig !== undefined) {
    Object.assign(patch, rulePatch({ ...pipe, ...patch }, command.ruleConfig, now));
  }
  if (patch.rule === "instant_settlement") {
    patch.contingencyPipeId = undefined;
  }
  if (command.contingencyPipeId !== undefined) {
    patch.contingencyPipeId = command.contingencyPipeId ?? undefined;
  }
  if (Object.keys(patch).length === 0) return null;
  await ctx.db.patch("pipes", pipe._id, patch);
  // Validate against the final rule, not the rule before this atomic edit.
  if (command.contingencyPipeId != null) {
    await assertContingencyTarget(ctx, userId, pipe._id, command.contingencyPipeId);
  }
  if (
    patch.fundingMode === "automatic" ||
    command.priority !== undefined ||
    command.capacity !== undefined ||
    command.ruleConfig !== undefined
  ) {
    await reconcileAffectedPipeRoots(ctx, [command.pipeId], { now });
  }
  return null;
}

export async function executePipeRuleNowOperation(
  ctx: MutationCtx,
  userId: Id<"users">,
  pipeId: Id<"pipes">,
  now: number,
): Promise<null> {
  const pipe = await ctx.db.get("pipes", pipeId);
  if (!pipe || pipe.userId !== userId) {
    throw new ConvexError({ code: "PIPE_NOT_FOUND" });
  }
  assertPipeNotDeleting(pipe);

  if (pipe.rule === "self_destruct") throw new ConvexError({ code: "SELF_DESTRUCT_CANNOT_RUN_MANUALLY" });
  const child = await ctx.db.query("pipes").withIndex("by_parentId", q => q.eq("parentId", pipe._id)).first();
  if (child) throw new ConvexError({ code: "RULE_REQUIRES_LEAF" });
  await executePipeRule(ctx, pipeId, { pipe, now, cause: "manual" });
  await reconcileAffectedPipeRoots(ctx, [pipeId], { now });
  return null;
}
