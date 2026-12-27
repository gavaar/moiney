import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { findAccountingTree } from "../../../domain/pipes";
import { MAX_PIPES_PER_USER } from "../constants";

/** Funding operations and scheduling require the complete account, including frozen trees. */
export async function loadAccountPipes(ctx: QueryCtx, userId: Id<"users">) {
  const pipes = await ctx.db.query("pipes").withIndex("by_userId", q => q.eq("userId", userId)).take(MAX_PIPES_PER_USER + 1);
  if (pipes.length > MAX_PIPES_PER_USER) throw new ConvexError({ code: "PIPE_LIMIT_REACHED" });
  return pipes;
}

/** Deletion freezes and redistribution share the same accounting boundary. */
export function accountingTree(pipes: Doc<"pipes">[], member: Doc<"pipes">) {
  const tree = findAccountingTree(pipes, member._id);
  if (!tree) throw new Error("Pipe deletion state is invalid");
  return tree;
}
