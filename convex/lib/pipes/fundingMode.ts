import { v } from "convex/values";

export const fundingModeValidator = v.union(v.literal("manual"), v.literal("automatic"));
