# Monthly budget contract

## Household and budget

Each category belongs to one fixed type, either Assets, Income, Debts or Expenses. A household item belongs to a category. Expense items have no balance and do not enter net worth or projections. A budget rule or one-off payment can reference a household expense by `expense_id`. Payment amounts and dates live in Budget. A household expense without a payment adds nothing to any month.

Saving a monthly plan links expense items by identifier or matches the item name within its expense category. Linked income and debt payments keep their existing `asset_id`. Pockets are allocations, separate from expense items. Adding a budget entry never records an extra balance for an expense.

## Monthly amounts

Monthly planning and the payment calendar both read `GET /api/v1/budget/months/YYYY-MM`. The response contains the requested `month`, its `occurrences`, `totals`, `pockets`, `archived_pockets` and `unallocated_cents`. Planned amounts and pocket targets use nonnegative integer euro cents. A linked income occurrence can have a negative amount when a recorded payment is reversed. `bucket` gives the direction. Planned `remaining_cents` equals `income_cents - fixed_cents - flexible_cents`. The sheet and dashboard show `unallocated_cents`, which subtracts the month’s active pocket targets from `remaining_cents`. Either value can be negative. Budget categories start with the Household category name for a new linked item. They can be renamed independently.

## Read and save

`GET /api/v1/budget` returns the complete plan and its opaque `revision`. Send the same envelope with an updated plan to `PUT /api/v1/budget`. Assign each new rule or one-off a stable lowercase slug or UUID. The server validates the replacement and compares revisions under the database lock. A successful save returns the new envelope. An exact retry returns the accepted state without another write. A divergent stale save returns 409. Reload and reapply the intended change. Invalid input returns 400. Each stored revision keeps its effective month. Editing its terms explicitly corrects that revision. The sum of the largest amount for each rule and pocket plus any one-offs and moved occurrences in a destination month must fit in safe integer cents. A save that would exceed the 5 MiB metadata import limit returns 413.

```json
{
  "pockets": [{
    "id": "holidays",
    "name": "Holidays",
    "targets": [{"month":"2024-01","amount_cents":20000}],
    "overrides": [{"month":"2024-02","amount_cents":25000}],
    "archives": [{"from":"2024-04","until":"2024-06"}],
    "movements": [
      {"id":"transfer","date":"2024-02-01","amount_cents":25000,"note":"February deposit"},
      {"id":"rail","date":"2024-02-14","amount_cents":-4500,"note":"Train ticket"}
    ]
  }],
  "rules": [{
    "id": "membership",
    "frequency": "monthly",
    "revisions": [
      {"effective_from":"2024-01","label":"Membership","category":"Leisure","bucket":"fixed","amount_cents":1000,"due":{"day":31,"confidence":"known"}},
      {"effective_from":"2024-04","label":"Membership","category":"Leisure","bucket":"fixed","amount_cents":1200,"due":{"day":31,"confidence":"estimated"}}
    ],
    "exceptions": [
      {"month":"2024-01","skip":true},
      {"month":"2024-02","amount_cents":800,"timing":{"month":"2024-03","due":{"day":2,"confidence":"known"}}}
    ],
    "end_from": "2025-01"
  }],
  "one_offs": [
    {"id":"trip","label":"Train ticket","category":"Travel","bucket":"flexible","amount_cents":4500,"timing":{"month":"2024-03"}}
  ]
}
```

## Budget icons

In Willow, select the icon on a category or item, or use its **⋯** menu. A choice there saves immediately. When adding or editing a category or item, the icon beside its name stays in the draft until you save. **Automatic** clears the override and chooses an icon from the name.

The optional `icon` field on a rule applies to all of its occurrences, including exceptions. A one-off can have its own `icon`. A copy that creates a separate one-off carries over the source icon. Each icon is an ID from [the shared icon list](../server/src/shared/icons.ts). Changing an icon alone leaves amounts, dates and rule revisions intact.

The optional `budget.category_icons` list stores one entry per section and case-insensitive category name, for example `{"section":"costs","name":"Utilities","icon":"bolt"}`. The two sections are `income` and `costs`. A category icon applies across months, including categories inferred from items. It does not create an empty category or extend its active dates. When a rename starts in a later month, the old name keeps its icon in earlier months.

## Edit a plan

- For a change from a month forward, insert a complete revision at that inclusive month and retain previous revisions. Months are strictly increasing. The latest applicable revision supplies the terms, including label, category, amount, bucket and optional due day. Scheduled months follow the first revision at intervals of 1, 3 or 12 months for `monthly`, `quarterly` or `yearly`. Changing the cadence means ending the original rule and starting another.
- A `weekly` rule uses `first_date` (YYYY-MM-DD) in its first effective month. It repeats every seven calendar days from that date. Enter the amount per payment. Plan shows one editable row with the month’s payment count and total. Calendar shows each payment. Weekly edits and skips cover the whole scheduled month. Set the weekday with the first date and start a new rule to change weekdays. Weekly rules omit revision due days and exception timing.
- Use **End rule → Stop from** in the item editor or **Manage rules** to stop future payments. To end a rule, set `end_from` to the first excluded **scheduled** month. Keep the rule and its history, including exceptions. An earlier occurrence moved beyond the end still appears on its new date. Use **Change end** to move the cutoff or **Remove end date** to let the schedule continue. Earlier pauses and explicit skips still apply.
- **Delete recurring rule → Delete permanently** removes the entire rule across all months, including revisions, overrides, skips and moved occurrences. The save must omit just that rule and include its id as `delete_rule_id` alongside `revision` and `budget`. The server rejects any other change in the same request.
- To edit one occurrence, upsert an exception keyed by its original scheduled `month`. Override any of label, category, bucket, amount or timing. Unspecified fields inherit the applicable revision. Use `skip:true` alone to omit it. Remove the exception to restore the usual occurrence. A moved occurrence appears only in its destination month, alongside any regular occurrence there.
- A recurring due day from 29 to 31 clamps to the last civil day in shorter months. `confidence` is `known` or `estimated` for a supplied day. Omit `due` for an undated month. A one-off or explicit timing override uses a valid date in its selected month. Set `timing` with only a month to clear a day.
- Each returned row has its effective `month`, original `scheduled_month`, `date` (YYYY-MM-DD or null), `confidence` (or null), terms and source. Rule and override rows share the stable identity `rule:<id>:<scheduled month>`. Weekly payments use `rule:<id>:<YYYY-MM-DD>` for each scheduled date. A one-off has identity `one-off:<id>`. The three source values are `rule`, `override` and `one-off`. Matching any future actual can reference this identity independently.

## Monthly sheet

Both **Income** and **Costs** have an **Add category** button. It creates an empty row starting in the selected month. The row carries forward without changing totals. Use **+** on any category to add an item there, even when collapsed. Enter a name and amount, then save. **Frequency** defaults to monthly and also offers weekly, quarterly, yearly and one-off. For a recurring payment, use **Set end month** to specify the first month to exclude. **Add income** and **Add cost** let you choose a category or type a new one.

Use the category pencil to rename a group. The trash button removes the group and moves its items to **Uncategorized** or a category you select or type. If the group is empty this month, you can remove empty rows alone or move its items in other months too. Both actions default to the selected month and future months. Choose **All months, including past budgets** to include history. The other section, amounts, dates and item IDs stay unchanged. Moved payments follow the month where they appear.

Categories with items appear automatically. The optional `income_categories` and `cost_categories` lists keep explicitly added categories visible even when empty. Each entry has a `name`, an inclusive `effective_from` and an optional exclusive `end_from`. Names are unique ignoring case within each section and month.

Use the item pencil to change the name or move an item by changing **Category**. Recurring name and category changes carry through scheduled price changes until a different name or category was explicitly scheduled. The item trash button offers **Skip this occurrence**, **End rule** from the scheduled month or **Delete recurring rule** with a separate confirmation for permanent deletion. For a one-off it removes just that item. **Manage rules** also finds ended and future rules.

Pick a month in the month strip. Willow centers the selected month between the previous three months and the next three, including across years. Expand an income or cost category to edit its items. Typing a new recurring income, cost or pocket target selects **Carry forward**. The amount takes effect in the selected month and repeats on the existing schedule until the next planned change. Earlier months, later exceptions and skips stay intact. For example, changing a €17 monthly cost to €917 in January also sets February to €917. Select **This month only** on an edited row to make an exception. **Save changes** submits the whole sheet together with its original revision.

An inline amount change keeps the recurring due day and any separate edits to the occurrence’s timing or label. One-offs and payments moved from another month stay individual items. **Add rest** assigns the remaining positive amount to one pocket and defaults to **This month only**.

The pencil opens a recurring item on **This month and future months**. A saved exception opens on **This month only**. Saving just that choice keeps the displayed amount for that month, even if it matches the recurring amount. The sheet also remembers which amounts apply to one month. Choose **Restore rule defaults** to follow the recurring rule again. To make an exception the new plan, switch to **This month and future months**, check the details and save. **Effective from** lets you schedule a later change.

**Cards** and **Quick edit** share one set of unsaved changes. For linked income, select the amount to record a payment and the item name to edit the plan. The previous month column shows the expected amount for linked income. Search for a name, edit the amount and press Enter to advance. Choosing an amount in the previous month’s column applies it to this month only. Matching uses the recurring rule or pocket ID, so a renamed item retains its comparison. Weekly amounts are per payment. One-offs and moved occurrences have no automatic match.

## Household income and debt

For your first month, choose **Set up monthly income** in an empty Budget. It opens **Household → Income** with that month selected. Enter the usual monthly amount and leave **Include in my monthly budget** checked. If the money has already arrived, check **Already received for this month** and enter the actual amount if it differs. A blank expected amount creates the source without a rule. For a debt, enter the amount owed and the optional monthly payment separately.

On an existing Household card, **Add to budget** opens a prefilled monthly rule. Choose **Edit plan** in the payment dialog to adjust the expectation from a selected month. If the plan already has a matching rule, open it in **Budget** and choose the Household source there to avoid creating a second entry. Links apply to the entire rule. Each source can have only one linked rule in a given period. Unlinked plans keep their previous behavior. **Use income from Balances** still copies a combined amount from unlinked entries into a manual plan once.

- `POST /api/v1/assets/with-budget` creates the item, rule and optional first balance together. Send `asset` and `plan` with `month`, `amount_cents` and optionally `initial_value` in euros. This requires setup, budget and balances access.
- A monthly rule stores the stable Household `asset_id`. The [resolver](../server/src/calc/budgetLinks.ts) adds `link` to occurrences at read time. Income must link to a cash inflow. Costs must link to a liability. Linked payments stay in their scheduled month.
- For income, `link.expected_cents` is the plan for this month, including any override. `link.received_cents` is the exact month's recorded amount or `null`. The effective `amount_cents` uses that receipt, including zero, and otherwise uses the expectation. Totals include this value once. A €5,150 receipt against a €5,000 plan adds €150 to that month's available budget. Future months and copies still use €5,000.
- `POST /api/v1/budget/receipt` writes one monthly balance with balances access. Send `revision`, `rule_id`, `month`, `amount_cents` and the occurrence's `link.receipt` as `previous` (null for a new payment). A stale plan or receipt returns 409. Correcting a receipt retains its identity and notes. Editing the same entry in **Balances** also updates Budget. Removing the balance restores the expected amount.
- Debt payments affect planned costs. The signed outstanding balance and its date come from the latest observation through the selected month. A payment alone cannot determine principal or interest, so update the balance in **Balances**.
- Archiving an income source keeps the current calendar month and ends later payments. A closing month is inclusive. Restoring a source leaves the prior rule ended. Permanent deletion removes linked rules and balance history. Send the reviewed `budget_revision` on asset requests that stop or delete linked rules. Deletions also need `force=true` and should include the reviewed `expected_count`.

## Copy or clear one month

**Clear month** removes one-offs, skips recurring payments landing in the selected month and pauses active pockets for that month. Items moved to a different month stay there. Category definitions, other months, recorded balances and pocket movements remain intact.

**Copy from month** previews a replacement for the selected month. The three recent choices run from oldest to newest. Pick any earlier month containing entries. Uncheck a whole section, category, item or pocket to leave it out. Search narrows the checklist, and the checkboxes affect only visible matches while searching. Selecting a weekly payment copies its full destination schedule. The copy uses the effective amounts, including exceptions. Recurring due days clamp to the destination calendar and weekly payments use the original weekday. One-offs, moved payments and bills outside their normal cycle copy once. Existing payments in the destination are replaced.

The default changes only the destination month. **Carry recurring items and pocket amounts forward** resumes copied schedules and targets until their next scheduled change. Gaps between an earlier rule end and a later restart use optional `pauses` with an inclusive `from` and exclusive `until`. A copy keeps the original rule ID and leaves skipped months empty.

When the original rule has ended or is paused, a one-month copy sets `active: true` on that month’s exception. The original end and pauses remain intact. Applying the same copy again with carry enabled resumes the rule from the destination. For example, if the last payment was in March, copying March to June once leaves April, May and July empty. Copying March to June again with carry fills June and resumes the normal schedule in July. April and May remain empty.

The optional `budget.origins` map records how a plan started, keyed by month. Imported and modelled plans store `kind: "import"` or `kind: "estimate"` and a short `detail`. A copy stores `kind: "copy"`, `from` and `carry`. Clearing a month removes its origin. These labels describe the starting point even after individual edits.

The plan and calendar read `GET /api/v1/budget/months/:month?include=state` once for both the calculated `month` and editable `state` at the same revision. For an empty destination, the optional `copy_from` suggests the latest month in the preceding year with payments or active pockets. It never writes to the budget. The picker still accepts any earlier month.

The home page uses `?include=overview` at the same endpoint. Its response contains the selected month, up to 12 monthly summaries ending with that month, and the next month’s first six dated payments. It omits editable state and movement history.

Send `POST /api/v1/budget/month-action` with the current budget `revision`, destination `month`, `kind` (`clear` or `copy`) and `mode` (`preview` or `apply`). For a copy include `from` and a boolean `carry`. Omit `selected` for a full copy or list the source entries to include using `rule:<id>:<scheduled month>`, `one-off:<id>` or `pocket:<id>`. The selection must be nonempty and contain unique, valid entries. Preview returns the resulting monthly view without saving it. Apply checks the revision again and saves atomically. An empty source cannot be applied. A stale revision returns HTTP 409.

## Pockets

The optional `pockets` array tracks allocations independently of expenses. Retain the id and all existing target months for each pocket you keep. Names are unique ignoring case, including archived pockets. The first target starts a pocket. Each subsequent target takes effect from its month until the next target. Use zero to stop regular contributions while keeping the row visible. An override replaces the target for one month only. A copy into an archived month can set `active: true` on the override. Clearing an unarchived month sets `{ month, skip: true }` to hide the pocket for just that month. These one-month edits preserve the archive boundaries.

A pocket’s `usual_cents` is the applicable recurring amount and `target_cents` includes the override. Recorded movements use signed integer cents and a date on or after the start month. Positive amounts are deposits and negative amounts are withdrawals. Each id is unique within its pocket. Only recorded movements affect balances. The opening balance includes all earlier months, including previous years. The closing balance adds deposits and subtracts withdrawals. For the example above, March opens with €205 and the usual €200 target resumes.

Recording a movement does not initiate a transfer, add a calendar payment, classify a statement entry or change asset balances. The pocket withdrawal only reduces the earmarked balance.

### Archive, restore or delete

Select the first month to exclude, then choose the wallet beside the pocket and **Remove → Archive pocket**. Past months stay unchanged. **Archived pockets → Manage** gives access to the balance and movements. Choose **Restore pocket** in the first month to resume allocations. Restoring in the original month undoes the archive.

The optional `archives` array lists periods in increasing order. Each starts at `from` inclusively, on or after the first target. The optional `until` is the first active month. Leave it out to archive indefinitely. Separate periods have at least one active month between them. The example above pauses the Holidays pocket in April and May and resumes its €200 target in June. During an archive, unless an active override applies, the month response lists the pocket only in `archived_pockets`, with `archived_from` and zero `target_cents`. A skipped month also appears there with `archived_from` equal to that month. Saved targets, overrides and movements are preserved.

For an unused pocket, **Delete permanently… → Delete pocket** removes the pocket and its allocations across all months. The save must omit that pocket and include its id as `delete_pocket_id` alongside `revision` and `budget`. Under the same revision check the server rejects an unconfirmed omission, a second deletion or any pocket with recorded movements in any month, even if they sum to zero.

## Persistence and restore

Rules, revisions, exceptions, one-offs and pockets live in the optional `budget` section of `database.yaml`. Legacy metadata opens with an empty plan and needs no rewrite. The normal Admin database export, import preview, verified pre-import backup and restore include this section. Importing an older metadata file replaces the plan with an empty one. The preview reports the removed budget rules, one-offs, pockets and movements before applying the replacement. Monthly queries derive occurrences on demand. Observations stay in the CSV file. Rules store only the optional Household reference. Existing plans need no migration or automatic name matching.
