# Actuals and statement review

The household ledger lives in the optional `review` section of `database.yaml`. Household export, preview, import and verified pre-import backups include it. A legacy database opens with an empty ledger. A full metadata restore also restores the import history. The effective plan and the account owners participate in the revision used for review writes.

## Monthly review

All endpoints below are relative to `/api/v1/review`.

| Request | Result |
| --- | --- |
| `GET /` | `{revision,ledger}`, including manual payments, category totals, source bookings and applied imports |
| `GET /months/YYYY-MM` | `{revision,month,occurrences,categories,actuals,sources,coverage,totals,unresolved_sources,unresolved_occurrences,unresolved_categories}` |
| `POST /edit` | Send `{revision,change}`. Returns the updated revision and ledger. |
| `POST /statements/preview` | Send the selected account and CSV. Returns editable proposals with a revision and file fingerprint. |
| `POST /statements/apply` | Send the same account and CSV, plus the preview revision, fingerprint and per-row decisions. Returns the updated revision and ledger. |

The planned rows come from the [budget month](budget-contract.md). Their ids are `income:<item id>:<month>`, `cost:<cost id>:<month>` and `wealth:<item id>:<month>`. The bucket is `income`, `fixed` for a line with a day, or `flexible` without one, and the category is the category name. A confirmed occurrence has its actual date, amount and source, even if it cleared in a different month. Planned rows carry `actual:null` and `variance_cents:null` until confirmed. The actuals list and confirmed cash totals use booking month. Positive expense magnitudes represent outflows, and linked refunds reduce those magnitudes. Variance equals actual minus planned in the bucket's own direction. An explicit zero remains an observation.

Category review returns `planned_cents`, `mode`, `total_cents`, `itemized_cents`, `actual_cents`, `variance_cents` and `detail_ids`. The optional boolean `approximate` marks the entered category total as an estimate. Total mode uses the entered monthly amount once and keeps details visible. Item mode uses the sum of confirmed details and keeps any saved total for reference. Either mode can be selected again. Set `complete:true` to certify itemized detail, including an explicit zero for an empty list. Reopening restores partial coverage. Select category estimates by their `covered_occurrence_ids` to settle those planned rows through a total or completed itemization. A covered occurrence retains a null individual actual. Other due payments remain open. Unobserved buckets and open empty itemizations have null actuals. Confirmed totals describe recorded activity. Remaining cash is null if a bucket lacks evidence or review is unresolved. The source list includes undated exceptions requiring investigation. Coverage lists the associated accounts and their export scope. Cash-balance status stays unknown for these activity feeds.

### Manual changes

Each object below is a `change` inside the edit envelope.

| kind | Fields |
| --- | --- |
| `occurrence` | `occurrence_id, plan_month, date, amount_cents` |
| `undo_occurrence` | `occurrence_id` |
| `item` | Stable slug `id`, plus `label, category, bucket, date, amount_cents` |
| `undo_item` | `id` |
| `category` | `month, category, mode:"total"|"items", total_cents:number|null`, optional `approximate, complete, covered_occurrence_ids`. Total mode requires an amount. |
| `classify` | `source_id, decision` |

A match supersedes the corresponding manual amount and date, keeping the manual record so removing the source link restores that value. Correcting a matched manual payment detaches its source for review. Undo removes the confirmation. To change one part of a split, edit the split decision. Existing plan labels, categories and buckets are captured when confirming, preserving the meaning of recorded payments when plans change.

### Source decisions

| kind | Fields and effect |
| --- | --- |
| `unreviewed`, `excluded` | Retain source facts. Incomplete review remains visible. Both contribute zero entries to confirmed cash flows. |
| `occurrence` | `occurrence_id, plan_month`. Match one booking or allocation to a plan identity. |
| `manual_item` | `item_id`. Match a standalone manual payment. |
| `income`, `expense` | `category`. Expense also accepts `bucket:"fixed"|"flexible"`, defaulting to flexible. |
| `split` | `parts:[{amount_cents,target},…]`. Positive portions must add up to the exact booked magnitude. Each target is an occurrence, manual item, income or expense decision. The direction must agree with the source. |
| `transfer` | `counterpart_id`. Requires equal and opposite EUR bookings on distinct accounts. Both legs retain their owners and share a reciprocal link. Unlinking one clears both. |
| `refund` | `original_id`, plus zero-based `part` for a split purchase. Credits reverse the linked expense category in the credit's booking month. The expense must be booked on or before the credit. Combined refunds cannot exceed the linked expense. Unlink refunds before changing their target. |

## Local statement pilot

The preview envelope is `{provider:"n26"|"tr", account_id, owner_id, csv}`. Supply a stable, user-chosen account slug and an existing Person ID. Once an account appears in an applied file, its provider and owner are bound. The selected CSV goes to the running WealthTrack backend. It retains normalized booking facts, source references, identity hashes, per-import fingerprints and row mappings with the accepted payload hashes. Logs contain provider and count.

The first row must match the selected personal CSV format, including header order. UTF-8 BOM, escaped quotes, quoted commas, embedded newlines and CRLF are accepted. Dates are civil ISO dates. Trade Republic's datetime must be UTC with a final Z. EUR amounts use decimal dots and exact cents. Extra trailing decimal zeros are accepted. The booked EUR amount already determines the flow. Trade Republic fee and tax columns do not generate additional flows. N26's EUR booking can include a foreign original-currency field. Invalid amounts, invalid dates and unsupported booked currencies remain visible for review. Structural CSV and header errors reject the preview.

Preview returns `{revision,fingerprint,coverage,already_applied,rows}`. N26 coverage is `activity-export`. Trade Republic coverage is `partial`. Neither establishes a reconciled cash balance. Each row has its CSV record number (header is 1), source identity, booked amount, raw amount text, date, label, reference, counterparty, activity, any issue, status, proposed decisions and prior matching source summary. Proposals require confirmation. Choose another classification or leave the row unresolved. Investment transactions stay separate from ordinary spending. Funding can match a household transfer or remain under review.

Apply uses the preview request with `revision`, `fingerprint` and `choices:[{row,action,decision?}]`. Supply a choice for each displayed row. Accept all new rows without decisions to bring them into the review queue. Skip omits an individual row. An exact apply retry returns the existing state and preserves subsequent corrections. Reclassify an applied source through the edit endpoint.

| Preview status | Apply actions |
| --- | --- |
| `new`, `unsupported` | `accept` or `skip`. Unsupported bookings can remain unresolved or be explicitly excluded. |
| `duplicate` | `accept` reuses the saved booking, preserving its decisions. |
| `ambiguous` | For overlapping N26 tuples, `accept` reuses the saved occurrence. Choose `additional` to record another indistinguishable charge, or `skip` to omit the row. |
| `conflict` | A Trade Republic transaction ID has changed payload. `replace` adopts the new facts. Reconfirm any existing classification and its dependent links, or `skip` to retain the old facts. |

N26 identity uses the chosen account, booking date, statement account name, counterparty, IBAN, transaction type, reference and booked amount. Sequential occurrences distinguish identical bookings in one export. Overlap alone cannot prove two identical bookings are the same. Trade Republic identity uses the selected account and transaction ID. An exact normalized file fingerprint also captures row multiplicity and order.

All accepted changes validate and commit under the existing database lock. Invalid actions reject the whole operation. A stale revision or mismatched fingerprint returns 409. Refresh the preview before applying changed choices. CSV text is limited to 5 MiB, the JSON statement envelope to 16 MiB, and the resulting canonical metadata to the Household restore limit of 5 MiB.
