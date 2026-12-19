import type { PipeRule } from "./rules";

const PREVIEW_CHILD_ID = "new-child";

export type ContingencyTopologyNode<PipeId extends string> = {
  id: PipeId; parentId?: PipeId; rule?: PipeRule; contingencyPipeId?: PipeId; blocked?: boolean;
};

/**
 * Use the complete topology before insertion. Only the first child replaces
 * the owner's rule and coverage. Even on later additions, clear any stale
 * references to the owner as a donor before validating the child's choice.
 */
export function childAdditionImpact<
  PipeId extends string,
  Pipe extends { parentId?: PipeId; contingencyPipeId?: PipeId },
>(pipes: readonly Pipe[], owner: { id: PipeId; contingencyPipeId?: PipeId }) {
  const firstChild = !pipes.some(pipe => pipe.parentId === owner.id);
  return {
    firstChild,
    lostDonorId: firstChild ? owner.contingencyPipeId : undefined,
    releasedSources: pipes.filter(pipe => pipe.contingencyPipeId === owner.id),
  };
}

/** Preview eligibility after creating a child, including the owner's topology resets. */
export function previewChildContingencyOptions<PipeId extends string>(
  pipes: readonly ContingencyTopologyNode<PipeId>[], parentId: PipeId, rule?: PipeRule,
): PipeId[] {
  const owner = pipes.find(pipe => pipe.id === parentId);
  if (!owner) return [];
  const { lostDonorId, releasedSources } = childAdditionImpact(pipes, owner);
  const cleared = new Set(releasedSources);
  if (lostDonorId !== undefined) cleared.add(owner);
  const topology: ContingencyTopologyNode<string>[] = pipes.map(pipe =>
    cleared.has(pipe) ? { ...pipe, contingencyPipeId: undefined } : pipe,
  );
  topology.push({ id: PREVIEW_CHILD_ID, parentId, rule });
  const eligible = new Set(prepareContingencyEligibility(topology)(PREVIEW_CHILD_ID));
  return pipes.filter(pipe => eligible.has(pipe.id)).map(pipe => pipe.id).sort();
}

export function prepareContingencyEligibility<PipeId extends string>(
  pipes: readonly ContingencyTopologyNode<PipeId>[],
): (sourceId: PipeId) => PipeId[] {
  const byId = new Map(pipes.map(pipe => [pipe.id, pipe]));
  const parents = new Set(pipes.flatMap(pipe => pipe.parentId === undefined ? [] : [pipe.parentId]));
  const donors = new Set(pipes.flatMap(pipe => pipe.contingencyPipeId === undefined ? [] : [pipe.contingencyPipeId]));
  const leaves = pipes.filter(pipe => !pipe.blocked && !parents.has(pipe.id) && pipe.contingencyPipeId === undefined)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  return sourceId => {
    let current = byId.get(sourceId);
    if (!current || current.blocked || parents.has(sourceId) || donors.has(sourceId) ||
      current.rule === "instant_settlement") return [];
    const ancestorIds = new Set<PipeId>();
    const visited = new Set([sourceId]);
    while (current.parentId !== undefined) {
      const parent = byId.get(current.parentId);
      if (!parent || parent.blocked || visited.has(parent.id)) return [];
      visited.add(parent.id);
      ancestorIds.add(parent.id);
      current = parent;
    }
    return leaves.filter(pipe => pipe.id !== sourceId && pipe.parentId !== undefined && ancestorIds.has(pipe.parentId))
      .map(pipe => pipe.id);
  };
}

export function preparePipeContingencyEligibility<Id extends string>(
  pipes: readonly { _id: Id; parentId?: Id; rule?: PipeRule; contingencyPipeId?: Id; deletionJobId?: string }[],
) {
  return prepareContingencyEligibility(pipes.map(pipe => ({
    id: pipe._id,
    parentId: pipe.parentId,
    rule: pipe.rule,
    contingencyPipeId: pipe.contingencyPipeId,
    blocked: pipe.deletionJobId !== undefined,
  })));
}
