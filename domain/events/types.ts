type EventIdentity<PipeId extends string, EventId extends string> = {
  id: EventId;
  /** The canonical entry's ID, shared by every entry in this operation. */
  operationId: EventId;
  userId: string;
  pipeId: PipeId;
  occurredAt: number;
};

type FinancialFields = {
  title: string;
  /** Signed history value in integer cents, not a per-entry accounting delta. */
  value: number;
};

export type FeedEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & FinancialFields & {
    type: "feed";
    targetPipeId?: never;
  };

export type OrdinaryTransactionEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & FinancialFields & {
    type: "transaction";
    targetPipeId?: never;
  };

export type PaymentTransactionEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & FinancialFields & {
    type: "transaction";
    targetPipeId: PipeId;
  };

export type ThirdPartyTransactionEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & FinancialFields & {
    type: "third_party_transaction";
    targetPipeId: PipeId;
  };

export type TransferEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & FinancialFields & {
    type: "transfer";
    targetPipeId: PipeId;
  };

export type AllocationEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & {
    name: string;
    icon: string;
    targetPipeId: PipeId;
    targetName: string;
    targetIcon: string;
    /** Signed change to this pipe’s own funding for this movement. */
    amountCents: number;
    title?: never;
    value?: never;
  } & (
    | { type: "allocation"; capacityMovedCents?: number; description?: string }
    | {
      type: "automatic_allocation";
      sequence: number;
      /** The first movement uses its own operation ID. Later movements reference that ID. */
      reconciliationId?: EventId;
    }
  );

type PipeLifecycleFields<PipeId extends string> = {
  name: string;
  icon: string;
  pipeType: "feed" | "boiler" | "pipe";
  ancestorIds: readonly PipeId[];
  parentName?: string;
  parentIcon?: string;
  title?: never;
  value?: never;
  targetPipeId?: never;
};

export type PipeLifecycleEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & PipeLifecycleFields<PipeId> & (
    | { type: "pipe_creation" }
    | { type: "pipe_deletion" }
  );

export type FinancialEvent<PipeId extends string = string, EventId extends string = string> =
  | FeedEvent<PipeId, EventId>
  | OrdinaryTransactionEvent<PipeId, EventId>
  | PaymentTransactionEvent<PipeId, EventId>
  | ThirdPartyTransactionEvent<PipeId, EventId>
  | TransferEvent<PipeId, EventId>;

export type SettlementCause = "manual" | "spend_overflow" | "cron" | "self_destruct";
export type SettlementBalance = {
  capacity: number;
  fed: number;
  spent: number;
  pendingFedAdjustment: number;
};
export type SettlementParentTransfer<PipeId extends string = string> = {
  /** Signed change to the parent's funding before redistribution. */
  amountCents: number;
  pipeId: PipeId;
  name: string;
  icon: string;
};
export type SettlementCoverage<PipeId extends string = string> = {
  amountCents: number;
  pipeId: PipeId;
  name: string;
  icon: string;
  before: SettlementBalance;
  after: SettlementBalance;
};
export type SettlementEvent<PipeId extends string = string, EventId extends string = string> =
  EventIdentity<PipeId, EventId> & {
    type: "settlement";
    coverage?: SettlementCoverage<PipeId>;
    parentTransfer?: SettlementParentTransfer<PipeId>;
    name: string;
    icon: string;
    cause: SettlementCause;
    before: SettlementBalance;
    after: SettlementBalance;
    title?: never;
    value?: never;
    targetPipeId?: never;
  };
export type SettlementCoverageEvent<PipeId extends string = string, EventId extends string = string> =
  Omit<SettlementEvent<PipeId, EventId>, "type" | "coverage"> & {
    type: "settlement_coverage";
    coverage: SettlementCoverage<PipeId>;
  };

export type HistoryEvent<PipeId extends string = string, EventId extends string = string> =
  | FinancialEvent<PipeId, EventId>
  | AllocationEvent<PipeId, EventId>
  | PipeLifecycleEvent<PipeId, EventId>
  | SettlementEvent<PipeId, EventId>
  | SettlementCoverageEvent<PipeId, EventId>;

/** A complete operation for writes, not a potentially partial history page. */
export type HistoryOperation<PipeId extends string = string, EventId extends string = string> =
  | {
    canonicalEvent:
      | FeedEvent<PipeId, EventId>
      | OrdinaryTransactionEvent<PipeId, EventId>
      | PipeLifecycleEvent<PipeId, EventId>
      | (SettlementEvent<PipeId, EventId> & { coverage?: never });
    counterpart?: never;
  }
  | {
    canonicalEvent: SettlementEvent<PipeId, EventId> & { coverage: SettlementCoverage<PipeId> };
    counterpart: SettlementCoverageEvent<PipeId, EventId>;
  }
  | {
    canonicalEvent: AllocationEvent<PipeId, EventId>;
    counterpart: AllocationEvent<PipeId, EventId>;
  }
  | {
    canonicalEvent: TransferEvent<PipeId, EventId>;
    counterpart: TransferEvent<PipeId, EventId>;
  }
  | {
    canonicalEvent: ThirdPartyTransactionEvent<PipeId, EventId>;
    counterpart: PaymentTransactionEvent<PipeId, EventId>;
  };
