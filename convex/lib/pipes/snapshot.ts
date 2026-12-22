import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { buildChildrenMap } from "../../../domain/pipes";
import { MAX_PIPES_PER_USER } from "../constants";

/** Scheduling and coverage require the complete account, including frozen trees. */
export async function loadAccountPipes(ctx: QueryCtx, userId: Id<"users">) {
  const pipes = await ctx.db.query("pipes").withIndex("by_userId", q => q.eq("userId", userId)).take(MAX_PIPES_PER_USER + 1);
  if (pipes.length > MAX_PIPES_PER_USER) throw new ConvexError({ code: "PIPE_LIMIT_REACHED" });
  return pipes;
}

/** Deletion freezes and redistribution share the same accounting boundary. */
export function accountingTree(pipes: Doc<"pipes">[], member: Doc<"pipes">) {
  const byId = new Map(pipes.map(pipe => [pipe._id, pipe]));
  let root = member;
  while (root.parentId) {
    const parent = byId.get(root.parentId);
    if (!parent) throw new Error("Pipe deletion state is invalid");
    root = parent;
  }
  const children = buildChildrenMap(pipes);
  const tree = [root];
  for (const pipe of tree) tree.push(...(children.get(pipe._id) ?? []));
  return tree;
}
