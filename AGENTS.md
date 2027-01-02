# Moiney - Financial Companion App

## Start Here

Expo/React Native, Expo Router, NativeWind, Convex, strict TypeScript, Bun, and
Vitest. `package.json` owns dependency versions and available scripts.

Read the guides listed for your task before starting the relevant work. Follow
cross-links when the task touches their contracts.
Repository instructions, installed dependency versions, and existing project
architecture override generic skill examples. Adapt package-manager commands to
the scripts in `package.json`.

| Task | Read |
| --- | --- |
| Production behavior change or bug fix | `.agents/skills/tdd/SKILL.md` |
| Handwritten code changes, architecture, or performance | `docs/engineering-principles.md` |
| Convex functions or persisted schema | `docs/backend.md` and the relevant Convex skill |
| Money, allocation, rules, scheduling, boiler balances | `docs/domain/accounting.md` |
| Transaction creation, editing, grouping, or eligibility | `docs/domain/transactions.md` |
| Pipe deletion, freezes, or deletion reconciliation | `docs/domain/deletion.md` |
| Authentication, sessions, or recovery | `docs/domain/auth.md` |
| Transaction caching, history loading, or usage ranking | `docs/domain/history-cache.md` |
| Pipe statistics or monthly summaries | `docs/domain/reporting.md` |
| Designing, creating, or updating any UI element, including shared primitives, feature UI, and visual-only changes | [UI Contracts](docs/ui.md), including [UI Element Spacing](docs/ui.md#ui-element-spacing) |
| Input dispatcher or variant changes | `docs/input.md` |
| Test design, seam selection, or local verification | `docs/agents/reference-map.md` and `docs/agents/testing.md` |
| Decision status or finding a domain contract | `docs/domain-decisions.md` |

Load the relevant project skill for Convex, Expo, routing, migrations, auth, or
performance work. Skills live under `.agents/skills/`.

## Commands

- `bun start` / `bun run dev`: Expo; `bun run ios`, `bun run android`, `bun run web`: platform launch.
- `bun run convex:dev`: backend development; `bun run convex:deploy`: verify then deploy.
- `bun run test`: Vitest suite; do not use `bun test`.
- `bun run lint`: ESLint; `bun run typecheck`: TypeScript; `bun run verify`: lint, tests, and type checking.
- `bun run verify-slim`: change-aware local/AI checks; full `verify` remains the PR and deployment gate.

## Change Safety

- Keep changes scoped; do not install packages without explicit user approval.
- For behavior changes, use a failing test before implementation; follow the TDD skill for scope and procedure.
- Documentation, comments, formatting, and visual-only changes need no Red-Green cycle or source-structure tests; use the same change-aware completion checks below.
- Record the task-start commit before editing. Run focused tests, then `bun run verify-slim --base <task-start-sha>` before local/AI completion; follow `docs/agents/testing.md` for selection, fallbacks, and full verification.
- Add compatibility paths only for persisted data, shipped behavior, or external consumers, not hypothetical needs.
- Pending and in-progress decisions are not shipped guarantees; check the relevant guide's status.

## Pull Requests

When creating a PR, append a short, copy-pastable Markdown block to the end of
the PR body. Keep the code fence, replace the placeholders with actual changes,
and use `- None` for an empty section.

```markdown
<Summarize the PR in one sentence.>

## Changes
- <Describe each user-facing change, such as a visual update, feature, or fix.>

## Tech changes
- <Describe each technical change, such as a dependency update or refactor.>
```

## Architecture

- `src/app/` contains thin routes: composition, parameters, navigation only. Keep tests, helpers, types, and feature components outside it; Router bundles matching source files as routes.
- `src/components/features/` owns feature UI/state; `src/components/ui/` owns presentation primitives independent of features and generated Convex types.
- `src/lib/` owns cross-feature infrastructure; root `domain/` owns framework-independent calculations; `convex/` owns backend I/O and orchestration.
- Never manually edit `convex/_generated/`.
- Normalize backend data at feature boundaries; avoid casts scattered through rendering.
- Feature code may call generated Convex hooks directly for simple operations. Add a feature-owned hook or adapter only when it hides normalization, orchestration, or reusable policy.
- Keep pure calculations separate from React state and database orchestration.
- Prefer modules that hide invariants, not pass-through wrappers; split by responsibility and state ownership, not line count.
- Keep contexts narrow, scoped to consumers, and fail loudly outside providers. Make ownership clear rather than adding generic dumping grounds.
- Existing boundary violations are not approved patterns; do not deepen them.

## Security And Accounting

- Never expose credentials, password hashes, tokens, or full account/session documents publicly.
- Authentication and resource authorization are separate checks; validate ownership before any writes.
- Backend APIs enforce semantic bounds, pipe topology, and transaction eligibility, not just client checks.
- Money is persisted and calculated as whole integer cents; do not introduce another representation or convert cents back to major-unit decimals.
- Accounting mutations need conservation, negative-value, and boundary tests.
- Transaction involvement includes `from`, `to`, and `paidFrom`.
- Scheduling uses an explicit clock in pure code and idempotent execution boundaries.
- Bound backend reads and writes. Add persisted fields, indexes, statuses, phases, or API result fields only for an identified current consumer or enforced invariant.

## UI And Performance

- Measure before optimizing and remeasure afterward; fix ownership, subscription scope, and virtualization before adding memoization.
- Virtualize collections that can grow materially; scope subscriptions and listeners to focus when hidden tabs should be inactive.
- Do not add state libraries, caches, or memoization without a demonstrated bottleneck.
- Test platform-sensitive navigation, keyboard, modals, and accessibility with native-oriented tools where practical.

## Documentation Discipline

- Update the canonical guide only for a durable invariant, public contract, compatibility constraint, or meaningful architectural decision. Edit existing text in place and remove what it supersedes.
- Do not append implementation summaries, completed-task notes, or rollout progress. Completed migration history belongs in Git unless it still constrains supported data or operations.
- Keep one authoritative home per detailed rule; link rather than duplicate. Code owns implementation details, tests demonstrate behavior, and docs explain constraints and non-obvious reasons.
- Add a discovery link for new guides, not a global instruction entry. Keep this startup guide around 80-120 lines; move task-specific detail to references rather than removing safeguards.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
