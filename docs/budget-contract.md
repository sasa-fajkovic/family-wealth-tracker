# Monthly budget contract

The budget gives every euro of income a purpose. Each filled month stands alone with its own explicit lines. To start a month, copy another one and change a few numbers: monthly lines come along, and an item that repeats less often is added in the months in which it is due. The shared types are in [`contracts/budget.d.ts`](../contracts/budget.d.ts), the calculation in [`calc/budget.ts`](../server/src/calc/budget.ts), [`calc/repeats.ts`](../server/src/calc/repeats.ts) and [`calc/pockets.ts`](../server/src/calc/pockets.ts).

## Data

The `budget` section of `database.yaml` holds the months, the pockets and the moves. All amounts are nonnegative integer euro cents.

```json
{
  "version": 2,
  "months": {
    "2024-02": {
      "copied_from": "2024-01",
      "costs": [
        {"id": "rent", "name": "Rent", "category_id": "housing", "amount_cents": 125000, "day": 31},
        {"id": "dishwasher", "name": "New dishwasher", "category_id": "housing", "amount_cents": 38000, "every": 0, "note": "Delivery on a Thursday"}
      ],
      "pockets": [{"pocket_id": "holiday", "amount_cents": 40000, "day": 26}, {"pocket_id": "bills", "amount_cents": 1836}],
      "skipped": [{"id": "gym", "name": "Gym", "category_id": "health", "amount_cents": 3000, "day": 3}],
      "wealth": [{"asset_id": "home-loan", "amount_cents": 65000, "day": 5}],
      "income_days": {"lantern-works": 25},
      "income_notes": {"lantern-works": "With overtime"}
    }
  },
  "pockets": [{"id": "holiday", "name": "Holiday", "icon": "beach", "open_from": "2024-01"}, {"id": "bills", "name": "Bills", "open_from": "2023-06"}, {"id": "joint-account", "name": "Joint account", "pays_bills": true, "open_from": "2024-01"}],
  "movements": [{
    "id": "coast", "date": "2024-02-14", "amount_cents": 7800, "note": "Train tickets",
    "from": {"kind": "pocket", "id": "holiday"}, "to": {"kind": "spent", "category_id": "transport"}
  }],
  "repeats": {
    "costs": [{
      "id": "broadcast-fee", "name": "Broadcast fee", "category_id": "housing", "amount_cents": 5508, "day": 15,
      "pocket_id": "bills", "every": 3, "first": "2024-03"
    }],
    "income": [{"asset_id": "lantern-bonus", "every": 12, "first": "2024-11", "amount_cents": 90000, "day": 25}]
  },
  "changes": [{"id": "rent", "from": "2024-09", "amount_cents": 129000}, {"id": "gym", "from": "2024-12", "amount_cents": null}]
}
```

- **Income** amounts are not part of the budget. They are the data points of `cash-inflow` items in `datapoints.csv`. The budget keeps only an optional payment day in `income_days` and an optional note in `income_notes`. A day or a note without a recorded amount in its month is removed. Both move with the amount when its month changes.
- **Costs** use a category of type `expense`. The `id` is unique in its month and stays the same when a month is copied, so the same `id` in two months is the same cost. Its months need not follow each other: a cost that comes back now and then has a just once line in each of its months. `person_id` is the person the cost belongs to; it is left out when the whole household shares the cost. `property_id` links a cost to an asset, such as a home or a car. `payment` is `direct-debit` or `manual`, a payment you start yourself; it is left out when it is neither, such as a card payment. `pocket_id` means the cost is paid from that pocket and not from the income of the month.
- **Skipped** are the repeating costs that are left out of this month only. They keep their values, count in no total and come back in later months. The same `id` is never in `costs` too.
- **Repeats** are the costs and income that are not due every month. See [repeating items](#repeating-items).
- **Changes** are the new amounts of monthly costs from a later month on. See [planned changes](#planned-changes).
- **Pockets** are money with a purpose. `description` is optional text about the pocket. It counts for all its months, unlike the `note` of a pocket line. `open_from` and `closed_at` are the first and the last month of a pocket, and they alone decide in which months it is shown: in all of them, also with a balance of 0. Without `closed_at` it stays open. `person_id` is the person the pocket belongs to; it is left out when the whole household shares the pocket. The month and the history of the pocket then name the person as `owner`, and the net worth of that person counts the money in it. `pays_bills: true` makes it a [pocket for recurring costs](#pockets-for-recurring-costs).
- **Wealth lines** are money to invest or to pay off a debt. They reference an item in an `asset` or `liability` category and never change a recorded balance.
- **Moves** are dated and have a positive amount. `from` is `available`, `existing`, `pocket` or `wealth`. `to` is `available`, `pocket`, `wealth` or `spent`. `available` is the money of that month without a purpose yet. `existing` is money you already had, so it is not income. `to` of kind `wealth` without an `id` is investing and loans in general: the money is kept, not spent. `from` of kind `wealth` always needs the `id` of an item. A move from or to an item changes its value, see [moves and values](#moves-and-values).
- `day` is 1 to 31. It is stored as entered and shown on the last day of a shorter month.
- `note` on a cost, a pocket line or a wealth line, and in `income_notes`, is free text for that month only. A copy or a repeat never brings it along, and an edit of another month never changes it. A removed or replaced line takes its note with it.
- A month is filled when it has a cost, a pocket line or a wealth line. Income with its days and notes or skipped costs alone do not fill a month. A month without lines, skipped costs, days and notes is removed.

### Moves and values

A move from or to an item gets `booked_at`, the time the server saved it first. An edit keeps it and a request cannot send it. A move without `booked_at` was saved before moves counted and never changes a value, also after an edit.

The value of an item in a month is its last recorded balance up to that month plus these moves up to that month:

- moves of a later month than that balance
- moves of the same or an earlier month that were booked after the balance was last saved

So buying for €250 raises the fund by €250 from that month on, also in later months that already have a balance. A balance recorded after that replaces the result. A payment to a debt brings it closer to zero, never above. A closed item keeps the zero of its closing month, and closing an item that moves have emptied records that zero. A changed or deleted move changes the value again.

No balance is written for this. Every view of balances, the summary and the projections add the moves when they read: a month without a recorded balance then has a data point with `derived: true` and an id that starts with `moves:`. It counts as recorded and cannot be deleted, only its move can. Exports and backups hold the recorded balances and the moves separately.

### Repeating items

A line without `every` repeats every month. `every: 0` is just once. 2, 3, 6, 12 and 24 are the months between two payments, and the item then also has an entry in `repeats`. The `id` of a repeating cost is the `id` of its lines.

- An item is due in a month when that month is `first` or a multiple of `every` months after it.
- A repeating item appears in a month only as an explicit line, which a copy, a changed schedule or the first line in an empty month writes. Until then the month shows it as expected.
- A changed amount counts for its month and for later months that are not filled yet. The entry in `repeats` therefore follows an edit only when no later month has the line.
- `since` is the month from which the repeat replaces an item that repeated every month before. Until then the item is still monthly, also in months that are not filled yet.
- Income in `repeats` needs `first` and `amount_cents` unless `every` is 0, which only keeps a copy from repeating it.
- `repeats` is removed when it is empty.

### Planned changes

A monthly cost takes its values from the last filled month. An entry in `changes` gives it another `amount_cents` in month `from` and in the later months that are not filled yet. `null` ends the cost: the month before `from` is its last one. An `id` has at most one entry per month.

`null` also ends a cost that does not repeat every month, when it is stopped or removed. Then `open_costs` does not list it from that month on, until it has a line again. That month lists it in `closed`.

- Only months that are not filled use the changes, and a copy into such a month. A filled month keeps its own lines, and the months after it start from its amounts.
- The latest entry up to a month counts. An end wins over every other entry, so a price planned after the end is there again when the end is taken back.
- The name, day, category and pocket always come from the last filled month.
- `changes` is removed when it is empty.

## Calculation

| Figure | Sum |
| --- | --- |
| `left_cents` | income − costs − pocket lines − wealth lines + moves into `available` − moves out of `available` |
| `costs_cents` | costs paid from income, so without `pocket_id` |
| `from_pockets_cents` | costs paid from pockets |
| `spent_cents` | `costs_cents` + `from_pockets_cents` + moves to `spent` |
| `kept_cents` | income − `spent_cents` |
| `balance_cents` of a pocket | all its lines and moves minus the costs paid from it, up to the end of the month |

In `left_cents`, costs are `costs_cents`: a bill paid from a pocket was already set aside. `left_cents` should be 0. A negative value means that more is planned than the income of the month. A pocket balance can be negative too.

The month page and Home count everything in full, whoever paid for it. They show these sums, which [`fullTotals`](../web/src/utils/budgetAmounts.ts) works out from the month; the fields above keep their meaning:

- Costs: `costs_cents` + `from_pockets_cents`
- Pockets: `pockets_cents`. A pocket with `pays_bills` counts with what stays in it: its line minus the costs of the month that it pays. That can be less than 0.
- Investing & loans: `wealth_cents` + everything in `paid`

Together with moved out they can be more than the income: the difference is what pockets paid, `from_pockets_cents` + everything in `paid`, without the costs that a pocket with `pays_bills` paid. It has no line next to the income; the card "Moves this month" lists it. The shares on Home are parts of everything that goes out and what is left, together 100 %. A move from a pocket to `spent` has no line in the plan, so it is only in the card "Moves this month".

`previous_cents` is the same line in the last filled month before, for income the month before. For a wealth line it includes what pockets paid for the item in that month. It is null without such a line. `copy_from` is the last filled month before, otherwise the next one after. `unbalanced_months` lists the filled months with a `left_cents` other than 0. `uncopied_moves_cents` is what the moves of the month in `copied_from` took out of `available` minus what they brought in: the copy has that much left, because moves are not copied. The ledger lists the plan lines without a day first, then everything by date. An item that shares its name with an item of someone else has its `owner` there, and so has every cost that belongs to a person. Pocket lines of zero are not in the ledger. A cost paid from a pocket goes from the pocket to the cost. A ledger line has the note of its plan line or move, and an empty one without it.

### What comes next

- `later` lists the repeating items without a line in the month. `next` is the first month from then on that has the line, or in which it is due and which is not filled. `change_in` is the month in which to edit the item, so that all months the change is meant for follow and no other month does.
- `monthly_income` lists the `asset_id` of every income source that has an amount in any month and comes along with every copy, so it is not in `repeats`.
- `continued` marks a cost that also has a line in a later filled month, and income that also has an amount in a later month. An edit of such a row without `repeat` changes only its own month.
- `ended` marks a cost that no longer repeats: one with `every` of 2 months or more without its entry in `repeats`, or one with `every: 0` that follows its line of the filled month before, or of the due month before. A just once line that stands alone, also between other just once lines, is not marked.
- `earlier` on a cost or income of the month is the first month before it that is not filled and in which the repeat is due. A change of the repeat changes that month too.
- `expected` holds the income, costs and wealth lines that a copy of the last filled month would bring. Only a month from the current one on has it, and only until it is filled. Income that is already recorded and skipped costs are left out. Without an earlier filled month it holds only the repeating items. The plan shows it in grey, without a copy.
- `skipped` lists the costs that are left out of this month only, as rows like those in `costs`.
- `open_costs` lists the other costs that began by this month and were not stopped or removed, as rows like those in `costs` with an `amount_cents` of 0. These rows are not saved: they do not fill the month and are in no total and not in the ledger. The plan shows them in their category. Costs in `expected` and `skipped` are not listed again. The name, category and the other fields come from the last line of the cost up to this month, or from its entry in `repeats` when no later month has a line. `every` is that of the repeat.
  - A repeating cost is listed when it is not due: from its first line on, and from the current month on also before it.
  - A cost of just once is listed from the month after its line on. One that ended a cost, so with `ended`, is not.
  - A monthly cost is listed only in a gap between its lines. After its last line, a filled month without it means that it was removed.
- `closed` shows what ends in this month and has no amount in it, as `income`, `costs` and `wealth` rows with an `amount_cents` of 0. These rows are not saved: they do not fill the month, are in no total and not in the ledger, and a copy does not bring them. The next month does not have them. The plan strikes their names through.
  - A cost is closed in the month from which it was stopped: the month of its `null` in `changes`, or else the first filled month after its last line. A cost that was only ever just once is listed only when a `null` ends it.
  - An income source is listed in its `closed_at` month when it had an amount before, an asset when an earlier month had money for it.
  - `closed: true` on a row in `income`, `wealth`, `expected` or `open_debts` marks that its item closes in this month. Its amount counts as in any other month. A pocket has the month in `closed_at`.
- `open_debts` lists the debts without a wealth line in the month, as rows like those in `wealth` with an `amount_cents` of 0. A debt is open from the month of its first balance through its `closed_at`. These rows are not saved: they do not fill the month and are in no total and not in the ledger. An amount for one of them in `PATCH` adds its line. The plan shows them under **Investing & loans**.
- `paid` on a wealth line and on an open debt lists the moves of the month from a pocket to that item, by date, with the `id` of the move. They come on top of `amount_cents`, which is planned from the income of the month. No total counts them, because the pocket was filled before: `left_cents` and `wealth_cents` stay the same. The plan shows both parts and their sum.
- `paid_items` lists the other items without a wealth line in the month that a pocket paid for, as rows like those in `open_debts`.
- `next_change` on a monthly cost is the next entry in `changes` with another amount: the month `from` and the `amount_cents`, null for an end. It is there until the next filled month.
- A pocket with monthly or repeating costs has `bills`. `amount_cents` is the amount in the month `next`, with the line of that month when it is filled. `share_cents` is the amount of the repeat divided by `every` and rounded up. `needed_cents` is the sum of the shares.
- `short` says what to add to such a pocket so that it covers all its bills. The balance is followed from the end of the month, or of the last filled month before when the month is not filled, through the next 24 months. Filled months count with their own lines and moves. Months that are not filled count with the bills that a copy brings and with `needed_cents`, or with the carried pocket line when that is larger. `month` is the first month below zero, which can be the shown month itself, and `amount_cents` is the largest amount below zero in all these months. A pocket with `auto` has no `short`.
- `auto: true` marks a pocket whose line the app fills in this month. While the month is not filled, `expected_cents` is the amount that filling it gives.

### Pockets for recurring costs

A pocket with `pays_bills` gets its line from the app in every filled month from the current one on. It is worked out again with every change of the budget. Older months never change and can be edited by hand.

The amount is the larger of these two:

- The sum of the monthly shares of all recurring costs with this `pocket_id`: a monthly cost in full, the others `amount_cents` divided by `every`. Each share is rounded up to a whole euro. Just once costs have no share.
- What keeps the pocket from falling below zero in this and the next 24 months, as in `short`, also rounded up to a whole euro. The months after it count with their own shares, so what is missing is added once, in the first month that can.

A planned new amount in `changes` counts from its month on. An `amount_cents` for such a line and a `share_cents` for one of its costs return 400; `day` and `note` can be set. When `pays_bills` is turned off, the amounts stay and can be edited again.

## API

All paths start with `/api/v1/budget`. Every write needs the `budget` permission, also when it changes income.

| Request | Result |
| --- | --- |
| `GET /` | `{revision,budget}` |
| `GET /months/YYYY-MM` | The month with its totals, income, costs, pockets, wealth lines, ledger, `later`, `expected`, `skipped`, `open_costs`, `closed`, `open_debts` and `paid_items` |
| `PATCH /months/YYYY-MM` | Changes only the named lines, returns the new month |
| `POST /months/YYYY-MM/preview` | Takes the same body as `PATCH` and returns the month as it would be. Saves nothing. The plan uses it to show the amount of a pocket for recurring costs while other amounts are typed |
| `POST /months/YYYY-MM/copy` | `{revision,from}`, returns the new month |
| `POST /months/YYYY-MM/clear` | `{revision}`, returns the new month |
| `GET /overview?month=YYYY-MM` | The month and the totals of the last twelve months |
| `POST /movements`, `PUT` or `DELETE /movements/:id` | Adds, replaces or deletes a move, and with it the [value](#moves-and-values) of the items it names |
| `GET /pockets` | All pockets, closed ones too, without their balances |
| `POST /pockets`, `PATCH` or `DELETE /pockets/:id` | Adds, changes or deletes a pocket. `starting: {date,amount_cents}` adds a move from `existing`. `open_from` is optional for a new pocket. `null` clears `description`, `icon`, `icon_color`, `person_id`, `pays_bills` and `closed_at` |
| `GET /pockets/:id/history` | The lines and moves of a pocket with its running balance, newest first |

`revision` covers the budget and all recorded income. A stale one returns 409. It is optional for `PATCH`, so single lines can be saved one after the other. Invalid input returns 400 and changes nothing.

### Change lines

```json
{
  "income": [{"asset_id": "lantern-works", "amount_cents": 320000, "day": 25}],
  "costs": [
    {"id": "rent", "amount_cents": 127000, "note": "New lease"},
    {"name": "Home insurance", "category": "Housing", "amount_cents": 40200, "pocket": "Bills", "repeat": {"every": 12, "first": "2024-06"}, "share_cents": 3350}
  ],
  "pockets": [{"pocket_id": "holiday", "amount_cents": null}],
  "wealth": [{"asset_id": "home-loan", "amount_cents": 65000}]
}
```

- `amount_cents: null` removes the line. For income it deletes the data point. A cost of just once and one from `open_costs` is then also not listed any more, in this month and the later ones without a line. A repeating cost stays listed: `later: true` stops it.
- `{"id": "flights", "amount_cents": 24000, "add": true}` gives a cost from `open_costs` its line in this month. Its other months and its entry in `repeats` do not change: the line of a repeating cost is just once. Other fields can change too, but not `repeat` or `later`.
- An existing line changes only in the given fields, so `{"id": "rent", "note": "New lease"}` adds just a note. Income needs `amount_cents` as long as the month has no amount. `null` clears `day`, `note`, `icon`, `person_id`, `property_id`, `payment` and `pocket_id`. An empty `note` clears it too.
- A `note` belongs to the line of this month, also when the same edit changes later months. It is ignored when the month has no such line after the edit.
- A new cost needs a name, an amount and `category_id` or `category`. A `category` or `pocket` name is matched ignoring case. Both must exist, an unknown name returns 400.
- An income amount updates the data point of that month and keeps its id and notes.
- Income and budget lines are saved together or not at all.
- An amount after an item was closed returns 400.
- `{"id": "gym", "skip": true}` leaves a repeating cost out of this month only: its line moves to `skipped`, and later months have it again. It also works in a month that is not filled yet and has the cost in `expected`. `skip: false` brings it back. In a filled month that adds the line again. `skip` needs the `id` and goes with no other field.
- `{"id": "gym", "reopen": true}` takes back the end of a cost in `closed`. It removes its `null` from `changes`. A filled month gets a monthly cost again with its last amount, and no later filled month changes. A cost that repeated every 2 months or more gets its entry in `repeats` back. A cost that was only ever just once is back in `open_costs`, without an amount. `reopen` needs the `id` and goes with no other field. Income, assets, debts and pockets open again with `closed_at: null`.
- `{"id": "rent", "amount_cents": 129000, "later": true}` in a month that is not filled yet and has the monthly cost in `expected` plans a new amount from that month on. `amount_cents: null` ends the cost there. The month stays unfilled and earlier months keep their amounts. The amount the cost would have anyway takes the change back. An amount with `later` goes with no other field, and in a filled month it only changes the line.
- `{"id": "flights", "name": "Flights", "category_id": "travel", "amount_cents": 24000, "repeat": {"every": 0}}` adds a cost of other months to this month. It works for any month, also one before the others, and needs the same fields as a new cost. The lines of the other months do not change, also not with another `repeat`; one that repeats is only added where it is due and missing. Without `repeat` the line is monthly.
- Without `add`, a cost id that repeats but has no line in the month changes only the coming months. Income does the same in a month in which it is not due.
- `share_cents` on a cost sets money aside for it: the amount is added to the line of its pocket in this month, and the line is created when it is missing. Copies of the month keep it, and months that are already filled do not change. It must be positive, and the cost needs a pocket and a repeat of 2 months or more.
- The first cost, pocket or wealth line in a month that is not filled, from the current month on, also brings the other repeating items that are due there, costs and income, as a copy would. Monthly lines come only with a copy.

`repeat` changes how often a cost or an income repeats from that month on. Earlier months stay as they are. The exception is an item that already repeats every 2 months or more: earlier months that are not filled follow its only entry in `repeats`.

| `every` | Effect |
| --- | --- |
| 2, 3, 6, 12, 24 | `first` is required, from this month up to `every` − 1 months later. Any other month returns 400. Later filled months get the line where it is due, keep its values where it exists and lose it where it is not due |
| 1 | Every month again. Later lines stay |
| 0 | Just once. Later lines are removed, except those that are just once themselves |

Later lines that are just once themselves keep their values and stay with every `repeat`, also 1 to 24. Only `later: true` removes them.

Income changes in the same way, but later amounts up to the current month stay, and `every` 0 or 1 removes no amounts. A schedule that is already in place counts as an edit of the other fields. When it brings a missing line back to a filled month and a later filled month has the line, only this month gets the values. A new schedule for an existing cost does not fill a month that is still empty: the copy adds the line there.

`later: true` together with `amount_cents: null` stops the repeating and removes the line from this and all later months. Together with `repeat: {"every": 0}` the line stays in this month and is removed from all later ones. Later income up to the current month stays. In a filled month both also remove the planned changes of the cost from that month on, and so does another `repeat` than every month. The end of a cost that does not repeat every month is kept in `changes`, so the earlier months still list it.

### Copy or clear one month

Copy replaces the costs, pocket lines and wealth lines of the month with those of `from`, which can be any other filled month, earlier or later. A repeating item is added only when it is due in the target month, also when `from` does not have it, and just once is left out. Copy skips pockets that are not open in the target month and items that are closed, archived or hidden in it. Income without an entry in the target month gets the amount of the source month. Recorded income is never overwritten and keeps its note, and its day unless the copy brings one. A cost keeps its pocket when that is open in the target month. Moves and the notes of `from` are not copied. A cost that is skipped in the target month stays skipped, and one that is skipped in `from` comes along when it repeats every month.

Clear removes the costs, pocket lines, wealth lines, days and notes. Income, moves and skipped costs stay. From the current month on, the month then shows its repeating items as expected again. To end one of them, stop it in the first month that should not have it.

### Guards

- A line, move or cost of a pocket outside its months returns 400. Set `open_from` earlier or `closed_at` to `null` first.
- `open_from` cannot be later than the first month with an amount, a move or a cost of the pocket.
- A pocket can be closed only when its balance at the end of `closed_at` is 0, nothing follows after that month and no repeating cost is paid from it.
- A pocket with an amount, a move or a cost cannot be deleted. Close it instead.
- An asset or debt in a wealth line or a move cannot be deleted. Close it instead. Deleting an income source also removes its amounts, days, notes and repeats, and needs a confirmation when it has any amount or repeat.
- Deleting a cost category needs `reassign_to` when it is in use. All months, moves and repeats follow.
- Deleting a person needs `reassign_to` when items, costs or pockets belong to them. All months, repeats and pockets follow.
- An income source with later amounts, or an asset or debt with later budget amounts or moves, can be closed only after those are removed.
- An item with recorded or repeating amounts cannot move between an income category and an asset or debt category. Add a new item instead.

## Older data

A budget from an earlier version is converted at startup, or when a full household backup is restored. The code is in [`upgradeBudget.ts`](../server/src/storage/upgradeBudget.ts). An earlier version of the app does not start with a file that was converted or that has a repeating item, a planned change, a skipped cost, a cost or a pocket of one person, a cost paid from a pocket, a note on a line, a day on a pocket line, the months of a pocket, a pocket for recurring costs, a move to investing and loans in general or an expected end of a debt, so going back needs the backup made before the upgrade.

- Every payment becomes a line in each month it was due. A weekly payment becomes one line with the sum of the month. Months more than ten years ahead are filled only when a payment, a change or a target names them.
- Planned income becomes a data point only where none was recorded. Income without a household item gets a new income source.
- Payments for a debt become wealth lines.
- Pocket deposits up to the target become pocket lines, other deposits become moves from `existing`, and withdrawals become moves to `spent`. From the current month on, the line is the full target.

A single `database.yaml` with such a budget cannot be imported, because its income belongs in the other file. Restore a full household backup instead.
