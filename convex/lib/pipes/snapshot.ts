import { ConvexError } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { MAX_PIPES_PER_USER } from "../constants";

/** Scheduling and coverage require the complete account, including frozen trees. */
export async function loadAccountPipes(ctx: MutationCtx, userId: Id<"users">) {
  const pipes = await ctx.db.query("pipes").withIndex("by_userId", q => q.eq("userId", userId)).take(MAX_PIPES_PER_USER + 1);
  if (pipes.length > MAX_PIPES_PER_USER) throw new ConvexError({ code: "PIPE_LIMIT_REACHED" });
  return pipes;
}
