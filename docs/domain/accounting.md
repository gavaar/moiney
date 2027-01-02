# Accounting

Canonical accounting contracts. See the [decision index and status meanings](../domain-decisions.md#status-meanings),
[transaction eligibility and editing](transactions.md), [deletion](deletion.md),
and [reporting](reporting.md) for dependent contracts.

## D001: Monetary Representation

Status: Implemented

All persisted monetary values, including deletion-job accounting, are whole
integer cents in a single currency. For example, `12.34` is stored as `1234`
cents and `-15.99` as `-1599` cents. Calculations preserve this representation.

The implementation must define and test exact parsing from decimal text,
rejection of unsupported fractional precision, deterministic remainder
allocation, negative amounts and zero policy, and conservation across feeds,
spending, transfers, refunds, and allocation.

### Pipe balances and subtree totals

Each pipe stores its own signed `capacity`, `fed`, `spent`, and
`pendingFedAdjustment`. Each subtree total adds the pipe's own value to the
corresponding totals of its immediate children. Missing values contribute zero.
A parent with zero capacity of its own can still have spending of its own.

Use stored values as the input to aggregation. The pipe catalog already exposes
subtree totals, so adding descendants to a catalog entry would count them twice.

### Funding mode

`fundingMode` belongs to the pipe's relationship with its immediate parent.
Roots have no mode. New inner pipes default to `manual` and may explicitly
select `automatic`. Priority, capacity sign and settlement rules are independent
of this choice. Omitting the mode on edit or adding a child preserves it.

An existing inner pipe with no stored mode reads as `automatic`. The backfill
records that choice only where missing, preserving balances, schedules, history
and any mode selected before the backfill reaches the pipe.

Automatic reconciliation follows only links with automatic funding. A manual
pipe and its descendants contribute neither demand nor excess to its parent.
The manual pipe acts as a local root for its own automatic children, including
priority ordering and the distribution of deficits. A negative capacity draws
credit automatically only across an automatic link. Each movement appears in
[automatic allocation history](events.md#automatic-allocations).

Switching to manual preserves current funding. Switching to automatic
immediately reconciles using the saved settings. Both modes keep the complete
hierarchy for subtree totals, settlement, inheritance and deletion freezes.

A manual loan starts with zero `fed`. Its negative capacity sets the borrowing
limit. Changing the limit alone leaves the balance intact, even when the new
limit is below the outstanding debt. Borrow by [allocating](#manual-allocation)
from the loan. For example, allocating 100 to the parent from an unused loan with capacity
−1,000 leaves its `fed` at −100. Switching that loan to automatic funding draws
the remaining 900 and passes it to the owner.

Allocating from a parent to a loan leaves its borrowing limit unchanged.
A manual loan with −100 in own `fed` keeps a payment of 30, leaving −70.
A payment of 110 from the parent instead leaves +10 available until
[settlement](#d008-rule-execution-and-cap-update) accounts for spending and
returns any surplus to the parent. Automatic funding can immediately borrow
again, even after [contingency coverage](#d023-settlement-time-contingency-coverage).
History shows the repayment and any automatic borrowing separately.
[Allocating from another leaf](#manual-allocation) can reduce the borrowing
limit or turn the loan into a budget.

### Manual allocation

An allocation moves a positive whole-cent amount between two distinct pipes
in one owned tree. Either endpoint can be a root, parent or leaf, in either
funding mode. The normal single-amount limit applies. To move funds in the
opposite direction, exchange the source and destination.

Subtract the amount from the source's own `fed` and add it to the destination's
own `fed`. A pipe can go into debt or exceed its capacity. An allocation
involving a parent or root moves funding only. Between leaves, calculate
capacity movement from the requested funding balances and original capacities,
ignoring spending and pending adjustments.

- At the destination, count funding above its signed capacity, even when that
  capacity is negative. Incoming funds first close any gap to the target.
- At a negative-capacity source, count how far funding falls below capacity.
  With nonnegative capacity, the source can become underfunded without
  requiring a capacity change.

Move the larger of these two amounts from source capacity to destination
capacity, bounded between zero and the allocation amount. Sending 50 to a
budget holding 80 of 100 moves 30 of capacity if the source is a budget.
The same applies when the destination holds −120 against a capacity of −100.
The first 20 covers debt beyond the limit. The remaining 30 brings both
funding and capacity to −70. With funding already at the signed target,
the entire allocation moves capacity, including through zero.

Apply both sides atomically before [automatic reconciliation](#funding-mode),
which can redistribute part or all of the funding. The tree's total funding,
total capacity and boiler principal stay unchanged. Allocation preserves
spending, pending adjustments, capacity update rules and settlement schedules.
It never triggers a spending rule, even when the new target falls below spending.
A reverse allocation uses current balances and may move a different amount of
capacity. The [history entry](events.md#manual-allocations) records both amounts.

The [allocation form](../ui.md#manual-funding-allocation) checks the requested
move against the source's available funding, `max(0, ownFed - ownSpent)`.
Pending adjustments remain unavailable until settlement. Check the requested
balances against the resulting positive target or negative borrowing limit
before redistribution. [Outstanding debt](reporting.md#d008-presentation-statistics)
includes spending and refunds. Projected balances and remaining debt include
redistribution. The server recomputes the move and rejects a reviewed request
if its expected capacity movement has changed or no balances would change.

A [deletion freeze](deletion.md#d002-pipe-deletion-and-transaction-history)
anywhere in the tree blocks allocation. External feeds enter at roots.
[Transfers](transactions.md#d013-transfer-pipe-eligibility) move funding between trees.

### One-time distribution

Distribute available funding runs the priority allocator once for a parent's
direct children, including manual children. Each child's demand includes only
its own balances and descendants connected by automatic funding. Lower
priority numbers go first. Children with the same priority share the available
amount up to their targets. Unused funding stays with the parent.

The budget is the parent's own [available funding](#manual-allocation), capped
at its positive own `fed` so unsettled refunds cannot cause borrowing. The
distribution only moves money down. It never collects excess, draws credit or
shares a deficit. An intermediate pipe can pass on at most the new funding it
received and only through automatic links, after covering any negative own
funding. Funding modes, spending, schedules and boiler principal stay unchanged.

The server recomputes every movement in the owned tree and rejects a changed
sequence or a deletion freeze before writing. The movements form one
[automatic allocation group](events.md#automatic-allocations), even though a
user starts the run. An empty distribution creates no history.

## D008: Rule Execution And Cap Update

Status: Implemented

This section owns execution; [D008 presentation statistics](reporting.md#d008-presentation-statistics)
owns the derived pipe-detail display.

Pipe creation explicitly selects a root source type or an inner pipe's settlement
behavior. Inner pipes with manual settlement persist no automatic rule. Creation atomically persists
the pipe, selected rule, eligible contingency, and creation event. Inner-pipe editing
can change behavior but not ownership or root/source type; details, capacity, rule,
and contingency changes are saved atomically. Unchanged fields and rules are omitted so unrelated edits cannot
overwrite live accounting or restart schedules. New recurring rules default to
today (UTC). For a new or changed schedule, the first update is due at 05:00 UTC
on the selected starting date, regardless of the supplied time. Preview and save
include every update due through the current instant and apply the signed total
to the entered capacity before automatic funding. An unchanged overdue schedule
stays pending.
Adding the first child replaces the owner's leaf rule, including any scheduled
deletion, with [monthly parent settlement](#d020-childless-root-settlement).
Further children preserve the next occurrence, even if it is overdue.

After [contingency coverage](#d023-settlement-time-contingency-coverage),
settlement computes the pipe's own signed balance as
`fed + (pendingFedAdjustment ?? 0) - spent`. Descendant totals are excluded.
Manual, scheduled, spending-limit and instant settlements follow the same steps.

1. If `capUpdateValue` is set, including zero, update capacity to
   `capacity - spent + capUpdateValue * occurrences` using spending after coverage.
   Otherwise leave capacity unchanged. Only a scheduled run can apply more than
   one occurrence.
2. A child keeps the portion of its balance between zero and the resulting
   capacity, inclusive, as its own `fed`. A budget can retain funding, a loan
   can retain debt and zero capacity retains nothing. A root keeps its full
   balance.
3. Add the signed remainder to the immediate parent's `fed` in either funding
   mode. A surplus increases parent funding and a deficit reduces it. Parent
   spending stays unchanged. Clear the settling pipe's `spent` and any stored
   pending adjustment.

[Automatic reconciliation](#funding-mode) follows settlement and can immediately
fund an automatic child or sibling. Scheduled settlements transfer remainders
before redistribution, so a donor can only cover later groups with funds it still
holds. [Self-destruct](#d022-self-destruct-rules) uses deletion accounting.

`instant_settlement` triggers whenever transaction creation, editing or deletion
changes logical `spent`, in either direction. `spend_overflow` triggers when
positive spending leaves `spent >= capacity`; refunds do not trigger it. Feeds
and transfers have zero logical spending effects and do not trigger these rules.
The operation's execution time sets the new balance period and any settlement
history timestamp, even for a backdated transaction.

An overdue cron execution settles once, applies `capUpdateValue` multiplied by
the number of due occurrences, and advances `cronNextDate` once beyond the
explicit execution clock.

An inner pipe's `balancePeriodStart` records creation or the last actual
settlement, including silent settlements and manual runs. Catch-up uses the
execution clock once for all missed occurrences. Rule changes, deadline edits
and funding movements preserve this date. Older pipes can lack it because
history omits some settlements. Leave it unknown until the next settlement.
Roots always use [calendar periods](reporting.md#pipe-accounting-periods).

[Settlement history](events.md#settlement-outcomes) defines which executions
produce an event and how direct outcomes appear before redistribution.

## D023: Settlement-time Contingency Coverage

Status: Implemented

Coverage applies at settlement or immediately before automatic deletion.
A source can select a same-tree leaf sibling, or a leaf sibling of one of its
ancestors, as its contingency donor. The selector and authoritative backend
validation must use the same eligible-target list. Missing/cyclic ancestry,
non-leaf sources, and blocked sources, donors, or ancestry are ineligible.
`instant_settlement` sources cannot request coverage. A donor cannot itself have a contingency donor,
and a pipe already serving as a donor cannot request coverage. Several sources
may share one donor, but contingency chains are prohibited.

The optional `pipes.contingencyPipeId` stores the selection; absence means no
contingency. Pipe edits distinguish omission (unchanged), an eligible pipe ID
(set), and `null` (clear). Configuration does not move money. Becoming a parent
clears the pipe's own selection and selections that name it as donor. Switching
a source to `instant_settlement` clears its selection; donor
deletion clears surviving references at finalization.

For a source and eligible donor, in whole integer cents:

- `demand = max(0, source.spent - (source.fed + (source.pendingFedAdjustment ?? 0)))`
- `available = max(0, donor.fed - donor.spent)`
- `coverage = min(demand, available)`

Demand is the shortfall in the source's [settlement balance](#d008-rule-execution-and-cap-update).
It includes existing debt, even when spending is zero. An unused credit limit
creates no claim. Payments and refunds made elsewhere offset the corresponding
source spending. The donor can only provide current liquidity, excluding pending
adjustments. Coverage never borrows on the donor's behalf.

Both funding modes use this calculation. Subsequent automatic reconciliation
can draw credit again on an automatic loan, even after coverage cleared its debt.

Coverage subtracts from source `spent` and adds to donor `spent` before the
source settles or passes its balances to its parent. Funding stays unchanged. Original
expenses remain wholly attributed to the source in history and reporting;
coverage is permanent, and subsequent refunds do not reclaim it.

One donor's claims at the same recurring-settlement occurrence and priority share available
funding equally, capped by each claim's demand. Unused shares are redistributed;
integer-cent remainders go to ascending source IDs, independent of input order.
The scheduler owns grouping by occurrence, priority, and donor; the allocator
must not combine unrelated groups. Duplicate source claims are invalid.

Recurring settlements run by ascending occurrence date. At the same occurrence,
deeper pipes settle first, followed by ascending priority and pipe ID within
each depth. This lets a parent settle the signed changes from its children
along with its own balance. Redistribution follows all recurring rules.

Claims on one donor at the same occurrence and priority share a single allocation
across depths. Reserve those shares when the first matching group runs, before
executing any rule in that group, including the donor's own settlement.
A cron query page triggers a bounded account snapshot rather than limiting its
claimants, so pagination cannot split a sharing group. Frozen accounting trees
retain their due schedules without coverage or settlement writes.

## D012: Pay-by-transfer Liquidity And Logical Spending

Status: Implemented

Pay-by-transfer separates logical spending from real liquidity movement. The
logical pipe's `fed` does not change immediately. Its `spent` and
`pendingFedAdjustment` each change by `-value`; the `paidFrom` pipe's `fed`
changes by `value`.

- A negative expense increases logical `spent` and positive pending adjustment,
  while reducing payer liquidity.
- A positive refund decreases logical `spent` and makes the pending adjustment
  negative, while increasing receiving-pipe liquidity.
- Settlement and capacity updates follow [D008](#d008-rule-execution-and-cap-update),
  using logical spending rather than the pending adjustment for capacity.
- Current-cycle liquidity is `fed - spent`, intentionally excluding the pending
  adjustment. Nonzero pending adjustment appears separately in detail statistics
  as an external settlement indicator, not extra current-cycle liquidity. The
  pipe-detail remaining capacity statistic follows
  [D008 presentation](reporting.md#d008-presentation-statistics).
- Pipe-tree projections aggregate pending adjustments;
  [deletion balances](deletion.md#d002-pipe-deletion-and-transaction-history) use them.

`pendingFedAdjustment` remains optional for existing documents. Missing means
zero post-cutover pending adjustment; stored `fed` and `spent` remain the
authoritative legacy baseline. Historical transactions are not replayed and
pending values are not reconstructed, because history does not record whether
an effect crossed a rule boundary. New pipes write explicit zero; legacy pipes
read as zero without a data reset or monetary backfill.

When a leaf gains its first child, its own capacity resets to zero and its
children determine its total capacity. While it has children, the backend
rejects edits that include capacity, even if the form opened while it was
still a leaf. Older clients could save a nonzero capacity on a parent.
Repair clears only that stored capacity, preserving leaf limits, balances
and schedules without redistributing funding. [Funding mode](#funding-mode) determines
where existing `fed` can move. The new parent keeps its own `spent` and
`pendingFedAdjustment` until [settlement](#d020-childless-root-settlement).

Editing a legacy pay-by-transfer
transaction applies only its value difference under this model, preserving its
pre-edit logical balance while making the new adjustment explicit. Reassigning
roles follows the user-directed current-period corrections in
[D017](transactions.md#d017-transaction-structural-editing); historical
settlement cannot be reconstructed from transaction history.

Convex client mutation retries and atomic cron schedule advancement provide
transport-level idempotency. No operation identifiers are persisted for separate
user submissions; manual rule execution remains intentionally repeatable.

## D015: Boiler Feed Pipes

Status: Implemented

A boiler is a root feed whose current liquidity may grow or shrink relative to
cumulative contributions. It otherwise follows ordinary root-feed topology,
transaction eligibility, rules, reconciliation, deletion, and authorization.

`fed` is mutable current liquidity. `contributedFed` is cumulative externally
contributed principal in integer cents, separate from operational `capacity`.
Capacity must not be used as boiler principal.

A positive feed transaction increases both `fed` and `contributedFed`; editing
it applies its value delta to both. A transfer to a boiler applies the same
signed destination delta to both; editing it applies only its signed value
difference, including reversals. Refunds, expenses, rules, reconciliation,
explicit current corrections, and transfers where the boiler is not the
destination affect `fed` under their existing policies without changing principal.

The contribution boundary accepts an optional exact current balance. Omitted,
a positive contribution is added to the latest current balance. Supplied, it
sets the aggregate tree balance to that value while the positive contribution
still increases principal. Zero contribution is valid only with a changed exact
current balance. A current-only correction creates no transaction. Any resulting
automatic allocations still appear in history. Aggregate corrections account
for descendant liquidity before reconciliation so they do not create money.

Growth is `(fed - contributedFed) / contributedFed * 100`: zero and positive
growth are blue, negative growth is red, and growth is unavailable when
principal is zero. Liquidity bars use principal as their baseline without
modifying capacity; detail bars label it `contributed`. Boiler detail statistics
show growth in place of remaining capacity. [D008 presentation](reporting.md#d008-presentation-statistics)
owns detail bar visibility.

`sourceType` and `contributedFed` remain optional persisted fields for existing
data. Roots without `sourceType` are ordinary feeds. New roots write explicit
`feed` or `boiler`, and new boilers write `contributedFed`. Root creation accepts
a nonnegative opening current balance without transaction history. Boiler
creation also accepts independent nonnegative opening principal. Each omitted
opening value defaults to zero; explicit values need not be zero or equal.
Current balances cannot safely reconstruct historical contributions, and no
principal backfill is required for pre-boiler data.

## D020: Childless Root Settlement

Status: Implemented

A childless root uses `instant_settlement` without a capacity update. When a
root loses its final child, deletion immediately consolidates the root's own
and [inherited amounts](deletion.md#d002-pipe-deletion-and-transaction-history)
into `fed`, clears spending and pending adjustments, and restores instant
settlement. A non-root that loses its final child keeps its monthly schedule
and can configure a different rule. Root editors expose presentation only.
A root can still receive funding while it has children.

Roots and intermediate pipes with children use a monthly `cron` settlement without a
capacity update. The first occurrence is the next first of the month at 05:00 UTC.
The [first-child transition](#d012-pay-by-transfer-liquidity-and-logical-spending)
applies when a leaf becomes a parent. Parents cannot originate new expenses or
transfers, configure their own rule, or request manual settlement. Scheduled
settlement uses [the pipe's own values](#d008-rule-execution-and-cap-update).

Repairing existing schedules preserves stored accounting and valid monthly
deadlines, including overdue ones. Schedule repair never settles a balance.

## D022: Self-destruct Rules

Status: Implemented

Self-destruct is a rule for childless, non-root pipes. It tracks spending
until scheduled deletion without settling it. It has a deletion date, no
capacity update, and no manual rule-execution action. The server normalizes the
selected UTC date to 05:00 UTC and requires that instant to be strictly in the
future when configuring or changing the rule.

The existing schedule fields have rule-specific meanings:

- For `cron`, `cronNextDate` is the next settlement occurrence and `cronInterval`
  is the recurring schedule, configured with a positive whole-number interval.
- For `self_destruct`, `cronNextDate` is the deletion deadline. `cronInterval`
  stores the original countdown duration in fractional days, calculated from
  the deadline and server time when configured. It never drives recurrence.

Changing the deadline restarts the countdown. Saving an unchanged future
deadline preserves its interval. Removing or replacing the rule clears its old
options; adding children cancels the owner's self-destruct deadline as part of
the normal rule reset.

The rule icon is a red MaterialCommunityIcons `bomb` with a red progress ring.
Progress is elapsed time over the stored duration, clamped to zero through one;
it stays full while an overdue deletion is pending. One focused list clock
updates its timed icons once per minute.

The daily 05:00 UTC workflow uses one execution clock through pagination,
settlement and automatic deletion. Each account waits for its own
[monthly capture](reporting.md#d016-monthly-spending-statistics) when due.
Individual rule dates and intervals still determine which pipes run.
Recurring settlements wait in a tree with due self-destructs. Other unfrozen
trees can proceed independently. Due deletions
run in deadline order, breaking ties by deepest pipe, then ascending priority
and ID. After the last deletion, recurring rules use the original execution
clock and the surviving balances. Each due self-destruct applies eligible
contingency coverage and freezes the resulting amounts in the
[D002 deletion job](deletion.md#d002-pipe-deletion-and-transaction-history)
in one mutation. Coverage moves spending to the donor. The remaining spending,
funding and pending adjustments pass separately to the owner, even when
coverage falls short. [History](events.md#settlement-outcomes) records any
coverage and retains the original transactions. Delayed executions run
after the deadline.
Automatic deletions are serialized per account and resume after deletion
completion, preserving planned balances without busy-retrying frozen trees.
The retained creation event becomes the ordinary deleted-pipe archive described
by [D021](history-cache.md#d021-pipe-creation-and-archived-history).
