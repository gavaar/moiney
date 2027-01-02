import { v, type PropertyValidators } from "convex/values";

const identity = {
  userId: v.id("users"),
  pipeId: v.id("pipes"),
  occurredAt: v.number(),
  // Filled with the canonical insert's ID before the mutation commits.
  operationId: v.optional(v.id("events")),
};
const lifecycleFields = {
  name: v.string(),
  icon: v.string(),
  pipeType: v.union(v.literal("feed"), v.literal("boiler"), v.literal("pipe")),
  ancestorIds: v.array(v.id("pipes")),
  parentName: v.optional(v.string()),
  parentIcon: v.optional(v.string()),
};
const settlementBalance = v.object({
  capacity: v.number(), fed: v.number(), spent: v.number(), pendingFedAdjustment: v.number(),
});
const settlementParty = {
  amountCents: v.number(),
  pipeId: v.id("pipes"),
  name: v.string(),
  icon: v.string(),
};
const settlementCoverage = v.object({
  ...settlementParty,
  before: settlementBalance,
  after: settlementBalance,
});
const settlementFields = {
  name: v.string(),
  icon: v.string(),
  cause: v.union(v.literal("manual"), v.literal("spend_overflow"), v.literal("cron"), v.literal("self_destruct")),
  before: settlementBalance,
  after: settlementBalance,
  parentTransfer: v.optional(v.object(settlementParty)),
};
function eventValidator<Identity extends PropertyValidators, Financial extends PropertyValidators>(identityFields: Identity, financialFields: Financial) {
  const financial = { ...identityFields, title: v.string(), value: v.number(), ...financialFields };
  const allocation = {
    ...identityFields,
    name: v.string(),
    icon: v.string(),
    targetPipeId: v.id("pipes"),
    targetName: v.string(),
    targetIcon: v.string(),
    amountCents: v.number(),
  };
  const lifecycle = { ...identityFields, ...lifecycleFields };

  return v.union(
    v.object({ ...financial, type: v.literal("feed") }),
    v.object({ ...financial, type: v.literal("transaction"), targetPipeId: v.optional(v.id("pipes")) }),
    v.object({ ...financial, type: v.literal("third_party_transaction"), targetPipeId: v.id("pipes") }),
    v.object({ ...financial, type: v.literal("transfer"), targetPipeId: v.id("pipes") }),
    v.object({
      ...allocation,
      type: v.literal("allocation"),
      description: v.optional(v.string()),
      capacityMovedCents: v.optional(v.number()),
    }),
    v.object({
      ...allocation,
      type: v.literal("automatic_allocation"),
      sequence: v.number(),
      reconciliationId: v.optional(v.id("events")),
    }),
    v.object({ ...lifecycle, type: v.literal("pipe_creation") }),
    v.object({ ...lifecycle, type: v.literal("pipe_deletion") }),
    v.object({
      ...identityFields,
      type: v.literal("settlement"),
      ...settlementFields,
      coverage: v.optional(settlementCoverage),
    }),
    v.object({
      ...identityFields,
      type: v.literal("settlement_coverage"),
      ...settlementFields,
      coverage: settlementCoverage,
    }),
  );
}

export const historyEventValidator = eventValidator(identity, {});

/** Public history entries need complete identity, not database ownership metadata. */
const resultIdentity = {
  id: v.id("events"),
  createdAt: v.number(),
  operationId: v.id("events"),
  pipeId: v.id("pipes"),
  occurredAt: v.number(),
};

export const historyEventResultValidator = eventValidator(resultIdentity, { editedAt: v.optional(v.number()) });
export const pipeDeletionResultValidator = v.object({ ...resultIdentity, ...lifecycleFields, type: v.literal("pipe_deletion") });
