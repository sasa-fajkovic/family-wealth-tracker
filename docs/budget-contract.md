# Monthly budget contract

The budget gives every euro of income a purpose. Each month has its own explicit lines, and nothing repeats by itself. To start a month, copy another one and change a few numbers. The shared types are in [`contracts/budget.d.ts`](../contracts/budget.d.ts), the calculation in [`calc/budget.ts`](../server/src/calc/budget.ts).

## Data

The `budget` section of `database.yaml` holds the months, the pockets and the moves. All amounts are nonnegative integer euro cents.

```json
{
  "version": 2,
  "months": {
    "2024-02": {
      "copied_from": "2024-01",
      "costs": [{"id": "rent", "name": "Rent", "category_id": "housing", "amount_cents": 125000, "day": 31}],
      "pockets": [{"pocket_id": "holiday", "amount_cents": 40000}],
      "wealth": [{"asset_id": "home-loan", "amount_cents": 65000, "day": 5}],
      "income_days": {"lantern-works": 25}
    }
  },
  "pockets": [{"id": "holiday", "name": "Holiday", "icon": "beach", "kept_in": "Comet Bank savings"}],
  "movements": [{
    "id": "coast", "date": "2024-02-14", "amount_cents": 7800, "note": "Train tickets",
    "from": {"kind": "pocket", "id": "holiday"}, "to": {"kind": "spent", "category_id": "transport"}
  }]
}
```

- **Income** amounts are not part of the budget. They are the data points of `cash-inflow` items in `datapoints.csv`. The budget keeps only an optional payment day in `income_days`. A day without a recorded amount in its month is removed.
- **Costs** use a category of type `expense`. The `id` is unique in its month and stays the same when a month is copied, so the same `id` in two months is the same cost. `property_id` links a cost to a property.
- **Pockets** are money with a purpose. `kept_in` is a free note about where the money is. It is never checked against a balance.
- **Wealth lines** are money to invest or to pay off a debt. They reference an item in an `asset` or `liability` category and never change a recorded balance.
- **Moves** are dated and have a positive amount. `from` is `available`, `existing`, `pocket` or `wealth`. `to` is `available`, `pocket`, `wealth` or `spent`. `available` is the money of that month without a purpose yet. `existing` is money you already had, so it is not income.
- `day` is 1 to 31. It is stored as entered and shown on the last day of a shorter month.
- A month is filled when it is in `months`. A month without lines and days is removed.

## Calculation

| Figure | Sum |
| --- | --- |
| `left_cents` | income − costs − pocket lines − wealth lines + moves into `available` − moves out of `available` |
| `spent_cents` | costs + moves to `spent` |
| `kept_cents` | income − `spent_cents` |
| `balance_cents` of a pocket | all its lines and moves up to the end of the month |

`left_cents` should be 0. A negative value means too much is allocated. A pocket balance can be negative too.

`previous_cents` is the same line in the last filled month before, for income the month before. It is null without such a line. `copy_from` is the last filled month before, otherwise the next one after. The ledger lists the plan lines without a day first, then everything by date. Pocket lines of zero are not in the ledger.

## API

All paths start with `/api/v1/budget`. Every write needs the `budget` permission, also when it changes income.

| Request | Result |
| --- | --- |
| `GET /` | `{revision,budget}` |
| `GET /months/YYYY-MM` | The month with its totals, income, costs, pockets, wealth lines and ledger |
| `PATCH /months/YYYY-MM` | Changes only the named lines, returns the new month |
| `POST /months/YYYY-MM/copy` | `{revision,from}`, returns the new month |
| `POST /months/YYYY-MM/clear` | `{revision}`, returns the new month |
| `GET /overview?month=YYYY-MM` | The month, the totals of the last twelve months and the first six dated lines of the next month |
| `POST /movements`, `PUT` or `DELETE /movements/:id` | Adds, replaces or deletes a move |
| `POST /pockets`, `PATCH` or `DELETE /pockets/:id` | Adds, changes or deletes a pocket. `starting: {date,amount_cents}` adds a move from `existing` |
| `GET /pockets/:id/history` | The lines and moves of a pocket with its running balance, newest first |

`revision` covers the budget and all recorded income. A stale one returns 409. It is optional for `PATCH`, so single lines can be saved one after the other. Invalid input returns 400 and changes nothing.

### Change lines

```json
{
  "income": [{"asset_id": "lantern-works", "amount_cents": 320000, "day": 25}],
  "costs": [{"id": "rent", "amount_cents": 127000}, {"name": "Vet", "category": "Pets", "amount_cents": 4500}],
  "pockets": [{"pocket_id": "holiday", "amount_cents": null}],
  "wealth": [{"asset_id": "home-loan", "amount_cents": 65000}]
}
```

- `amount_cents: null` removes the line. For income it deletes the data point.
- An existing cost or wealth line changes only in the given fields. `null` clears `day`, `icon` and `property_id`.
- A new cost needs a name, an amount and `category_id` or `category`. A `category` name is matched ignoring case and created when it is missing.
- An income amount updates the data point of that month and keeps its id and notes.
- Income and budget lines are saved together or not at all.
- An amount after an item was closed returns 400.

### Copy or clear one month

Copy replaces the costs, pocket lines, wealth lines and days of the month with those of `from`, which can be any other filled month. It skips archived pockets and items that are closed, archived or hidden in the target month. Income without an entry in the target month gets the amount of the source month. Recorded income is never overwritten. Moves are not copied.

Clear removes the costs, pocket lines, wealth lines and days. Income and moves stay.

### Guards

- A pocket can be archived only when its balance over all months is 0. Restore it before changing its money again.
- A pocket with an amount or a move cannot be deleted. Archive it instead.
- An asset or debt in a wealth line or a move cannot be deleted. Close it instead. Deleting an income source also removes its amounts and days.
- Deleting a cost category needs `reassign_to` when it is in use. All months and moves follow.
- An income source with later amounts, or an asset or debt with later budget amounts or moves, can be closed only after those are removed.
- An item with recorded amounts cannot move between an income category and an asset or debt category. Add a new item instead.
- Deleting the income source used as rent in the planning scenario also removes that link.

## Older data

A budget from an earlier version is converted at startup, or when a full household backup is restored. The code is in [`upgradeBudget.ts`](../server/src/storage/upgradeBudget.ts).

- Every payment becomes a line in each month it was due. A weekly payment becomes one line with the sum of the month. Months more than ten years ahead are filled only when a payment, a change or a target names them.
- Planned income becomes a data point only where none was recorded. Income without a household item gets a new income source.
- Payments for a debt become wealth lines.
- Pocket deposits up to the target become pocket lines, other deposits become moves from `existing`, and withdrawals become moves to `spent`. From the current month on, the line is the full target.

A single `database.yaml` with such a budget cannot be imported, because its income belongs in the other file. Restore a full household backup instead.
