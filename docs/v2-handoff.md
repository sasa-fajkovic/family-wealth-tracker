# Resume WealthTrack v2

WealthTrack v2 adds monthly budget planning and a statement review API to the existing balance tracker. Both can be exercised from this checkout with invented data.

## Find the contract and its tests

| Area | Behavior to preserve | Where to start |
| --- | --- | --- |
| Budget | Every month has its own lines. Plan, Pockets, Ledger and Calendar read the same `GET /api/v1/budget/months/YYYY-MM`. A copied cost keeps its ID. Planning and moves leave recorded balances intact. A move from or to an item changes the value that is read. | [Budget contract](budget-contract.md) · [Calculation](../server/src/calc/budget.ts) · [Changes](../server/src/calc/budgetEdit.ts) · [API tests](../server/src/__tests__/budget.test.ts) |
| Statements and actuals API | Preview an N26 or Trade Republic CSV, then apply decisions with its revision and fingerprint. Reimport preserves classifications. Unknown actuals stay null. Activity feeds do not establish account balances. | [Review contract](review-contract.md) · [Statement matching](../server/src/calc/statementReview.ts) · [Synthetic booking tests](../server/src/__tests__/review.test.ts) |

The [API routes](../server/src/routes) validate requests against the [server models](../server/src/models). Trace changes affecting the UI through the [Vue pages](../web/src/pages) and the [browser tests](../web/e2e). The YAML database stores the optional `budget` and `review` sections. The CSV holds balance and income observations.

## How household data fits together

Keep one writer process per household directory. The [storage layer](../server/src/storage/index.ts) serializes writes within that process. A read that needs both files takes one snapshot. A paired write validates the result and journals the two files for crash recovery. This suits a household running one instance. Multiple processes writing the same directory would need coordination beyond that lock.

| Question | Source of truth | How the app uses it |
| --- | --- | --- |
| What did I record? | CSV observations keyed by asset ID and month, in euros | [ObservationIndex](../server/src/calc/observations.ts) groups observations by asset. For duplicate months the latest update wins, with input order breaking ties. A blank entry stays distinct from a recorded zero. |
| What do we own or owe? | People, categories and assets joined by stable IDs | The [summary](../server/src/calc/summary.ts) carries the last known balance forward. Income contributes only in its recorded month. The first balance and the visibility dates [govern entry prompts](../server/src/calc/observations.ts). Wealth and projection inclusion are separate decisions. |
| What are we planning? | The costs, pocket lines and wealth lines of each month in integer cents. Income is a CSV observation. | The [budget calculation](../server/src/calc/budget.ts) sums the lines of one month. Filled months stand alone: only a new or stopped repeat changes later ones. Income typed in the plan is saved as the observation of that month. |
| What have we set aside? | Pocket lines and dated moves in cents | A pocket balance is the sum of all its lines and moves up to the end of the month. Neither creates an asset observation. [`withMoves`](../server/src/calc/moveBalances.ts) adds the moves from and to an item to its observations, once per read. |
| What could change? | Growth settings | [Projections](../server/src/routes/projections.ts) compare growth rates. |

The browser and server share [TypeScript contracts](../contracts) for each view. [Runtime validation](../server/src/models/validation.ts) remains on the server. The browser sends only the changed lines and shows the month that the server returns. A budget from an earlier version is [converted at startup](budget-contract.md#older-data) and by a household restore.

- **Home** requests `GET /api/v1/summary?as_of=YYYY-MM` for past months. The date anchors the chart, net worth, assets, debts and balance coverage. A snapshot ends at that month or today, whichever comes first, even with `planned=true`. Future budgets keep the current balance date visible. The budget cards come from `GET /api/v1/budget/overview?month=YYYY-MM`.
- **Budget** pages share the [month they load](../web/src/composables/useBudgetMonth.ts). Amounts typed in **Plan** are [drafts](../web/src/composables/useBudgetEdits.ts) until **Save** sends all changed lines in one request. A failed save keeps them. **Plan** also lists every cost that began earlier and was not stopped or removed, with 0 € when the month has no line for it. These rows come in `open_costs` of the [month](budget-contract.md#what-comes-next) and count only once they have an amount. In the month in which a cost is stopped, or an income source, a pocket, an asset or a debt is closed, **Plan** still shows it with its name struck through. The amount of a [pocket for recurring costs](budget-contract.md#pockets-for-recurring-costs) is read only: the server works it out, also for a draft. The question marks next to cards and form fields are [`HelpMark.vue`](../web/src/components/ui/HelpMark.vue); their texts start with `help` in the [locales](../web/src/locales/en.json). [Copy and clear](budget-contract.md#copy-or-clear-one-month) need the current revision.
- **Update balances** under **Wealth** gets the selected month, last recorded value and six prior months from `GET /api/v1/data-points/months/YYYY-MM`. **Household** always shows the current month and adds `?include=household` for editable asset definitions and eleven prior months. Both use the same [balance window](../server/src/calc/balanceMonth.ts). A planned debt payment leaves the outstanding balance unchanged. `active` marks the items to fill in: from the month of their first balance (entered, or from a move or a budget line) until they close. An item without any balance is active in every month. The page, `monthly_coverage` in the summary and the MCP checklist count the same items. An item with an entry also carries a `span` for its chart: every month from its first entry to the selected month, or to its last entry when it is closed or archived by then. A month without an entry is `null` there.
- **Wealth › Overview** and the page of one item (`/data-points?asset=<id>`) read every entry once from `GET /api/v1/data-points` and [work out the totals in the browser](../web/src/design/history/history.ts). They must equal the summary for every month, which [`history.spec.ts`](../web/e2e/history.spec.ts) checks.
- The page of one cost (`/costs?item=<id>&month=YYYY-MM`) finds that ID in every month of `GET /api/v1/budget`. A cost keeps its ID when a month is copied.
- **Wealth › Overview** takes what you own and owe from one [summary of every month](../web/src/composables/useWealth.ts) per person. Debts have a minus there and in **Projections**, and a change says what it did to the net worth, so the items add up to their category and the categories to the total. An asset that is not closed stays in the list from the month of its first balance on, also with 0 €. A debt that is paid off or an asset that is sold is listed only when it changed in the shown period. The page of one debt, its chart and the forms show the amount owed without a minus. **Budget › Insights** reads the [income, costs, pockets, investing and loans of every month](../web/src/composables/useMoney.ts). Both cut the range in the browser. **Projections** requests `?scenario=all` for the history and comparable forecasts together. Late responses must leave the latest selection intact.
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
| `data/database.yaml`, `data/datapoints.csv` | Mount this `data/` directory on a disposable instance for four fictional people with eight months of balances, a filled budget up to the demo month, an empty month after it and a filled one after that. |
| `samples/aster-n26.csv` | Use the statement API to preview three bookings and match the gym, salary and grocery payment. |
| `samples/clover-tr.csv` | Use the statement API to preview a second owner's fund purchase with partial activity coverage. |

Use the [fictional household walkthrough](../README.md#try-the-fictional-household) for the Docker invocation, budget steps and expected results. Substitute the generated directory for the walkthrough's demo directory. Build the image from this checkout. Keep private exports, volume backups and deployment settings outside the repository. Use only generated samples and the tests' inline fixtures for development and reproduction.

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
