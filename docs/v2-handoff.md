# Resume WealthTrack v2

WealthTrack v2 adds monthly budget planning, a statement review API and owner-specific planning scenarios to the existing balance tracker. All three can be exercised from this checkout with invented data.

## Find the contract and its tests

| Area | Behavior to preserve | Where to start |
| --- | --- | --- |
| Budget and calendar | Both use `GET /api/v1/budget/months/YYYY-MM`. Moving one occurrence changes its date while preserving its original scheduled-month ID. | [Budget contract](budget-contract.md) · [Calculation](../server/src/calc/budget.ts) · [API tests](../server/src/__tests__/budget.test.ts) |
| Statements and actuals API | Preview an N26 or Trade Republic CSV, then apply decisions with its revision and fingerprint. Reimport preserves classifications. Unknown actuals stay null. Activity feeds do not establish account balances. | [Review contract](review-contract.md) · [Statement matching](../server/src/calc/statementReview.ts) · [Synthetic booking tests](../server/src/__tests__/review.test.ts) |
| Planning scenario | Preview uses recorded opening balances, the effective budget and explicit assumptions. Transfers move value between owners. The household includes the unassigned pool. Saving assumptions leaves recorded balances intact. | [Scenario contract](planning-scenario.md) · [Calculation](../server/src/calc/planning.ts) · [Scenario tests](../server/src/calc/planning.test.ts) |

The [API routes](../server/src/routes) validate requests against the [server models](../server/src/models). Trace changes affecting the UI through the [Vue pages](../web/src/pages) and the [browser tests](../web/e2e). The YAML database stores the optional `budget`, `review` and `planning` sections. The CSV holds balance and income observations.

## How household data fits together

Keep one writer process per household directory. The [storage layer](../server/src/storage/index.ts) serializes writes within that process. A read that needs both files takes one snapshot. A paired write validates the result and journals the two files for crash recovery. This suits a household running one instance. Multiple processes writing the same directory would need coordination beyond that lock.

| Question | Source of truth | How the app uses it |
| --- | --- | --- |
| What did I record? | CSV observations keyed by asset ID and month, in euros | [ObservationIndex](../server/src/calc/observations.ts) groups observations by asset. For duplicate months the latest update wins, with input order breaking ties. A blank entry stays distinct from a recorded zero. |
| What do we own or owe? | People, categories and assets joined by stable IDs | The [summary](../server/src/calc/summary.ts) carries the last known balance forward. A cash inflow contributes only in its recorded month. Visibility dates govern entry prompts. Wealth and projection inclusion are separate decisions. |
| What are we planning? | Rules, revisions, exceptions and one-offs in integer cents | The [budget calculation](../server/src/calc/budget.ts) expands scheduled occurrences. A weekly rule has one editable `plan_id` per scheduled month and one occurrence ID per payment. Moving a payment keeps its original identity. |
| What have we set aside? | A pocket has an allocation target and signed, dated movements in cents | Targets reduce the amount left to allocate. Movements determine the pocket balance. Neither operation creates an asset observation. |
| What could change? | Growth settings and optional household scenario assumptions | [Projections](../server/src/routes/projections.ts) compare growth rates. [What if?](planning-scenario.md) models monthly payments and balances separately. Saving assumptions leaves the plan and observations alone. |

The browser and server share [TypeScript contracts](../contracts) for each view. [Runtime validation](../server/src/models/validation.ts) remains on the server. Keep [schedule edits](../server/src/shared/budgetSchedule.ts) independent of browser and storage APIs so the same logic works in a form draft and in a month copy.

- **Home** requests `GET /api/v1/summary?as_of=YYYY-MM` for past months. The date anchors the chart, net worth, assets, debts and balance coverage. A snapshot ends at that month or today, whichever comes first, even with `planned=true`. Future budgets keep the current balance date visible.
- **Plan and Calendar** request `?include=state` for the month and its editable revision together. **Home** requests `?include=overview` for a bounded summary. [Copy and clear](../server/src/calc/budgetActions.ts) use the same calculation in preview and apply. Only apply writes.
- **Balances** gets the selected month, last recorded value and six prior months from `GET /api/v1/data-points/months/YYYY-MM`. **Household** adds `?include=household` for editable asset definitions and eleven prior months. Both use the same [balance window](../server/src/calc/balanceMonth.ts). Household cards also show the monthly plan for linked items. [Income and debt links](budget-contract.md#household-income-and-debt) connect a monthly rule to a stable asset ID. A recorded income amount replaces that month’s expectation. A debt payment leaves the outstanding balance unchanged. A gap in a sparkline means there is no entry in that month. An item that is closed or archived in the selected month also carries a `span` from its first to its last recorded month, up to the selected month, and its card charts that instead.
- **Insights** derives its charts from one [filtered summary](../web/src/composables/useInsights.ts) per selection. **Projections** requests `?scenario=all` for the history, comparable forecasts and inclusion controls together. Late responses must leave the latest selection intact.
- **Household backup** checks the [entire incoming household](../server/src/storage/householdFile.ts). Its preview revision binds the current household and the exact upload. [Restore](../server/src/routes/householdBackup.ts) checks that revision again under the write lock and verifies a private backup before applying the replacement.

## Reproduce the sample household

The [February 2024 fixture](demo/fictional-fixture) contains the four files below. Copy the directory before running the app so edits and imports stay in your working copy.

```sh
demo_root=$(mktemp -d)
cp -R docs/demo/fictional-fixture "$demo_root/household"
```

To regenerate the same files from the repository root, use Python 3.8 or later and a new output directory. The month selects the dates and fixes the synthetic observation IDs. Omit `--month` for a demo in the current month.

```sh
demo_root=$(mktemp -d)
python3 scripts/create-demo.py "$demo_root/household" --month 2024-02
```

| Path under `household/` | Use |
| --- | --- |
| `data/database.yaml`, `data/datapoints.csv` | Mount this `data/` directory on a disposable instance for four fictional people with three months of balance history. |
| `samples/aster-n26.csv` | Use the statement API to preview three bookings and match the gym, salary and grocery payment. |
| `samples/clover-tr.csv` | Use the statement API to preview a second owner's fund purchase with partial activity coverage. |

Use the [fictional household walkthrough](../README.md#try-the-fictional-household) for the Docker invocation, monthly budget steps and expected results. Substitute the generated directory for the walkthrough's demo directory. Build the image from this checkout. Keep private exports, volume backups and deployment settings outside the repository. Use only generated samples and the tests' inline fixtures for development and reproduction.

## Validate from a fresh checkout

Use Node 26 LTS, npm and an available loopback port 4173. The commands install each lockfile, check both packages, build, and run Chromium against the test harness's own production server. The browser cases share one writable dataset, so the Playwright configuration runs them with one worker.

```sh
npm ci --prefix server
npm ci --prefix web
(cd web && npx playwright install chromium)
npm --prefix server run lint
npm --prefix server run typecheck
npm --prefix server test
npm --prefix web run lint
npm --prefix web run typecheck
npm --prefix web run test:harness
make build
(unset BASE_URL E2E_ALLOW_SYNTHETIC_DATA; npm --prefix web run test:e2e)
```

On Linux, the [CI workflow](../.github/workflows/ci.yml) installs Chromium with `--with-deps` for its system libraries. The [Playwright configuration](../web/playwright.config.ts) recreates `web/.playwright-data/` and performs writes. Reserve that directory for the suite. For manual checks, bind the demo to loopback and use its generated volume. The Makefile's default data directory may belong to another installation.

These checks cover synthetic inputs. Real household reconciliation and hosted deployment require separate evidence. For subsequent changes, follow the [v2 maintenance skill](../.github/skills/wealthtrack-v2/SKILL.md).
