import { countDueCronOccurrences, type CronUnit } from "../scheduling";
import { preparePipeContingencyEligibility } from "./contingencyEligibility";
import { buildChildrenMap } from "./pipes";
import type { PipeRule } from "./rules";

type ScheduledPipe = {
  _id: string;
  parentId?: string;
  priority: number;
  rule?: PipeRule;
  cronNextDate?: number;
  cronInterval?: { interval: number; unit: CronUnit };
  deletionJobId?: string;
  contingencyPipeId?: string;
};

export function dueCronOccurrences(pipe: ScheduledPipe, now: number): number {
  const { cronNextDate, cronInterval } = pipe;
  if (pipe.rule !== "cron" || cronNextDate === undefined || !Number.isFinite(cronNextDate) ||
      !cronInterval || !Number.isSafeInteger(cronInterval.interval) || cronInterval.interval <= 0) return 0;
  return countDueCronOccurrences(cronNextDate, cronInterval.interval, cronInterval.unit, now);
}

type DueRule<Pipe> = { pipe: Pipe; date: number; depth: number };

function compareDue(a: DueRule<ScheduledPipe>, b: DueRule<ScheduledPipe>) {
  return a.date - b.date || b.depth - a.depth || a.pipe.priority - b.pipe.priority ||
    (a.pipe._id < b.pipe._id ? -1 : a.pipe._id > b.pipe._id ? 1 : 0);
}

/**
 * Use complete accounting trees. Reserve each donor's entire occurrence/priority
 * pool before settling the first matching depth, using the donor's balance then.
 */
export function scheduledRules<Pipe extends ScheduledPipe>(pipes: readonly Pipe[], now: number) {
  const children = buildChildrenMap(pipes);
  const affectedTrees: Pipe[][] = [];
  const due: (DueRule<Pipe> & { occurrences: number })[] = [];
  let nextSelfDestruct: DueRule<Pipe> | undefined;
  for (const root of pipes) {
    if (root.parentId) continue;
    const tree = [{ pipe: root, depth: 0 }];
    for (const { pipe, depth } of tree) {
      for (const child of children.get(pipe._id) ?? []) tree.push({ pipe: child, depth: depth + 1 });
    }
    if (tree.some(({ pipe }) => pipe.deletionJobId)) continue;

    // A deletion changes the surviving balances. Rebuild this tree after the last deletion.
    let waitingForDeletion = false;
    for (const { pipe, depth } of tree) {
      if (pipe.rule !== "self_destruct" || !pipe.parentId || children.has(pipe._id) ||
          pipe.cronNextDate === undefined || !Number.isFinite(pipe.cronNextDate) || pipe.cronNextDate > now) continue;
      const candidate = { pipe, depth, date: pipe.cronNextDate };
      if (!nextSelfDestruct || compareDue(candidate, nextSelfDestruct) < 0) nextSelfDestruct = candidate;
      waitingForDeletion = true;
    }
    if (waitingForDeletion) continue;

    const start = due.length;
    for (const { pipe, depth } of tree) {
      const occurrences = dueCronOccurrences(pipe, now);
      if (occurrences > 0) due.push({ pipe, depth, occurrences, date: pipe.cronNextDate! });
    }
    if (due.length > start) affectedTrees.push(tree.map(({ pipe }) => pipe));
  }

  type Group = { entries: typeof due; claimsByDonor: Map<Pipe["_id"], Pipe[]> };
  type Pool = { donorId: Pipe["_id"]; claims: Pipe[]; firstGroup: Group };
  const groups = new Map<string, Group>();
  const eligible = preparePipeContingencyEligibility(pipes);
  const pools = new Map<string, Pool>();
  for (const entry of due.sort(compareDue)) {
    const { pipe, date, depth } = entry;
    const key = `${date}:${depth}:${pipe.priority}`;
    const group: Group = groups.get(key) ?? { entries: [], claimsByDonor: new Map() };
    group.entries.push(entry);
    groups.set(key, group);

    const donorId = pipe.contingencyPipeId;
    if (!donorId || !eligible(pipe._id).includes(donorId)) continue;
    const poolKey = `${date}:${pipe.priority}:${donorId}`;
    const pool: Pool = pools.get(poolKey) ?? { donorId, claims: [], firstGroup: group };
    pool.claims.push(pipe);
    pools.set(poolKey, pool);
  }
  for (const { donorId, claims, firstGroup } of pools.values()) {
    firstGroup.claimsByDonor.set(donorId, claims);
  }
  return { groups: [...groups.values()], affectedTrees, nextSelfDestruct: nextSelfDestruct?.pipe };
}
