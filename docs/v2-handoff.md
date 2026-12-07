# Resume WealthTrack v2

WealthTrack v2 adds monthly budget planning, statement review and owner-specific planning scenarios to the existing balance tracker. All three can be exercised from this checkout with invented data.

## Find the contract and its tests

| Area | Behavior to preserve | Where to start |
| --- | --- | --- |
| Budget and calendar | Both use `GET /api/v1/budget/months/YYYY-MM`. Moving one occurrence changes its date while preserving its original scheduled-month ID. | [Budget contract](budget-contract.md) · [Calculation](../server/src/calc/budget.ts) · [API tests](../server/src/__tests__/budget.test.ts) |
| Statements and actuals | Preview an N26 or Trade Republic CSV, then apply decisions with its revision and fingerprint. Reimport preserves classifications. Unknown actuals stay null. Activity feeds do not establish account balances. | [Review contract](review-contract.md) · [Statement matching](../server/src/calc/statementReview.ts) · [Synthetic booking tests](../server/src/__tests__/review.test.ts) |
| Planning scenario | Preview uses recorded opening balances, the effective budget and explicit assumptions. Transfers move value between owners. The household includes the unassigned pool. Saving assumptions leaves recorded balances intact. | [Scenario contract](planning-scenario.md) · [Calculation](../server/src/calc/planning.ts) · [Scenario tests](../server/src/calc/planning.test.ts) |

The [API routes](../server/src/routes) validate requests against the [server models](../server/src/models). Trace changes affecting the UI through the [Vue pages](../web/src/pages) and the [browser tests](../web/e2e). The YAML database stores the optional `budget`, `review` and `planning` sections. The CSV holds balance and income observations.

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
| `samples/aster-n26.csv` | Preview three bookings and match the gym, salary and grocery payment in Review. |
| `samples/clover-tr.csv` | Preview a second owner's fund purchase with partial activity coverage. |

Use the [fictional household walkthrough](../README.md#try-the-fictional-household) for the Docker invocation, account selections and expected results. Substitute the generated directory for the walkthrough's demo directory. Build the image from this checkout. Keep private exports, volume backups and deployment settings outside the repository. Use only generated samples and the tests' inline fixtures for development and reproduction.

## Validate from a fresh checkout

Use Node 24.15+ within the 24.x line, npm and an available loopback port 4173. The commands install each lockfile, check both packages, build, and run Chromium against the test harness's own production server. The browser cases share one writable dataset, so the Playwright configuration runs them with one worker.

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
