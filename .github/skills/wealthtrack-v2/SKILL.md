---
name: wealthtrack-v2
description: Resume development or verify a change to WealthTrack v2 budgets, statement review, receipts or planning scenarios using fictional local data.
---

# Resume and verify WealthTrack v2

1. Run `git status --short --branch` and `git rev-parse HEAD`. Record the starting revision and any existing work. Read the [v2 handoff](../../../docs/v2-handoff.md) and follow its contract and test links for the feature under review.
2. Derive a reproducible case from the tracked generator or a synthetic test. Keep generated files in a new disposable directory. For a time-dependent failure, record the demo month, scenario opening month and selected owner. Work from the checkout and local test server. Keep statements, scans, exports and live instances private.
3. Check the boundary the change crosses. For a moved budget row, verify its ID through Calendar and Review. For an import, preview and reapply the same fictional file and verify its saved decisions. For a receipt, check corrections, original download and the linked payment's unchanged total. For a scenario, compare the affected owner with the household and check recorded data after preview.
4. Run the relevant server and browser regression tests. For example, after installing the dependencies and Chromium in the handoff, run the receipt checks from the repository root.

   ```sh
   (cd server && node --import tsx --test src/__tests__/receipts.test.ts)
   (unset BASE_URL E2E_ALLOW_SYNTHETIC_DATA; npm --prefix web run test:e2e -- receipts.spec.ts)
   ```

5. Before handing off a change, run the full validation commands in the handoff. Report the revision, fictional fixture or generation command, exact checks and any failures or unverified behavior. Distinguish PDF text extraction, OCR and manual correction when reporting receipt evidence.
