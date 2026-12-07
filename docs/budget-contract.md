# Monthly budget contract

Monthly planning and the payment calendar both read `GET /api/v1/budget/months/YYYY-MM`. The response contains the requested `month`, its `occurrences` and `totals`. All amounts are nonnegative integer euro cents. `bucket` gives the direction. Planned `remaining_cents` equals `income_cents - fixed_cents - flexible_cents`. It can be negative. Budget categories are user-entered labels independent of asset categories.

## Read and save

`GET /api/v1/budget` returns the complete plan and its opaque `revision`. Send the same envelope with an updated plan to `PUT /api/v1/budget`. Assign each new rule or one-off a stable lowercase slug or UUID. The server validates the replacement and compares revisions under the database lock. A successful save returns the new envelope. An exact retry returns the accepted state without another write. A divergent stale save returns 409. Reload and reapply the intended change. Invalid input returns 400. Each stored revision keeps its effective month. Editing its terms explicitly corrects that revision. The sum of the largest amount for each rule plus any one-offs and moved occurrences in a destination month must fit in safe integer cents. A save that would exceed the 5 MiB metadata import limit returns 413.

```json
{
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

## Edit a plan

- For a change from a month forward, insert a complete revision at that inclusive month and retain previous revisions. Months are strictly increasing. The latest applicable revision supplies the terms, including label, category, amount, bucket and optional due day. Scheduled months follow the first revision at intervals of 1, 3 or 12 months for `monthly`, `quarterly` or `yearly`. Changing the cadence means ending the original rule and starting another.
- To end a rule, set `end_from` to the first excluded **scheduled** month. Keep the rule and its history, including exceptions. An earlier occurrence moved beyond the end still appears on its new date.
- To edit one occurrence, upsert an exception keyed by its original scheduled `month`. Override any of label, category, bucket, amount or timing. Unspecified fields inherit the applicable revision. Use `skip:true` alone to omit it. Remove the exception to restore the usual occurrence. A moved occurrence appears only in its destination month, alongside any regular occurrence there.
- A recurring due day from 29 to 31 clamps to the last civil day in shorter months. `confidence` is `known` or `estimated` for a supplied day. Omit `due` for an undated month. A one-off or explicit timing override uses a valid date in its selected month. Set `timing` with only a month to clear a day.
- Each returned row has its effective `month`, original `scheduled_month`, `date` (YYYY-MM-DD or null), `confidence` (or null), terms and source. Rule and override rows share the stable identity `rule:<id>:<scheduled month>`. A one-off has identity `one-off:<id>`. The three source values are `rule`, `override` and `one-off`. Matching any future actual can reference this identity independently.

## Persistence and restore

Rules, revisions, exceptions and one-offs live in the optional `budget` section of `database.yaml`. Legacy metadata opens with an empty plan and needs no rewrite. The normal Admin database export, import preview, verified pre-import backup and restore include this section. Importing an older metadata file replaces the plan with an empty one. The preview reports the removed budget rules and one-offs before applying the replacement. Monthly queries derive occurrences on demand. Existing CSV observations, balances and cash inflows stay separate from the plan.
