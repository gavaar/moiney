# Operation-Centered History Events

Status: In progress

This is the domain contract for unified event history. The
[transaction contracts](transactions.md) govern its accounting and presentation.
Event entries are current history snapshots, not an
event-sourcing log from which balances can be reconstructed.

## Identity And Ownership

An **operation** is one financial or pipe lifecycle action. An **event entry**
records that action from one pipe's perspective. Each entry has its own ID,
account owner, `pipeId`, and occurrence date. All entries in an operation share
the canonical entry's ID as `operationId`. Convex assigns the canonical ID on
insert, so the schema permits an absent `operationId` only for the initial
insert within a mutation. Persistence fills it before committing; readers reject
an entry missing it rather than treating incomplete identity as legacy data.

Financial persistence contains event operations, not transaction mirrors.
Identity follows the exact canonical `operationId`, never mutable titles,
dates, or amounts.

An edit keeps the canonical entry's ID and replaces the complete operation
snapshot atomically. A retained counterpart keeps its ID; changing between
single-entry and paired structures adds or removes the counterpart. Broken or
incomplete operations reject rather than silently creating replacements.
Direct transaction deletion removes the complete event operation atomically.
The inverse financial effect is applied
once under the [transaction deletion contract](transactions.md#d023-transaction-deletion),
not independently for each event entry.

Feeds, ordinary expenses/refunds, creations, deletions, and uncovered settlements have one entry.
Transfers, allocation movements, externally paid expenses/refunds, and covered settlements have two. Creation and deletion
are separate operations; archived history relates them through pipe identity,
not a shared operation ID.

The transfer's canonical entry belongs to its original structural source,
regardless of monetary polarity. Its target remains the structural destination.
This preserves the [boiler contribution contract](accounting.md#d015-boiler-feed-pipes)
when a transfer reverses direction. For external expenses/refunds, the canonical
entry belongs to the logical spender, not the payer/receiver.

Full operation resolution requires the canonical entry and every counterpart.
Partial history pages may contain only one entry and must remain independently
readable; they are not complete operations suitable for accounting writes.

## Entry Types And Financial Meaning

| Type | Meaning | `targetPipeId` | Income/spending contribution |
| --- | --- | --- | --- |
| `feed` | External contribution to a root | Forbidden | Income |
| `transaction` without target | Ordinary expense or refund | Absent | Logical spending/refund |
| `transaction` with target | External payer/receiver's counterpart | Required | Neither |
| `third_party_transaction` | Externally paid logical expense/refund | Required | Logical spending/refund |
| `transfer` | One side of an internal transfer | Required | Neither |
| `allocation` | One side of a manual funding allocation | Required | Neither |
| `automatic_allocation` | One side of an automatic funding movement | Required | Neither |
| `pipe_creation` | Non-accounting pipe creation | Forbidden | Neither |
| `pipe_deletion` | Non-accounting pipe deletion | Forbidden | Neither |
| `settlement` | Read-only settlement outcome | Forbidden | Neither |
| `settlement_coverage` | Donor's read-only coverage outcome | Forbidden | Neither |

Financial values use the existing [integer-cent bounds](accounting.md#d001-monetary-representation).
Feeds are positive. Logical expenses are negative and refunds positive; other
financial entries are nonzero. Root refunds remain transactions, not feeds:
financial meaning cannot depend on looking up a live pipe.

Paired financial entries have distinct IDs, the same account, operation ID, occurrence
date and title, reversed pipe/target identities, and opposite values. Their
values are signed history values, **not** independent accounting deltas. The
existing [external settlement contract](accounting.md#d012-pay-by-transfer-liquidity-and-logical-spending)
still governs financial effects. Income/spending classification uses each
entry's own facts and never requires a mirror lookup.

For funding statistics, each entry contributes signed cents to its own pipe.
Feeds and transfers use `value`, including the reversed signs of an edited
transfer. Manual and automatic allocations use `amountCents` for each movement.
All other entries contribute zero, including external payment counterparts,
settlement remainders and coverage. Each side can be read independently even
when the two entries fall on different pages.

### Manual Allocations

A [manual allocation](accounting.md#manual-allocation) records the requested
amount at execution time, even when automatic reconciliation moves it all
back. The source owns the canonical entry with negative `amountCents`. The
destination records the opposite amount. Each entry snapshots both endpoints'
names and icons so either perspective can show the original direction after
renaming or deletion. Both carry the same optional description, trimmed with
case preserved and omitted when blank. Both also record the same nonnegative
`capacityMovedCents`, at most the absolute funding amount. Missing means zero
for older entries. Capacity follows the funding direction and is displayed
separately. It never counts toward funding statistics.

Allocations are read-only. Correct them by allocating again. They have no
transaction title, edit history, repeat action or usage weight. History shows
each request separately, including requests with identical descriptions.

### Automatic Allocations

[Automatic reconciliation](accounting.md#funding-mode) records each nonzero
movement at execution time, including returned excess, credit draws and deficit
sharing. A pipe that passes all incoming funding onward appears in both
movements. A reversal of a manual allocation stays separate from the request.
Runs that move nothing produce no allocation entries.

Each movement uses the same signed pair and endpoint snapshots as a manual
allocation, without a description. Aggregate amounts can exceed the limit for
a single user input and must remain safe integer cents. These entries are
read-only and contribute neither to usage ranking nor to income or spending.

Each run groups movements by structural tree, even when several runs share a
timestamp. Both perspectives carry the same zero-based `sequence` in execution
order. The first movement's `operationId` identifies the group. Later movements
store it as `reconciliationId`. Group by `reconciliationId ?? operationId`
without fetching the first pair, which can be outside the page or deleted.

History and Latest show each run collapsed by default. The preview shows the
count of distinct loaded movements in scope and the net funding redistributed.
Apply each movement to both endpoints with opposite signs. Pipes with a net
outflow are sources. Sum positive net changes so funding passed through an
intermediate pipe counts once. A single movement names both endpoints. Larger
runs name the sole source or show the number of sources. A fully reversed run
has no net source. The preview can change as more movements load.

One expansion reveals the funding flow and stays open as earlier movements
load. Each branch shows the amount received on that movement. Nest onward
movements under a unique earlier receipt only when the sender contributes no
net funding of its own. Show explicit routes when the source would otherwise
be ambiguous. Keep siblings in execution order. Timestamps alone cannot
identify the triggering operation.

### Settlement Outcomes

Manual execution always records a settlement, including when balances stay
unchanged. Automatic `instant_settlement` stays silent. Spending-limit and scheduled
settlements record an event only when a monetary field
changes, coverage applies, or funding moves to the parent. Advancing a schedule
alone creates no history. An overdue run advances the schedule even when silent
and records at most one settlement across all missed occurrences. History and
accounting changes commit atomically.

Each entry retains the pipe's name and icon, execution cause and time,
and before/after `capacity`, `fed`, `spent`, and `pendingFedAdjustment` values.
Missing legacy pending adjustment is represented as zero in the snapshot without
backfilling the pipe. Snapshots describe direct rule effects before subsequent
tree redistribution, not a reconstruction of current balances.

When a [settlement](accounting.md#d008-rule-execution-and-cap-update) transfers
a nonzero remainder, `parentTransfer` captures the parent's ID, name, icon, and
signed `amountCents`. The amount equals the balance after coverage minus the
funding retained at the updated capacity. Positive amounts increase parent funding
and negative amounts decrease it. The source details show this change separately
from remaining child funding. Both coverage perspectives retain the same transfer
so a donor-only page can display the source outcome. The transfer creates no
additional history entry or financial contribution. Older entries without this
snapshot remain readable without inferring an amount or destination.

For [contingency coverage](accounting.md#d023-settlement-time-contingency-coverage),
the canonical `settlement` belongs to the source and its `settlement_coverage`
counterpart belongs to the donor. Both share the operation ID, cause, and time.
Each carries its own before/after balances and reciprocal `coverage` containing
positive safe-integer cents, the other pipe's ID/presentation, and before/after balances.
Coverage is an aggregate outcome, not subject to the individual transaction-value ceiling.
Source `before` preserves original spending, before coverage. Details show the
remaining funding shortfall using the recorded starting balances and the amount
actually covered, even for historical events. Donor `after` captures increased
tracked spending without settling its rule or changing funding.
Complete operation validation rejects missing or inconsistent counterparts.

[Self-destruct](accounting.md#d022-self-destruct-rules) records a paired
coverage operation only when a donor covers a shortfall. The source's `after`
snapshot shows reduced spending with unchanged funding and pending adjustments.
History presents this as coverage before deletion. Older snapshots that
consolidated spending into funding retain their settlement presentation.
Inheritance itself creates only the ordinary deletion event.

Global history collapses coverage to the source perspective, even on a donor-only
loaded page; donor-scoped history shows the provided-coverage perspective. Partial
pages need no counterpart fetch. Archived history preserves this distinction and
deleted-ancestor visibility. Deletion with history removal removes both entries
without reversing coverage; preservation retains both snapshots.

Settlement entries have no transaction title or value, do not participate in
expense grouping or usage ranking, and cannot be repeated, edited, or deleted
through financial-operation commands. Tapping a row opens read-only details.
Rows use a muted secondary surface, a white border, and a compact icon-led layout.
The cause icon reflects actual execution: a manual gesture or the triggering rule,
not merely the pipe's configured rule. Read-only details label the cause as
“Manually settled”, “Settled on spending limit”, “Scheduled settlement”, or
“Settled before self-destruct” for historical settlements and
compare pre-settlement capacity/spending with the recorded outcome. Signed
balances stay visible; pending external refunds are distinct from external payments.

## Reporting And Usage Ranking

Account-wide monthly reports aggregate stored entries in bounded pages over an
inclusive-start, exclusive-end UTC month. Each entry contributes under the table
above: only logical spending entries count as expenses/refunds, even if their
payer counterpart is on a different page. Reporting never projects a mirror-only
page into another financial contribution, and retained entries do not require a
live pipe to contribute. Unlike loaded-window archive summaries, reports exhaust
the account/month stream before presenting complete totals.

The [monthly report metrics and capture policy](reporting.md#d016-monthly-spending-statistics)
remain unchanged. Event backfills and reader cutover do not restate frozen reports
or fill unavailable historical metrics. Scheduled captures aggregate events;
every continuation checks for an existing capture before doing more work.

Usage ranking collapses loaded entries by operation before applying the existing
[source and tree usage rules](history-cache.md#d019-feed-list-ordering): a source is
the original structural transfer source or logical spender, not a loaded payer
counterpart. Feeds have no source usage; lifecycle entries have no usage. Each
financial operation counts once per involved live root, including feeds and
externally paid operations. Settlements have no usage. Ties use recent operation
order; unused roots retain their catalog order. No missing operation members are
fetched for ranking.

## Responsibilities

The backend owns authorization, eligibility, accounting, and atomic operation
integrity. The client owns labels, operation grouping, and monthly archive
presentation. These responsibilities do not change the existing boiler,
settlement, correction, or captured-report accounting policies.

Lifecycle entries retain pipe presentation and ancestry under the
[archive contract](history-cache.md#d021-pipe-creation-and-archived-history).
Each pipe has at most one creation and one deletion operation. Both retained
snapshots carry the final pipe and parent presentation after deletion; creation
keeps the original occurrence date, while deletion uses the removal date.
Lifecycle entries do not carry monetary values or transaction titles.
Events own lifecycle identity, occurrence dates, and ancestry. Live-pipe refresh
updates their presentation directly. Pipe-deletion jobs decide
archive retention from financial events and allocations and capture final presentation before
physical removal without separate lifecycle storage.
The cursor-retirement gate is owned by
[deletion](deletion.md#d002-pipe-deletion-and-transaction-history).

## Client Grouping

The client collapses loaded entries by exact `operationId` before applying the
[same-title/UTC-month grouping rules](transactions.md#d009-transaction-identity-and-grouping).
Counts represent loaded operations. Lifecycle events, allocations and settlements
remain separate from financial title groups. Grouped amounts follow
that scoped presentation contract, not global reporting contributions.

Clients recognize event types explicitly. Unknown types from newer backends are
ignored by History rows, archives, usage ranking, and device snapshots; they are
never interpreted as expenses or other known operations. Hydration preserves
valid recognized entries when a snapshot also contains unknown types. This is a
client forward-compatibility boundary, not permission for backend financial
commands to accept unknown operations. Pagination follows the
[cursor/completion contract](history-cache.md#d014-event-history-snapshot-cache),
not the number of recognized entries in a page.

A mirror-only page can project the original structural source, target, and value
for display. A payment counterpart projects its logical expense/refund, keeping
that sign even in a payer-only scope. This is a presentation model, not an invented
persisted canonical event or a complete operation suitable for accounting writes.
The operation row key is its `operationId`, whether its canonical entry is loaded
or not. Loaded canonical snapshots take precedence when both perspectives exist;
repeated entry IDs retain the last supplied snapshot rather than adding counts.

Financial display projections contain no legacy action ID. Repeat, edit, and
delete read the complete owned canonical operation before opening their forms
or confirmation. Mirrors cannot be action targets, and incomplete operations
fail without writes. Edits and deletion use event snapshots for accounting,
not transaction mirrors. Creation/repeat and boiler submissions use the
same accounting policies without returning a transaction identity. Boiler
commands signal whether history changed. A current-only correction invalidates
history only when it triggers automatic allocations. Correction history opens directly by canonical operation
ID without resolving an action target. Rendering and expansion perform no
action-resolution queries.

## Retrieval

`events:latest` returns at most 30 stored entries for the account or one exact
`pipeId`, ordered by occurrence date descending and then storage creation order.
It does not expand operations, collapse mirrors, group titles, or build archives;
the client may display fewer rows after grouping. A cutoff can split an operation.

Unfiltered selected-pipe Latest reads one indexed window per unique scoped pipe,
including retained deleted descendants, with bounded request concurrency. The
client merges those windows and keeps the newest 30 stored entries overall before
grouping; it does not scan unrelated account history to fill a sparse subtree.
The mounted loader reuses deletion metadata across selections, invalidating it on
account changes, pipe catalog changes, local mutations, or explicit refresh.

`events:list` pages the same global or single-pipe indexed stream, with inclusive
date bounds and a page size of 1–100 (default 30). The optional `allocations`
filter restricts the page to both kinds (`all`), `manual` or `automatic`.
Omitting it includes all activity. Text matching is case-insensitive
against financial titles, retained lifecycle or settlement names, and either
endpoint name or description for allocations. Matching stays within the stored
page. Empty matching pages can have a continuation
cursor; clients must use `isDone`, not the number of returned entries, to stop.

Both queries return required event/operation IDs and `createdAt` for stable
client ordering at tied occurrence dates, but omit database metadata and account
ownership fields. Entries are independent read snapshots: a page does not resolve
mirrors or require live pipes. Lifecycle presentation is the retained snapshot;
the client uses its live pipe catalog for current presentation. A single-pipe
query selects that pipe's own perspectives, not its target roles or descendants.
Client scope expansion and preserved lifecycle ancestry own descendant/archive
matching; callers can page separate pipe streams without an unbounded backend
fan-out. Financial responses also include optional `editedAt` from the latest
owned operation-linked correction to preserve the `Edited` history control.
This metadata lookup is bounded to the loaded page and reused per operation;
it neither adds members nor resolves missing mirrors.

## Monthly Event Archives

Deleted-pipe entries form client archives keyed by pipe identity and UTC month,
not one lifetime archive positioned in its newest transaction month. Each loaded
entry belongs to its own occurrence month, including creation and deletion;
lifecycle entries remain non-accounting rows inside their archive. Retained
deletion snapshots supply final presentation and root-to-parent ancestry even
when the financial date window excludes the deletion itself.

`events:deletedPipes` pages that account's retained deletion catalog independently
of financial filters, using a type index and the same 1–100 page bounds. Catalog
records supply metadata, not extra visible rows. An archive matches its own pipe
or any preserved ancestor; ancestry does not become a monetary role. Shared
operations can appear in multiple deleted-pipe archives and in ordinary history
for surviving own-pipe perspectives. Those overlapping archive totals are not
global totals.

Archive counts and date bounds include matching financial operations, allocation
movements and settlements once per pipe. Automatic movements retain their
grouping inside each archive. Any of these can expand an archive. Spent is net
logical expense spending, including payer-visible expenses/refunds with their
logical sign. Feeds, transfers, allocations, settlements and lifecycle entries
contribute zero.
Title grouping remains inside each archive under the client grouping contract.

Archives use only the entries already returned by the main history loader.
Latest groups only its 30 stored entries; missing operation or archive members
outside that window are not fetched. History groups all currently loaded entries,
and its normal load-more operation grows those groups. Expanding a group or
archive reveals loaded members without another financial query.

Counts, Spent, and date bounds describe loaded matching members, not the complete
pipe/month history. No separate archive reader, pagination, or full-summary scan
is needed. Deletion-catalog reads supply identity and ancestry metadata only.

## Correction Ownership

Every persisted correction requires the exact canonical `operationId`; legacy
transaction-ID linkage is not accepted. Previous/current snapshots and edit
timestamps are retained independently of financial representation changes.
Edits write the correction atomically with the operation snapshot. Reads and
edit metadata follow the operation-owned contracts in [Retrieval](#retrieval),
validating ownership and complete financial identity. Deleting an operation
removes its corrections afterward in bounded scheduled batches.

Unexplained broken operation links require review, not identity inference from
equal titles, values, or dates. Confirmed obsolete correction deletion remains
a separately approved data operation.

## Deployment Compatibility

The [old-app retirement inventory](../old-app-retirement.md) describes the
inspected pre-retirement baseline, not the supported runtime or a runnable
migration plan.

Clients older than `0.5.0` are unsupported. Do not redeploy binaries that require
legacy financial/lifecycle tables or transaction-ID correction contracts.
A code rollback does not restore purged data. Restoring retired data requires
an explicitly approved recovery plan using a pre-purge backup, never inferred
identities or replayed accounting. [Deletion-job compatibility](deletion.md#d002-pipe-deletion-and-transaction-history)
preserves completed-job retry safety. Subsequent
data changes follow the [manual migration workflow](../backend.md#deployment-and-manual-migrations),
without replaying accounting or restating frozen reports.
