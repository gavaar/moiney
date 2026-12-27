import type { PipeModel } from "./pipes";

/** Each direct child's catalog totals already include all of its descendants. */
export function ownBalances(catalog: readonly PipeModel[]) {
  const pipes = new Map(catalog.map(pipe => [
    pipe.id,
    {
      _id: pipe.id,
      parentId: pipe.parentId,
      fundingMode: pipe.fundingMode,
      priority: pipe.priority,
      capacity: pipe.capacity,
      fed: pipe.fed,
      spent: pipe.spent,
      deletionJobId: pipe.deletionJobId,
      pipe,
    },
  ]));
  // Undo the additions in reverse order, keeping intermediate sums in range.
  for (let i = catalog.length - 1; i >= 0; i--) {
    const child = catalog[i];
    const parent = child.parentId && pipes.get(child.parentId);
    if (!parent) continue;
    parent.capacity -= child.capacity;
    parent.fed -= child.fed;
    parent.spent -= child.spent;
  }
  return pipes;
}
