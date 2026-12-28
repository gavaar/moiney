import type { Id } from "@convex/_generated/dataModel";
import type { FunctionArgs } from "convex/server";
import type { api } from "@convex/_generated/api";

export type HistoryFilters = {
  fromDate?: number;
  toDate?: number;
  pipeIds?: readonly Id<"pipes">[];
  title?: string;
  allocations?: FunctionArgs<typeof api.events.list>["allocations"];
};
