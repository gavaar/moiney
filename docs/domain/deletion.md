# Deletion

Canonical deletion contracts. See the [decision index and status meanings](../domain-decisions.md#status-meanings),
[accounting](accounting.md), [transaction involvement](transactions.md#d003-transaction-involvement),
and [history invalidation](history-cache.md#d014-event-history-snapshot-cache).

## D002: Pipe Deletion And Transaction History

Status: Implemented

Deleting a pipe always deletes it and all descendants. The confirmation checkbox
controls orphaned transaction history:

- Checked: delete only transactions with no surviving involved pipe.
- A feed is orphaned when its `to` does not survive.
- An ordinary expense is orphaned when its `from` does not survive.
- A pay-by-transfer expense is orphaned when neither `from` nor `paidFrom` survives.
- A transfer is orphaned when neither `from` nor `to` survives.
- Each [manual allocation](events.md#manual-allocations) or
  [automatic movement](events.md#automatic-allocations) follows the transfer rule.
  Keep both entries while either endpoint survives. Remove both when orphaned
  and the checkbox is checked.
- Leaving the checkbox unchecked preserves all financial operations, allocations
  and settlement events. Retained lifecycle snapshots supply deleted-role icons.
- Preserved transactions cannot be repeated while they involve a deleted pipe.
  They may be edited by replacing every invalid role under
  [D017](transactions.md#d017-transaction-structural-editing), or physically
  deleted through [transaction deletion](transactions.md#d023-transaction-deletion),
  which performs no accounting rollback when an involved pipe is missing.

Retained [pipe creation events and archives](history-cache.md#d021-pipe-creation-and-archived-history)
keep their ancestry and last presentation after physical pipe deletion. With the
checkbox unchecked, the event is retained even without transactions. With it
checked, retain an event only when an involved transaction or allocation
survives the deletion. Otherwise remove it with the orphan history. Former ancestors provide archive
visibility, not surviving monetary roles for transaction retention.

Settlement events retain their own presentation and accounting snapshots when
history is preserved. The checked option removes the deleted pipe's settlement
operations in the same bounded event traversal, without reversing their effects.

Deletion freezes separate signed totals for `fed`, `spent`, and
[`pendingFedAdjustment`](accounting.md#d012-pay-by-transfer-liquidity-and-logical-spending)
across the selected pipe and all descendants. Finalization verifies each total
and adds it once to the immediate parent's corresponding stored amount.
Capacity disappears with the subtree. Only the surviving parent's tree
redistributes funding, so [automatic siblings](accounting.md#funding-mode) can
receive money while spending remains on the parent. A root that loses its final child
[settles immediately](accounting.md#d020-childless-root-settlement).
Deleting a root transfers nothing. History retention has no effect on this accounting.

An idempotent job freezes the subtree and processes indexed event perspectives
in bounded scheduled batches. Each financial operation is validated completely
and assigned to its first involved deletion member, so shared perspectives do
not apply disposition twice. Retention considers every logical source,
destination, and payer; removing an orphan removes the complete operation and
schedules bounded operation-owned correction cleanup. Retained lifecycle events
supply deleted-role presentation without transaction mirrors.
The job records completion atomically with inheritance for safe retries.
Existing jobs with a numeric `initialBalance` still validate and credit their
original net amount. New jobs store all three totals in that field so changes
that cancel out in the net are detected. Title-usage cleanup remains owned by
the existing stale-usage maintenance job.

A completed legacy self-destruct can recover its separate amounts only in the
open [monthly settlement period](accounting.md#d020-childless-root-settlement).
Its deletion archive, settlement and any coverage must agree with the recorded
net credit. Verify legacy coverage against the original demand of
`max(0, spent - capacity)` and the donor's available funding at deletion.
The original parent must still have a child from that time and no subsequent
settlement. The correction restores uncovered spending and pending
adjustments, offsets the existing credit in funding, and redistributes within
that tree. The job records the correction atomically to prevent replay.
History and captured reports remain unchanged.

Jobs persist `historySource: "events"`. Active jobs without that marker are
rejected rather than reinterpreting a retired transaction cursor. Legacy jobs
may retain optional source, role, and cursor fields at rest; completed records
remain safe to retry. Removing these persisted fields requires its own migration
and does not authorize deleting job records. Public progress phase names remain stable.

A new deletion cannot start in an accounting tree with an active deletion,
including a frozen sibling branch: finalization may redistribute liquidity and
invalidate another job's planned balance. Retrying the same job remains
idempotent, and unrelated accounting trees remain independently deletable.
Scheduled [self-destruct](accounting.md#d022-self-destruct-rules) uses this same
deletion boundary and always preserves transaction history.
Only automatic deletion applies eligible contingency coverage before freezing
the amounts. Manual deletion transfers the current amounts directly.

The freeze blocks writes involving the selected subtree. The following
operations remain allowed in unrelated trees, with the stated scope:

- Presentation-only name, icon, and description updates do not reconcile accounting.
- Feeds, ordinary expense creation and value edits, and [manual allocations](accounting.md#manual-allocation)
  reconcile only their affected tree.
- Transfer and pay-by-transfer creation and value edits reconcile only their
  two affected trees.
- Child creation, rule updates, enabling automatic funding, and capacity or
  priority edits reconcile only their one affected tree.

Every member of each affected accounting tree, including manual branches, is
checked for a freeze before reconciliation. Value edits retain current-period
accounting, transfer topology, and pay-by-transfer logical spending, pending adjustment, and payer-liquidity
policies from [transactions](transactions.md) and [accounting](accounting.md).
This list does not assert unrelated-tree support for every operation; in
particular, [structural editing](transactions.md#d017-transaction-structural-editing)
remains an in-progress contract with its own affected-root union.
