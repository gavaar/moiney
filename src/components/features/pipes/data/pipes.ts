import type { Doc, Id } from "@convex/_generated/dataModel";

import type { FundingMode } from "@domain/pipes";
import type { PipeRule } from "@domain/pipes/rules";
export type { PipeRule } from "@domain/pipes/rules";
export type CronInterval = {
  interval: number;
  unit: "days" | "months" | "years";
};

export type PipeModel = {
  id: Id<"pipes">;
  createdAt?: number;
  balancePeriodStart?: number;
  parentId?: Id<"pipes">;
  contingencyPipeId?: Id<"pipes">;
  name: string;
  icon: string;
  description?: string;
  priority: number;
  fundingMode?: FundingMode;
  capacity: number;
  fed: number;
  spent: number;
  pendingFedAdjustment?: number;
  sourceType?: "feed" | "boiler";
  contributedFed?: number;
  deletionJobId?: Id<"pipeDeletionJobs">;
  rule?: PipeRule;
  capUpdateValue?: number;
  cronNextDate?: number;
  cronInterval?: CronInterval;
};

export function normalizePipe(pipe: Doc<"pipes">): PipeModel {
  const normalized: PipeModel = {
    id: pipe._id,
    createdAt: pipe._creationTime,
    name: pipe.name,
    icon: pipe.icon,
    priority: pipe.priority,
    capacity: pipe.capacity,
    fed: pipe.fed,
    spent: pipe.spent,
  };

  if (pipe.parentId !== undefined) normalized.parentId = pipe.parentId;
  if (pipe.balancePeriodStart !== undefined) normalized.balancePeriodStart = pipe.balancePeriodStart;
  if (pipe.fundingMode !== undefined) normalized.fundingMode = pipe.fundingMode;
  if (pipe.contingencyPipeId !== undefined) normalized.contingencyPipeId = pipe.contingencyPipeId;
  if (pipe.description !== undefined) normalized.description = pipe.description;
  if (pipe.pendingFedAdjustment !== undefined) {
    normalized.pendingFedAdjustment = pipe.pendingFedAdjustment;
  }
  if (pipe.sourceType !== undefined) normalized.sourceType = pipe.sourceType;
  if (pipe.contributedFed !== undefined) {
    normalized.contributedFed = pipe.contributedFed;
  }
  if (pipe.deletionJobId !== undefined) normalized.deletionJobId = pipe.deletionJobId;
  if (pipe.rule !== undefined) normalized.rule = pipe.rule;
  if (pipe.capUpdateValue !== undefined) normalized.capUpdateValue = pipe.capUpdateValue;
  if (pipe.cronNextDate !== undefined) normalized.cronNextDate = pipe.cronNextDate;
  if (pipe.cronInterval !== undefined) normalized.cronInterval = pipe.cronInterval;

  return normalized;
}
