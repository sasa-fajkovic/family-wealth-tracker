# Planning scenario

**Analytics › Projections → Planning scenario** combines recorded opening balances with explicit assumptions. Preview edits before saving. Choose the household, one recorded owner, or the unassigned household pool. The ordinary Asset projections view keeps its existing method and planned balance anchors.

## Opening balance and cash flow

The opening month is saved with the assumptions. For each included, active wealth item, the latest data point at or before that month supplies the opening value, under its stored owner assignment. The opening detail lists its observation month and shows missing values separately from recorded zeros. Cash inflows, later-dated legacy balance anchors and statement activity are excluded from opening wealth. Designate an opening cash account explicitly. Other recorded assets keep their configured growth rates if eligible for projections and stay flat otherwise. Opening liabilities follow their later recorded balances if eligible for projections and stay flat otherwise, so a recorded repayment schedule lowers the debt while the matching budget payment lowers cash. Other debt repayment assumptions require an explicit financing event.

Each future month uses the budget's shared occurrence query. Revisions, skipped occurrences, one-off amount changes and moves across months remain effective. A known actual settled by the opening month suppresses the corresponding future payment. Assign individual budget sources to people when known. All other budget flows accrue to the household pool. The household total includes all owners and the pool exactly once. A person's scenario includes only that person's opening balances and assigned movements.

Positive expected cash flow is split into cash, investments and unallocated surplus after loan servicing. The cumulative unallocated remainder appears separately as remaining expected surplus. Only shares assigned to cash or investments increase projected wealth. This applies to rent and contingent payouts as well as salaries. A deficit draws on cash and can make it negative. The funding gap sums owner-level cash shortfalls, keeping a child’s positive cash from masking another owner’s deficit. The split applies separately to each owner. An explicit transfer debits the sender's cash and credits the recipient's cash or brokerage. The transfer itself has zero household net-worth impact. Only an entered investment growth assumption produces subsequent modeled return.

## Property and contingent cash

- A deposit exchanges cash for a purchase deposit asset. Closing spends the remaining price, clears the deposit and books the entered acquisition value. At closing, net worth changes by value minus total price. Delaying closing leaves the deposit outstanding.
- Loan disbursement increases cash and liability by equal amounts. From the following month, interest equals opening principal × nominal annual interest ÷ 12. Optional fixed monthly principal is capped at outstanding debt. Repayment reduces both cash and liability. Interest reduces net worth. Taxes and fees require explicit user assumptions.
- First rent has its own month. Choose a monthly scenario amount or a linked budget income rule. Linking assigns that rule to the property owner and takes over its inclusion, amounts and dates from the first rent month, even if ordinary budget flows are disabled. Suspending the property suppresses its linked rent. Delay each date independently or clear it to omit that event.
- VSOP starts disabled. A user-entered payout is a contingent, assumed net cash flow in its selected month. The forecast never writes an actual, creates an asset or updates a recorded balance.

For each projected month, net worth is the sum of cash, investments, other recorded assets and liabilities, the deposit, property value and the loan liability. Liabilities have negative signs. Growth on opening balances uses the effective monthly compound rate `(1 + annual_rate)^(1/12) − 1`. Amounts round to integer cents monthly. Cash and deposits earn zero. Choose “Omit from scenario” for a budget source already represented by a financing obligation or transfer.

## Local API and backup

`GET /api/v1/projection-plan` returns the current assumption set, revision and selectable entities. `POST /api/v1/projection-plan/preview` accepts `{plan,owner_id?}`. Omit the owner for the household, use null for the pool, or supply a person ID. `PUT /api/v1/projection-plan` accepts `{revision,plan}`. Exact retries are idempotent and stale divergent edits return 409. Admin YAML exports, previews and backups include the optional `planning` section. Legacy metadata opens with the default form and stays byte-identical until a mutation.
