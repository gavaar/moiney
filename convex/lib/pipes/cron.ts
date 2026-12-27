import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import {
  allocateContingencyCoverage,
  recalculatePipes,
} from "../../../domain/pipes";
import { dueCronOccurrences, scheduledRules } from "../../../domain/pipes/scheduledRules";
import { deferForMonthlyCapture } from "../monthlyCapture";
import { MAX_PIPES_PER_USER } from "../constants";
import { recordSettlementHistory } from "../events/settlement";
import { loadAccountPipes } from "./snapshot";
import { planSettlement, type SettlementOutcome } from "./settlementPlan";
import {
  planContingencyCoverage,
  type ContingencyPlan,
} from "./contingency";

const CRON_CANDIDATE_PAGE_SIZE = 500;
// Four maximum-size user snapshots keep the aggregate read/write set bounded.
const MAX_CRON_SNAPSHOT_PIPE_COUNT = MAX_PIPES_PER_USER * 4;

export type RunDueCronRulesArgs = {
  now?: number;
  cursor?: string;
  pendingPipeIds?: Id<"pipes">[];
};

export type CronContinuation = {
  now: number;
  cursor?: string;
  pendingPipeIds?: Id<"pipes">[];
};

type ScheduleCronContinuation = (
  ctx: MutationCtx,
  args: CronContinuation,
) => Promise<unknown>;

type CronAccountingPatch = Partial<
  Pick<
    Doc<"pipes">,
    | "fed"
    | "spent"
    | "pendingFedAdjustment"
    | "capacity"
    | "cronNextDate"
  >
>;

function groupCandidatesByUser(
  candidates: Doc<"pipes">[],
): Map<Id<"users">, Doc<"pipes">[]> {
  const grouped = new Map<Id<"users">, Doc<"pipes">[]>();
  for (const candidate of candidates) {
    const userCandidates = grouped.get(candidate.userId) ?? [];
    userCandidates.push(candidate);
    grouped.set(candidate.userId, userCandidates);
  }
  return grouped;
}

function buildAccountingPatch(
  before: Doc<"pipes">,
  after: Doc<"pipes">,
): CronAccountingPatch {
  const patch: CronAccountingPatch = {};
  for (const field of [
    "fed",
    "spent",
    "pendingFedAdjustment",
    "capacity",
    "cronNextDate",
  ] as const) {
    if (before[field] !== after[field]) patch[field] = after[field];
  }
  return patch;
}

type RuleSchedule = ReturnType<typeof scheduledRules<Doc<"pipes">>>;

function calculateUserCronPlan(
  pipes: Doc<"pipes">[],
  now: number,
  { groups, affectedTrees }: RuleSchedule,
): { patches: Map<Id<"pipes">, CronAccountingPatch>; settlements: SettlementOutcome[] } {
  const workingById = new Map(pipes.map(pipe => [pipe._id, pipe]));
  const settlements: SettlementOutcome[] = [];
  const coveragePlans = new Map<Id<"pipes">, ContingencyPlan>();
  for (const { entries, claimsByDonor } of groups) {
    for (const [donorId, claims] of claimsByDonor) {
      const allocated = allocateContingencyCoverage(
        claims.map(({ _id: sourceId }) => {
          const { fed, spent, pendingFedAdjustment, rule } = workingById.get(sourceId)!;
          return { sourceId, fed, spent, pendingFedAdjustment, rule };
        }),
        workingById.get(donorId)!,
      );
      for (const { sourceId, coverageCents } of allocated) {
        const plan = planContingencyCoverage(
          workingById.get(sourceId)!,
          workingById.get(donorId)!,
          coverageCents,
        );
        workingById.set(donorId, plan.coverage.after);
        coveragePlans.set(sourceId, plan);
      }
    }
    // All coverage in this group precedes rule execution, including a due donor's.
    for (const { pipe, occurrences } of entries) {
      const current = workingById.get(pipe._id)!;
      const plan = planSettlement(current, coveragePlans.get(pipe._id), { now, occurrences });
      const parent = plan.parentId ? workingById.get(plan.parentId) : undefined;
      const { updatedParent, outcome } = plan.resolve(parent);
      if (updatedParent) workingById.set(updatedParent._id, updatedParent);
      workingById.set(current._id, outcome.after);
      settlements.push(outcome);
    }
  }

  const patches = new Map<Id<"pipes">, CronAccountingPatch>();
  for (const tree of affectedTrees) {
    const recalculated = recalculatePipes(
      tree.map((pipe) => workingById.get(pipe._id)!),
    );
    for (const update of recalculated) {
      const current = workingById.get(update._id);
      if (current) workingById.set(update._id, { ...current, fed: update.fed });
    }
    for (const before of tree) {
      const patch = buildAccountingPatch(before, workingById.get(before._id)!);
      if (Object.keys(patch).length > 0) patches.set(before._id, patch);
    }
  }
  return { patches, settlements };
}

export async function settleDueRecurringRules(
  ctx: MutationCtx,
  pipes: Doc<"pipes">[],
  now: number,
  schedule = scheduledRules(pipes, now),
) {
  if (!schedule.groups.length) return;
  const { patches, settlements } = calculateUserCronPlan(pipes, now, schedule);
  for (const settlement of settlements) {
    await recordSettlementHistory(ctx, settlement, "cron", now);
  }
  await Promise.all([...patches].map(([pipeId, patch]) => ctx.db.patch("pipes", pipeId, patch)));
}

async function loadCronCandidates(
  ctx: MutationCtx,
  args: RunDueCronRulesArgs,
  now: number,
): Promise<{ candidates: Doc<"pipes">[]; cursor?: string }> {
  if (args.pendingPipeIds !== undefined) {
    const candidates = await Promise.all(
      [...new Set(args.pendingPipeIds)].map((pipeId) =>
        ctx.db.get("pipes", pipeId),
      ),
    );
    return {
      candidates: candidates.filter(
        (pipe): pipe is Doc<"pipes"> => pipe !== null,
      ),
      cursor: args.cursor,
    };
  }

  const today = new Date(now);
  const startOfToday = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000;
  const page = await ctx.db
    .query("pipes")
    .withIndex("by_rule_cronNextDate", (q) =>
      q.eq("rule", "cron").lt("cronNextDate", endOfToday),
    )
    .paginate({
      numItems: CRON_CANDIDATE_PAGE_SIZE,
      cursor: args.cursor ?? null,
    });

  return {
    candidates: page.page,
    cursor: page.isDone ? undefined : page.continueCursor,
  };
}

export async function runDueCronRulesOperation(
  ctx: MutationCtx,
  args: RunDueCronRulesArgs,
  scheduleContinuation: ScheduleCronContinuation,
  onComplete?: (ctx: MutationCtx, now: number) => Promise<unknown>,
): Promise<null> {
  const now = args.now ?? Date.now();
  const { candidates, cursor } = await loadCronCandidates(ctx, args, now);
  const grouped = groupCandidatesByUser(
    candidates.filter((candidate) => dueCronOccurrences(candidate, now) > 0),
  );
  const deferredPipeIds: Id<"pipes">[] = [];
  let snapshotPipeCount = 0;

  for (const [userId, userCandidates] of grouped) {
    if (
      snapshotPipeCount > 0 &&
      snapshotPipeCount + MAX_PIPES_PER_USER >
        MAX_CRON_SNAPSHOT_PIPE_COUNT
    ) {
      deferredPipeIds.push(...userCandidates.map((pipe) => pipe._id));
      continue;
    }

    if (await deferForMonthlyCapture(ctx, userId, now)) continue;
    const userPipes = await loadAccountPipes(ctx, userId);
    snapshotPipeCount += userPipes.length;

    await settleDueRecurringRules(ctx, userPipes, now);
  }

  if (deferredPipeIds.length > 0 || cursor !== undefined) {
    await scheduleContinuation(ctx, {
      now,
      ...(cursor !== undefined ? { cursor } : {}),
      ...(deferredPipeIds.length > 0 ? { pendingPipeIds: deferredPipeIds } : {}),
    });
  } else {
    await onComplete?.(ctx, now);
  }

  return null;
}
