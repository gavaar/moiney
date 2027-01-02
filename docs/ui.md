# UI Contracts

Read before designing, creating, or updating any UI element. The
input dispatcher's detailed public contract is in [Input](input.md). Apply the
global [code-quality guide](engineering-principles.md) to interface and ownership
decisions.

## UI Element Spacing

- Choose spacing by purpose. Zero is valid, two logical units suit compact
  details, and multiples of four are the default for larger spaces. Reuse
  equivalent gaps and give distinct groups more separation than related items.
- Set vertical and horizontal padding independently. For a dense row, start
  with zero extra vertical padding when its existing minimum height already
  gives the content room. When the content needs more clearance, try two units
  per side before moving to four. Choose horizontal padding for alignment and
  readability.
- Give each space one owner. Use component padding for space between content and
  its edge. Let the parent set spacing between siblings through `gap`, or through
  margins where the layout requires them. Use one of those for each sibling gap.
- Check the finished height using the text line height or icon size, top and
  bottom padding, borders, and any minimum height. Then check several stacked
  rows with their gaps, since small additions repeat. Preserve accessible hit
  areas and let elements grow as text wraps or scales.

## Ownership

- Routes compose parameters, providers, and navigation. Feature screens own
  queries, mutations, application state, and backend-data normalization.
- `src/components/ui/` primitives are independent of feature contexts and
  generated Convex types.
- Direct generated Convex hooks are appropriate for simple feature operations.
  Add a feature-owned hook or adapter only when it hides normalization,
  orchestration, or reusable policy.

## Adaptive Content Sizing

- `tailwind.config.js` owns the shared sizing tokens; its breakpoint and
  `useLayoutMode` share `src/lib/styles/layout.js`. Compact is the default;
  `expanded` starts at 1024 logical pixels of available window width on web and
  native, independently of device type or pixel density.
- `max-w-screen-content` caps authenticated content at 64rem on web and 1024
  logical units on native. `AuthenticatedShell` centers the composition and
  constrains its content navigator, so tab screens, Settings, and report details
  share the same bound.
  This cap covers content, excluding the sidebar.
- Login and signup share `AuthScreenLayout` and `max-w-auth-content`: 28rem on
  web, 448 logical units on native. Native equivalents deliberately use 16
  logical units per web rem rather than NativeWind's native rem default.
- Width constraints shrink with the available window declaratively; do not key
  or replace navigators, providers, or feature trees on resize. Screens retain
  safe-area and scroll ownership, including virtualized feeds. Modal width is
  independently owned by `ModalShell`.

## Adaptive Navigation

- `AuthenticatedShell` surrounds the authenticated stack, including Settings and
  report details. Expanded layout has an icon-and-label sidebar with navigation
  at the top and the Add action at the bottom; compact layout keeps the bottom tabs.
  `src/components/features/app/navigation.ts` owns the shared destinations. Add
  opens creation rather than navigating to a destination.
- Keep the stack, tabs, screen providers, and `CreationFlowProvider` mounted
  across layout changes. Only chrome changes presentation; creation mode, form
  pages, active and hidden drafts, and subscriptions retain their existing owner.
  Settings and report routes continue to own their Back actions.
- Navigation exposes the current destination and visible keyboard focus. The
  sidebar scrolls independently in short windows without wrapping screen feeds.
- Authenticated header titles, the Pipes tab, and the sidebar Pipes link share
  one action: switch to `/pipes` from another screen without clearing selection;
  on `/pipes`, clear the selected hierarchy without changing Bar/Tree mode.
  Report details count as another screen, including `/pipes/current`. Explicit
  pipe deep links retain their separate ancestor-selection and Bar-view behavior.
- Web pipe selections have router-owned history entries and retain `pipeId` in
  the URL. Back traverses structural ancestors, including after a direct deep
  link, tree jump, or breadcrumb selection; a selected feed returns to the feed
  list, where ordinary browser Back resumes. Entries retain the Pipes screen's
  identity so drafts and view state do not remount. Native selection and hardware
  Back retain their state-based behavior. Platform differences live in paired
  `.ts` / `.web.ts` adapters, not feature controls.
- `PipeSelectionStateProvider` owns the selected path and selection actions in the
  authenticated shell without catalog queries. Resolving the selected pipe/name
  and reconciling removed IDs remain inside Pipes. Navigation clears shared
  selection directly; only returning the inactive Pipes stack to its index uses
  a screen-owned callback.
- `AppScreenHeader` owns the shortcut while `ScreenHeader` accepts presentation
  and a title action. Expanded titles are larger; version/update, Back, and
  right-side controls remain separate targets.

## Shared Primitives

- Lists own inter-item spacing through their content container's `gap`, rather
  than item margins, unless the layout cannot express the spacing with `gap`
  (such as connected trees below).
  Modal, collapsible, autocomplete, and icon choices share `OptionList`'s default
  row gap; grids use the same gap between columns. Variants retain their content
  layout and control padding for usable tap targets, not per-item spacing margins.
- Application code uses `src/components/ui/Input/Input.tsx`, not its variant
  components directly. Preserve the dispatcher contract unless an approved
  refactor replaces it.
- `Popover` uses a native modal and scrolls its content by default. A virtualized
  list inside a popover owns scrolling and sets `scrollable={false}` on the popover.
  Input choices share the virtualized
  `OptionList` and accessible `OptionRow` primitives; input variants own their
  selection policy and content. `OptionRow` owns standard selected-row
  presentation. Select keeps its modal picker. Collapsible-select overlays its
  anchor in the same native window, while
  text-select uses `AnchoredOptionList` to keep the anchor interactive and bound
  scrolling above or below it around the keyboard. Anchored lists require an
  `OptionListHost` outside clipping containers in the same native window; the app
  root and `ModalShell` provide separate hosts. Do not open a second native modal
  for autocomplete suggestions.
- `Form` sizes to its active page, shrinks when constrained, and owns overflow
  scrolling. It owns page navigation; `navigationStart` is an initial page key
  read on mount, not a controlled selection. Headers use presentation config
  (title, optional icon, accessibility label, and badge); features own domain
  wording and formatting. Actions remain caller-rendered.
- Modal backdrop taps and system Back/Escape first let a hosted overlay consume
  dismissal; expanded collapsible-select behavior is defined in [Input](input.md).
  Browser Back on web requests dismissal of the top modal or popover before
  traversing pipe or route history. A blocked save or discard confirmation still
  consumes that Back action without changing the selected pipe.
  Otherwise, backdrop taps request modal dismissal. All pipe creation/editing entry
  points and the plus creation modal confirm discarding unsaved changes before dismissal, including
  system Back; plus-modal dismissal checks all drafts, including hidden modes, and is
  blocked while any form is saving. Mode and step navigation preserve drafts
  without confirmation; successful submission closes directly. Displaying a
  validation error alone does not make a draft dirty. Modal content has
  no control whose sole purpose is dismissing the modal; domain actions and inline
  warning dismissal remain allowed.
- Stacked modals must agree on paint, pointer-input, and focus/Escape order. A
  confirmation above an editor blocks interaction with the editor; cancelling
  returns focus without resetting its active or hidden drafts. On web, hidden
  shells do not retain portals that could later paint below a newer modal.
- `ModalShell` bottom-anchors content 20% above the viewport bottom and permits
  upward growth no farther than 10% from the top. Safe-area bounds and a 24px
  keyboard gap can further constrain this region. Content hugs its height;
  keyboard overlap reduces the available region. Accessories sit below the
  content in that same region. Content owns overflow scrolling; do not wrap forms
  or virtualized lists in another shell-level ScrollView.
- Mandatory [app updates](app-updates.md) use a screen-level gate, not a modal.
- Bar-view pipe list minimization is an account-scoped, device-local display preference.
  It survives sign-out and app restarts, is not synchronized through Convex,
  and removes saved IDs only after a complete pipe catalog load.

## Pipe Trees

Pipe pickers, History filters, deletion previews, and full-tree navigation share
the virtualized `TreeList`. The pipe feature builds relevant trees from the catalog
and caller-owned eligible IDs, retaining necessary ancestors and supplied sibling
ranking without changing eligibility. An explicit subtree scope omits outside
ancestors; otherwise ancestry reaches the actual roots. Ineligible terminal
branches disappear. Roots are unindented and semibold; descendants use `TreeBranch`
connectors. Screen-specific financial content and special options remain supported.
Connectors run continuously from expanded parents through their displayed children,
ending at the last sibling and never joining separate roots. Connected rows,
including expanded History groups and archives, keep spacing inside their cells
so variable-height content does not break the lines.

In pickers, structural-only parents are muted and their row toggles expansion.
Selectable rows select only that ID; a separate chevron toggles their descendants.
Tree rows share one minimum touch height regardless of selection eligibility or
children. Selection and disclosure controls fill that height; disclosure padding
must not make parent rows taller than leaves.
Multi-selected names use primary text without a selection background. Single
selection retains the standard neutral background. Navigation rows still navigate;
read-only preview rows do not become selectable or muted merely because they are
not pickers. Collapsing a deletion preview never changes its exhaustive deletion
scope, count, or warning.

Trees initially expand every relevant branch. Up/down chevrons animate by rotation.
Collapsed branches retain selected descendants and expose their selected count.
Collapse state is independent per surface and lives with its containing screen or
input, surviving picker reopen and Bar/Tree switches but not owner unmount. It is
not the persisted Bar-view minimization preference above.

## Pipe Forms

All creation entry points share one type-driven form. General creation offers
Transaction and Pipe modes, not a separate root form. Pipe choices are grouped as
Feeds (Basic feed, Boiler) and Inner pipes (Manual, Instant, Overflow, Timed,
Self-destruct). These choices combine existing source type and settlement rule;
they do not introduce another persisted pipe type. An inner pipe can be an
intermediate parent or a childless drain.

Creation requires an explicit choice. The plus creation modal starts its type
picker collapsed; Add new pipe from the feeds list and Add child pipe start it open,
including after clearing the form. Contextual Add child shows feeds disabled,
preselects a changeable owner, and retains that restriction after owner changes.
Without a feed, inner choices are disabled and their section explains why. Root
creation has one page; inner forms have type, rule explanation, owner, icon, name,
priority, capacity, and funding mode on the first page, with behavior-specific settings,
contingency, and description on the second. Selection collapses
the picker without advancing. Existing inner editors start on the second page; rule
shortcuts start on the collapsed type overview with a read-only owner and no feed
choices. Parents and roots have details-only editors. All inner pipes, including
parents, can edit priority and [funding mode](domain/accounting.md#funding-mode)
independently of settlement. Roots have neither control. When enabling or editing
automatic funding would move money, a non-blocking preview shows the estimated
change near Submit. It uses the proposed settings and current catalog balances.
For loans the funding control explains manual borrowing and the risk of
automatically drawing credit again after repayment.

Mode, step, and type changes preserve session drafts; only the active type is
validated and submitted. Explicit local edits, including inactive type options,
survive live updates; untouched fields follow live data. Submit requires a
persistable active change when editing, while dismissal protects raw and inactive
draft edits too. Run now cannot discard those drafts; when the active type has
nothing to save, guidance directs the user to the edited type or Reset changes.
Restored contingency must be eligible under the current owner; owner changes clear
an invalid donor with an explanation. Creating the first child adds a third page
for non-dismissible warnings about [how becoming a parent affects balances](domain/accounting.md#d012-pay-by-transfer-liquidity-and-logical-spending),
settlement, funding mode, available actions, and any lost contingency coverage.
Its “I understand” checkbox must be checked before submitting
from any page. Acknowledgement survives step/mode navigation and unrelated edits,
but resets when the owner or warnings change, on Clear, and on reopening. Owners
with children, root creation, and editing do not show this warning page.
New pipe drafts default to the selected type's icon until the user chooses a
custom icon. Type changes preserve custom selections and existing pipes' saved
icons; clearing the creation form restores automatic defaults.

## Manual Funding Allocation

Pipe options opens [Allocate funding](domain/accounting.md#manual-allocation)
within the selected tree. A root starts as the source. An inner pipe starts as
the destination. Manual funding preselects its owner as the source and automatic
funding leaves the source empty. Users can swap even with one endpoint empty.

The preview shows each endpoint's own funding, its target or borrowing limit
before and after the move, and the subtree total when it differs from own funding.
It explains how much capacity moves or that only funding moves, including
changes to borrowing limits, conversions between budgets and loans, and
spending above a reduced target. A move leaving all funding and capacity
unchanged cannot be confirmed.
If automatic funding reverses some or all of a repayment, the redistribution
warning shows how much debt will remain.
One acknowledgement covers all warnings about available
funding, capacity and automatic redistribution. Changing the requested move
or its projected consequences resets that acknowledgement. Editing the
optional description leaves it intact. A successful allocation selects and
expands Latest if the pipe where the form opened is still in focus.

Parents also offer [Distribute available funding](domain/accounting.md#one-time-distribution).
The preview shows the parent's available and remaining amounts and each
proposed movement. Confirmation applies that sequence once. A changed plan
requires another review.

## Organization And Naming

Follow the global [folder-structure rules](engineering-principles.md#folder-structure)
for component folders, companion files, nesting, and shared ownership. For
non-component filenames, follow the convention established in that feature.
Do not perform naming-only sweeps unrelated to an approved structural change.

## Verification

Interactive primitives expose meaningful names, roles, and applicable selected,
checked, expanded, and disabled states. Use native accessibility properties and
the web aliases required by the supported React Native Web version; names and
state must describe the actual interaction, including loading-disabled controls.

Test interactions, workflows, accessibility states, and meaningful displayed
results. Appearance-only assertions fixing decorative colors, padding, dimensions,
icon artwork, utility classes, or incidental copy are outside automated test scope.
Text assertions remain appropriate for accessible names, validation, warnings,
entered values, and domain outputs; require exact wording only when it is a contract.
Geometry assertions need a usability or quantitative domain contract, such as
keyboard avoidance, reachable content, or proportional financial amounts—not an
arbitrary pixel value. Keep detailed coverage at its owning seam and only necessary
wiring coverage above it.

The current Vitest component suite uses React Native Web; it verifies exposed web
semantics, not VoiceOver/TalkBack announcements or native focus traversal.
Navigation, keyboard, modal, and platform-sensitive behavior should also use
native-oriented tools where practical; report when that verification is unavailable.

## Theme

- The root layout supplies one semantic dark navigation theme. Nested navigators
  and their transition surfaces inherit it; dark screen content alone does not
  theme the navigator background exposed during native transitions.

Prefer semantic theme tokens from `src/lib/styles/colors.js`, directly for native
color props or through NativeWind utilities. Preserve semantic distinctions even
when tokens currently share a value. Derive opacity from a token where needed;
transparent surfaces and framework-default shadows need not become color tokens.
If an intended color has no close semantic token, ask before creating one rather
than silently adding a literal or choosing a misleading token.
