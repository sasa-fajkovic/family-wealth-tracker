# Resume WealthTrack v2

The `v2` branch adds monthly budget planning, statement review, receipt evidence and owner-specific planning scenarios to the existing balance tracker. All four can be exercised from this checkout with invented data.

## Find the contract and its tests

| Area | Behavior to preserve | Where to start |
| --- | --- | --- |
| Budget and calendar | Both use `GET /api/v1/budget/months/YYYY-MM`. Moving one occurrence changes its date while preserving its original scheduled-month ID. | [Budget contract](budget-contract.md) · [Calculation](../server/src/calc/budget.ts) · [API tests](../server/src/__tests__/budget.test.ts) |
| Statements and actuals | Preview an N26 or Trade Republic CSV, then apply decisions with its revision and fingerprint. Reimport preserves classifications. Unknown actuals stay null. Activity feeds do not establish account balances. | [Review contract](review-contract.md) · [Statement matching](../server/src/calc/statementReview.ts) · [Synthetic booking tests](../server/src/__tests__/review.test.ts) |
| Receipts | Duplicate bytes reopen the same original. The receipt stores a reference to its confirmed payment. Monthly spending counts the payment once. | [Receipt intake and backup](receipts.md) · [Local extraction](../server/src/calc/receiptExtraction.ts) · [Synthetic receipt tests](../server/src/__tests__/receipts.test.ts) |
| Planning scenario | Preview uses recorded opening balances, the effective budget and explicit assumptions. Transfers move value between owners. The household includes the unassigned pool. Saving assumptions leaves recorded balances intact. | [Scenario contract](planning-scenario.md) · [Calculation](../server/src/calc/planning.ts) · [Scenario tests](../server/src/calc/planning.test.ts) |

The [API routes](../server/src/routes) validate requests against the [server models](../server/src/models). Trace changes affecting the UI through the [Vue pages](../web/src/pages) and the [browser tests](../web/e2e). The YAML database stores the optional `budget`, `review`, `receipts` and `planning` sections. The CSV holds balance and income observations. Receipt bytes live beside the database in `receipt-originals/` and require a full data-directory backup.

## Reproduce the sample household

The [February 2024 fixture](demo/fictional-fixture) contains the five files below. Copy the directory before running the app so edits, imports and receipt uploads stay in your working copy.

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
| `samples/orchard-receipt.pdf` | Link the receipt to the grocery payment and verify one €24 expense remains. |

Use the [fictional household walkthrough](../README.md#try-the-fictional-household) for the Docker invocation, account selections and expected results. Substitute the generated directory for the walkthrough's demo directory. Build the image from this checkout. Keep private exports, receipt originals, volume backups and deployment settings outside the repository. Use only generated samples and the tests' inline fixtures for development and reproduction.

Receipt processing runs offline. Poppler reads text from up to three PDF pages. For a scanned PDF the first page goes to Tesseract, which also handles PNG and JPEG. The Docker image includes English and German OCR data. Missing tools or inconclusive extraction leave fields available for manual entry. The generated PDF exercises the text layer. Use a fictional image or scanned PDF when validating OCR.

## Validate from a fresh checkout

Use Node 24.15+ within the 24.x line, npm and an available loopback port 4173. The commands install each lockfile, check both packages, build, and run Chromium against the test harness's own production server. The browser cases share one writable dataset, so run the suite with one worker for repeatable results.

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
(unset BASE_URL E2E_ALLOW_SYNTHETIC_DATA; npm --prefix web run test:e2e -- --workers=1)
```

On Linux, the [CI workflow](../.github/workflows/ci.yml) installs Chromium with `--with-deps` for its system libraries. The [Playwright configuration](../web/playwright.config.ts) recreates `web/.playwright-data/` and performs writes. Reserve that directory for the suite. For manual checks, bind the demo to loopback and use its generated volume. The Makefile's default data directory may belong to another installation.

These checks cover synthetic inputs. Real household reconciliation, hosted deployment and OCR quality on real scans require separate evidence. For subsequent changes, follow the [v2 maintenance skill](../.github/skills/wealthtrack-v2/SKILL.md).
