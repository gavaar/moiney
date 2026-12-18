# Reporting

Canonical reporting contracts. See the [decision index and status meanings](../domain-decisions.md#status-meanings),
[accounting](accounting.md), and [transaction identity and edits](transactions.md).

## D008: Presentation Statistics

Status: Implemented

An eligible selected contingency donor appears on full liquidity bars, not
minimized tiles. The "Possible coverage" statistic uses current balances and the
[D023 coverage policy](accounting.md#d023-settlement-time-contingency-coverage),
including zero coverage. It estimates a settlement now, not reserved funding or
a guaranteed scheduled share; changing balances and competing settlements can
reduce actual coverage. Coverage previews are hidden while any member of the
accounting tree is frozen for deletion, because settlement is unavailable.
The donor's "Possible coverage provided" statistic estimates the total if all
eligible pipes selecting it settled now against its one shared funding pool,
not the sum of independent source estimates. It follows the same zero-value,
freeze, and non-reservation semantics.
Full liquidity bars and the detail spent row draw this donor estimate as a
separate muted-warning segment alongside actual spending, keeping the normal
spending colors. Their numeric spending label shows `spent + possible coverage`;
this is a projection, not an accounting write. Minimized tiles remain actual-only.

[D008 execution](accounting.md#d008-rule-execution-and-cap-update) owns rule
settlement; this section owns derived pipe-detail statistics.

`expected` shows the monthly spending target from the next rule configuration.
A leaf uses `capUpdateValue`, falling back to current `capacity`. Daily, monthly,
and yearly cron values normalize to monthly integer cents using the current
month and cron interval, rounding fractional cents to the nearest cent. A pipe
with children sums its descendant leaves' normalized targets. This does not
calculate post-rule capacity or include prior cycle leftover fed.

Pipe detail bars show fed, expected when nonzero, contributed principal for
boilers when nonzero, and spent unless the rule settles instantly. Operational
capacity is not shown as a bar. The non-boiler "Remaining expected" statistic
is `expected - spent`: it compares the monthly target to spending tracked since
the last settlement, not to available liquidity or historical carry-over
capacity. Its popover compares expected and spent on one signed scale, splitting
spent into net pending external adjustment and `spent - pendingFedAdjustment`,
not historical gross transaction categories. It also shows funding left as
`fed - spent + (pendingFedAdjustment ?? 0)`, using shortfall wording when negative.
This is the current settlement baseline before any contingency coverage or
scheduled redistribution, not current-cycle liquidity. Pipes without a cap update
still use current capacity as their expected fallback. Boilers omit this statistic under the
[boiler exception](accounting.md#d015-boiler-feed-pipes).

Average daily spending uses net logical spending from the shared live monthly
report, not the settlement-tracked `spent` balance. It includes the selected pipe,
current descendants, and preserved deleted descendants identified by retained
ancestry. UTC month boundaries, day-of-month, and month length agree with that
report; today counts as a full elapsed day. The card remains loading until the
monthly totals and deletion scope are complete, rather than displaying partial
totals as zero. Refunds can make the average negative. The month-end projection
adds remaining days at the unrounded daily average and rounds the final result
to integer cents. It compares against the same `expected` as the bars: at or
below is primary-dark; strictly above is error-dark with an above-goal warning.
The detail quantifies the projected overage in error or the unused expected
amount in primary, including zero leftover when exactly on target.
This is a spending-pace comparison, not available funding.

Accumulated spendable value through today is
`expected / daysInMonth * currentDay - monthlySpent`, using the same complete
live monthly total and inclusive UTC calendar as average daily spending, not the
settlement-tracked balance. It remains loading until that total is ready. Details
show the monthly target, daily allowance, allowance accrued through today, net
monthly spending, and remaining accumulated allowance. Calculations are rounded
only at the integer-cent formatting boundary. If negative and daily expected is
positive, detail states how many whole days the precise value needs to become
strictly positive, assuming no further spending. If that exceeds days remaining in the month, or daily expected cannot
increase it, detail advises against further spending from that pipe this month.
The separate L2S and external settlement presentation is defined by
[D012](accounting.md#d012-pay-by-transfer-liquidity-and-logical-spending).

## D016: Monthly Spending Statistics

Status: Implemented

At 05:00 UTC on each month's first day, a bounded scheduled job captures one
frozen summary per user for the previous UTC calendar month, with inclusive
start and exclusive end. Users without qualifying activity receive zero-valued
rows so retries cannot change an originally empty snapshot.
Statistics starts with a live, unsaved report for the current UTC month, followed
by captured months. The Pipes root bar view also displays this live card by
default; an account-scoped, device-local Settings checkbox can hide it from Pipes
without affecting Statistics. The preference survives sign-out and app restarts
and does not synchronize across devices. Live and captured reports use the same
spending summary calculation. The [event reporting contract](events.md#reporting-and-usage-ranking)
preserves these metrics during reader cutover. Live Volume and Produced reflect current root balances;
captured values reflect balances at capture time. At 00:00 UTC the live report
switches months; the closed month appears in Statistics only after capture.
The live report subscription remains mounted above the tabs so navigation among
Pipes, History, and the full live report does not restart pagination. It remains
reactive to relevant event and pipe changes while the signed-in tabs are
mounted, including when another tab is visible.

Negative expenses contribute their absolute value to gross spending; positive
expenses contribute to refunds. Pay-by-transfer counts once through its logical
expense identity. Feeds and transfers do not contribute to expenditure. Feeds,
which have only a `to` role, contribute their value to total income; transfers do
not. Summaries store total income, gross spending, refunds, spending and refund
transaction counts, and the largest spending transaction in integer cents.
Total outcome is gross spending minus refunds. Averages and comparisons are
derived when read, not persisted.
Summary cards emphasize Net change: income minus (gross spending minus refunds).
Their separate Income, Outcome, and Refunds figures show income, gross spending,
and refunds respectively. Missing legacy income makes income and net change
unavailable, not zero. Positive net change uses muted primary, negative uses muted
error, and zero is neutral.
New reports also freeze the titles and amounts of the three largest individual
expenses (ties count as separate transactions). Older reports without titles
retain their amount-only ranking. The live and captured cards and details show
the most repeated expense title in the UTC month, counting refunds as occurrences and
subtracting them from that title's total spent. Titles use the canonical
trimmed lowercase identity across pipes; at least two occurrences are needed.
Count wins ties, then net spending, then title. A month with no repeats shows
none; older captures without this metric show it as unavailable. Older captures
without second and third expense values show only the largest amount.

Both live and captured reports rank up to three biggest offenders account-wide:
existing non-root leaves whose monthly net logical-source expense exceeds their
expenditure ceiling `max(capacity, 0)` in cents. Negative capacity represents
debt, not extra overspending; a debt pipe uses a zero ceiling. Net expense
includes refunds, counts a pay-by-transfer expense once against its `from` pipe
(not `paidFrom`), and excludes feeds and
transfers. The excess is net expense minus that ceiling at calculation time;
`capUpdateValue` and cron normalization do not set this ceiling. Rank by excess,
then net expense, then name and pipe ID. The summary card shows the first entry;
detail shows up to three with net expense, capacity, and excess. Cards and detail
show the current pipe icon only while that pipe still exists. When no leaf
exceeds its ceiling, report no offenders. Deleted leaves cannot rank at capture;
the capture freezes offender names, amounts, and ranks. Historical snapshots
without offender data retain an unavailable ranking rather than being rebuilt.

Live and captured reports count each root once using its
[subtree totals](accounting.md#pipe-balances-and-subtree-totals). Volume sums
`fed - spent + (pendingFedAdjustment ?? 0)`. Produced uses the same calculation
with `contributedFed ?? fed` as the funding amount, preserving each boiler's
own contributed principal. The signed adjustment prevents counting an external
payment or refund twice because it already changed the paying or receiving
tree's funding.

Snapshots freeze both values at capture time. Volume, Produced and total income
remain optional on older rows because missing historical values cannot be
reconstructed reliably.

The first successful capture is immutable. Subsequent transaction creation,
editing, movement, or deletion does not restate a captured month. User and event
traversal is paginated; `(userId, periodStart)` is the logical identity providing
retry idempotency. Each event capture continuation stops if another capture
chain has already frozen that month. Transaction-backed capture handlers may
retire only after their scheduled work drains; the event handler never accepts
transaction-stream cursors or accumulators.

Authenticated users can read their newest 24 summaries and open an exact owned
month. Reports derive net spending as gross spending minus refunds. Average
spending divides gross spending by spending transaction count, rounds to the
nearest integer cent, and is zero when there are no spending transactions.
