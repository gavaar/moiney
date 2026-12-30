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

Pipe details use the selected pipe's signed [subtree capacity](accounting.md#pipe-balances-and-subtree-totals)
directly, including any carry-over. A scheduled capacity update affects the target
only once applied. A six-month budget therefore shows its full current capacity
even when the next update adds just one month's funding.

Detail bars show fed, capacity (including zero), nonzero boiler contributions,
and spent on one scale. Only an instant-settlement leaf with zero tracked
spending and no projected coverage hides the spent row.

When a parent has nonzero spending or refunds of its own, its Spent row opens
a breakdown. Each direct child contributes its signed subtree total once.
Subtracting those contributions from the catalog total gives “This pipe”,
including [inherited spending](deletion.md#d002-pipe-deletion-and-transaction-history).
The breakdown uses current tracked amounts even when they cancel to zero.
Monthly transaction totals and possible coverage are excluded.

Boilers show growth in place of a capacity statistic. Other pipes hide the
statistic at zero capacity. Positive capacity shows `capacity - spent` using
tracked spending. The popover compares the two on one signed scale, splitting spent
into the pending external adjustment and `spent - pendingFedAdjustment`.
It also shows the funding balance before settlement as
`fed - spent + (pendingFedAdjustment ?? 0)`, using shortfall wording when negative.
This figure precedes coverage, [transfers to the parent](accounting.md#d008-rule-execution-and-cap-update)
and automatic redistribution.

Negative capacity sets an informational [borrowing limit](accounting.md#funding-mode)
of `-capacity`. Outstanding debt is `max(0, spent - fed)` using the selected
subtree's current balances. Pending adjustments apply only at settlement.
Show the limit minus debt as unused credit, or the amount over the limit when
debt exceeds it. A positive balance leaves the entire limit unused.

Monthly net funding is the amount received minus the amount released across
the selected subtree's boundary. The live UTC month includes the selected pipe,
its descendants and deleted descendants with retained ancestry. Exclude both
sides of a movement within this scope from received and released totals.
Pipe details show the signed net and keep received and released amounts
separate in the breakdown, even when a reversal brings the net to zero.

Use the [signed funding entries](events.md#entry-types-and-financial-meaning)
from the complete live report. Feeds and transfers use their chosen dates.
Allocations use execution time, so a backdated feed can fund a child in a
later month. Allocations before tracking began may be missing in the first
month. Do not infer them from current balances. Frozen monthly summaries do
not store per-pipe funding.

Average daily spending uses net logical spending from the shared live monthly
report, not the settlement-tracked `spent` balance. It includes the selected pipe,
current descendants, and preserved deleted descendants identified by retained
ancestry. UTC month boundaries, day-of-month, and month length agree with that
report; today counts as a full elapsed day. The card remains loading until the
monthly totals and deletion scope are complete, rather than displaying partial
totals as zero. Refunds can make the average negative. The month-end projection
adds remaining days at the unrounded daily average and rounds the final result
to integer cents. The projection compares net spending with signed capacity.
A projection above capacity indicates overspending on a budget or a shortfall
against a repayment target.

The signed difference through today is
`capacity * currentDay / daysInMonth - monthlySpent`. It uses the same complete
live monthly total and inclusive UTC calendar as average daily spending.
Fractional cents are retained until display.

- Positive capacity gives a daily allowance. A negative difference shows the
  number of days until it becomes strictly positive with no further spending,
  or an exhausted allowance if it cannot recover this month.
- Negative capacity gives a daily repayment target. A positive difference means
  ahead of target and a negative one means behind. Progress compares net
  expenses and refunds with the target. It excludes transfers and funding,
  so it cannot establish actual debt repaid.
- Zero capacity shows refunds minus expenses, without repayment or allowance
  guidance.

See [external settlement adjustments](accounting.md#d012-pay-by-transfer-liquidity-and-logical-spending)
for their effect on funding.

### Pipe accounting periods

Parents and leaves with manual, instant or spending-limit settlement use the
UTC calendar month, starting on the creation day if created this month.
Timed and self-destruct leaves use the [tracked balance period](accounting.md#d008-rule-execution-and-cap-update)
through the day before the next settlement or deletion. Editing a deadline
can restart the countdown icon while preserving the accounting period.
Monthly net funding and saved reports always follow calendar months.

Count today in both elapsed and remaining days. From midnight UTC on the
deadline date, remaining days are zero and elapsed days stop at the period
length, even when execution is delayed. A missing start or a period with no
countable days leaves elapsed progress unavailable. A known deadline still
determines remaining days.

The current balance is always `fed - spent`. Pending adjustments affect
settlement and stay out of current spending power. Timed and self-destruct
leaves use `fed` as the period budget and `spent` as period spending.

Calendar periods use the subtree's net logical spending for the month,
including retained deleted descendants. Derive the budget by adding the
month's locally paid net spending to the [settlement balance](accounting.md#d008-rule-execution-and-cap-update)
before coverage or redistribution. Locally paid net spending equals total
net spending minus the signed portion paid or refunded through another tree.
This keeps external payments in spending progress without changing the budget
when their pending adjustments clear. Funding changes still change the budget.
Until the live report is complete, only the current balance is available for
calendar periods.

Daily allowance divides the signed current balance by the remaining days.
A positive result indicates spending money per day and a negative result
indicates repayment per day. Once the period is due, daily guidance stops.

The daily target divides the signed period budget by the full period length.
Accumulated allowance is `budget * elapsedDays / totalDays - periodSpending`.
Changes to funding revise the target for the entire period. Keep fractional
cents through the calculation and round only for display. A known start and
end allow the full accumulated result to remain available while settlement
is overdue.

For a positive budget, a negative accumulated allowance recovers on the
first day the accrued target strictly exceeds spending, assuming no further
activity. If spending already reaches the full budget, the shortfall cannot
recover during this period. Zero and negative budgets accrue no positive
allowance, so time alone cannot close a shortfall.

Average daily net spending divides period spending by elapsed days. Project
that unrounded rate across the full period, counting today once. Round the
final projection to whole cents, with half cents rounded away from zero.
An estimate outside the safe integer range leaves the average available.
Once the deadline arrives, the projection equals actual period spending.

## D016: Monthly Spending Statistics

Status: Implemented

At 05:00 UTC on each month's first day, the daily accounting workflow captures
a frozen summary for each account that exists at that cutoff. The report covers
the previous UTC calendar month, with inclusive start and exclusive end.
Users without qualifying activity receive zero-valued rows so retries cannot
change an originally empty snapshot.

Each account's report must be saved before its scheduled settlements or
self-destructs run. Finishing the user scan alone does not establish completion.
A saved report allows that account to proceed independently. Later daily runs
retry a missing report for the previous month before processing due rules.
Standalone report captures do not trigger rules.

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
