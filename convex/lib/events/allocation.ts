import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { FundingMovement } from "../../../domain/pipes";
import { insertHistoryOperation } from "./persistence";

type AllocationDetails =
  | { type: "allocation"; capacityMovedCents?: number; description?: string }
  | { type: "automatic_allocation"; sequence: number; reconciliationId?: Id<"events"> };

/** Either entry may appear alone on a page, including after an endpoint is deleted. */
async function recordMovement(
  ctx: MutationCtx,
  source: Doc<"pipes">,
  destination: Doc<"pipes">,
  amountCents: number,
  occurredAt: number,
  details: AllocationDetails,
) {
  function perspective(pipe: Doc<"pipes">, target: Doc<"pipes">, amount: number) {
    return {
      ...details,
      userId: pipe.userId,
      pipeId: pipe._id,
      name: pipe.name,
      icon: pipe.icon,
      targetPipeId: target._id,
      targetName: target.name,
      targetIcon: target.icon,
      amountCents: amount,
      occurredAt,
    };
  }
  const operation = await insertHistoryOperation(ctx, {
    canonicalEvent: perspective(source, destination, -amountCents),
    counterpart: perspective(destination, source, amountCents),
  });
  return operation.canonicalEvent.id;
}

export async function recordAllocationHistory(
  ctx: MutationCtx,
  source: Doc<"pipes">,
  destination: Doc<"pipes">,
  amountCents: number,
  capacityMovedCents: number,
  occurredAt: number,
  description?: string,
) {
  const note = description?.trim();
  await recordMovement(ctx, source, destination, amountCents, occurredAt, {
    type: "allocation", capacityMovedCents, ...(note ? { description: note } : {}),
  });
}

/** One group per structural tree. Sequence survives paging, equal timestamps and partial deletion. */
export async function recordReconciliation(
  ctx: MutationCtx,
  pipes: readonly Doc<"pipes">[],
  movements: readonly FundingMovement<Id<"pipes">>[],
  occurredAt: number,
) {
  if (movements.length === 0) return;
  const byId = new Map(pipes.map(pipe => [pipe._id, pipe]));
  function write(sequence: number, reconciliationId?: Id<"events">) {
    const { from, to, amountCents } = movements[sequence];
    const source = byId.get(from);
    const destination = byId.get(to);
    if (!source || !destination || source.userId !== destination.userId) throw new Error("Invalid funding movement");
    return recordMovement(ctx, source, destination, amountCents, occurredAt, {
      type: "automatic_allocation", sequence, ...(reconciliationId ? { reconciliationId } : {}),
    });
  }
  const firstId = await write(0);
  await Promise.all(movements.slice(1).map((_, index) => write(index + 1, firstId)));
}
