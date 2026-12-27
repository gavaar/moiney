import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { insertHistoryOperation } from "./persistence";

/** Either entry may appear alone on a page, including after an endpoint is deleted. */
export async function recordAllocationHistory(
  ctx: MutationCtx,
  source: Doc<"pipes">,
  destination: Doc<"pipes">,
  amountCents: number,
  occurredAt: number,
  description?: string,
) {
  const note = description?.trim();
  function perspective(pipe: Doc<"pipes">, target: Doc<"pipes">, amount: number) {
    return {
      type: "allocation" as const,
      userId: pipe.userId,
      pipeId: pipe._id,
      name: pipe.name,
      icon: pipe.icon,
      targetPipeId: target._id,
      targetName: target.name,
      targetIcon: target.icon,
      amountCents: amount,
      occurredAt,
      ...(note ? { description: note } : {}),
    };
  }
  await insertHistoryOperation(ctx, {
    canonicalEvent: perspective(source, destination, -amountCents),
    counterpart: perspective(destination, source, amountCents),
  });
}
