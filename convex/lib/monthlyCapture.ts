import { monthlyCaptureWindow } from "../../domain/scheduling";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export function capturedMonth(ctx: QueryCtx, userId: Id<"users">, periodStart: number) {
  return ctx.db.query("monthlySpendingStats")
    .withIndex("by_userId_periodStart", q => q.eq("userId", userId).eq("periodStart", periodStart))
    .unique();
}

/** A missing first-day capture must finish before either rule scan can change the account. */
export async function deferForMonthlyCapture(ctx: MutationCtx, userId: Id<"users">, now: number): Promise<boolean> {
  const { periodStart, periodEnd, cutoff } = monthlyCaptureWindow(now);
  if (now < cutoff || await capturedMonth(ctx, userId, periodStart)) return false;

  // New accounts were not present at the previous capture and need no backfill.
  const user = await ctx.db.get("users", userId);
  if (!user || user._creationTime > cutoff) return false;
  await ctx.scheduler.runAfter(0, internal.monthlySpendingStats.captureUserEventMonth, {
    userId, periodStart, periodEnd, rulesNow: now,
  });
  return true;
}
