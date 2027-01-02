import { isFinancialEvent } from "../domain/events";
import { ConvexError, v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { query } from "./_generated/server";
import { requireAuth } from "./lib/auth";
import { readHistoryOperation } from "./lib/events/persistence";
import { correctionHistoryItem, ownedCorrectionResult } from "./lib/events/corrections";

const MAX_CORRECTIONS_PER_PAGE = 100;

export const list = query({
  args: { operationId: v.id("events"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(correctionHistoryItem),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    const operation = await readHistoryOperation(ctx, userId, args.operationId);
    if (!operation || operation.canonicalEvent.id !== args.operationId || !isFinancialEvent(operation.canonicalEvent)) {
      throw new ConvexError({ code: "OPERATION_NOT_FOUND" });
    }
    const numItems = args.paginationOpts.numItems;
    if (!Number.isInteger(numItems) || numItems < 1 || numItems > MAX_CORRECTIONS_PER_PAGE) {
      throw new ConvexError({ code: "INVALID_CORRECTION_LIMIT" });
    }
    const page = await ctx.db.query("transactionCorrections")
      .withIndex("by_operationId", q => q.eq("operationId", args.operationId)).order("desc")
      .paginate({ ...args.paginationOpts, maximumRowsRead: MAX_CORRECTIONS_PER_PAGE });
    // Convex reads the full interval when a reactive page has an end cursor.
    // Let usePaginatedQuery fetch both halves so truncation cannot skip edits.
    if (page.page.length > MAX_CORRECTIONS_PER_PAGE) {
      if (!page.splitCursor) throw new Error("Missing split cursor for oversized correction history");
      return { ...page, page: [], pageStatus: "SplitRequired" as const };
    }
    return { ...page, page: page.page.map(correction => ownedCorrectionResult(correction, userId)) };
  },
});
