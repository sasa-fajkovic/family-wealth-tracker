import argparse
import csv
import json
from datetime import date
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5


def month_offset(month, offset):
    year, number = map(int, month.split("-"))
    year, index = divmod(year * 12 + number - 1 + offset, 12)
    return f"{year:04d}-{index + 1:02d}"


def write_csv(path, rows):
    with path.open("x", encoding="utf-8", newline="") as stream:
        csv.writer(stream, lineterminator="\n").writerows(rows)


HISTORY = range(-8, 0)
FILLED = [-6, -5, -4, -3, -2, -1, 0, 2]

PEOPLE = [("aster", "Aster · adult"), ("briar", "Briar · adult"), ("clover", "Clover · child"), ("reed", "Reed · child")]
CATEGORIES = [
    ("cash", "Cash", "asset", "#35736C", "wallet", 0), ("holdings", "Investments", "asset", "#555AA7", "invest", 0.03),
    ("property", "Property", "asset", "#AE7848", "house", 0), ("debt", "Mortgage", "liability", "#A74D60", "bank", 0),
    ("salary", "Salary", "cash-inflow", "#089981", "briefcase", 0), ("rental", "Rental income", "cash-inflow", "#26A69A", "key", 0),
    ("housing", "Housing", "expense", "#387ADC", "house", 0), ("food", "Food", "expense", "#BE8119", "basket", 0),
    ("children", "Children", "expense", "#C7498D", "baby", 0), ("transport", "Transport", "expense", "#2594B6", "car", 0),
    ("memberships", "Memberships", "expense", "#825BCE", "tickets", 0), ("health", "Health", "expense", "#76A944", "health", 0),
]
BALANCES = [
    ("aster-cash", "Aster current account", "aster", "cash", [12600, 12850, 12700, 13100, 13350, 13500, 13900, 14200]),
    ("aster-holdings", "Aster mixed fund", "aster", "holdings", [5300, 5900, 6350, 7250, 7700, 8150, 8800, 9200]),
    ("briar-cash", "Briar current account", "briar", "cash", [17100, 17250, 17600, 17500, 17900, 18000, 18200, 18500]),
    ("briar-studio", "Fictional Willow Studio", "briar", "property", [65000] * 8),
    ("briar-loan", "Willow Studio mortgage balance", "briar", "debt", [-28850, -28300, -27750, -27200, -26650, -26100, -25550, -25000]),
    ("clover-cash", "Clover allowance account", "clover", "cash", [28, 32, 30, 35, 39, 44, 49, 54]),
    ("clover-holdings", "Clover index holding", "clover", "holdings", [80, 105, 130, 150, 185, 210, 235, 260]),
    ("reed-cash", "Reed allowance account", "reed", "cash", [20, 24, 22, 27, 30, 32, 38, 42]),
    ("reed-holdings", "Reed index holding", "reed", "holdings", [40, 60, 75, 95, 115, 130, 155, 170]),
]
INCOME = [
    ("lantern", "Lantern Works", "aster", "salary", 25, [3200] * 7 + [3320]),
    ("comet", "Comet Clinic", "briar", "salary", 28, [2450, 2450, 2450, 2450, 2610, 2450, 2450, 2450]),
    ("studio-rent", "Willow Studio rent", "briar", "rental", 4, [480] * 8),
    ("lantern-bonus", "Lantern Works bonus", "aster", "salary", 25, [0, 0, 0, 900, 0, 0, 0, 0]),
]
COSTS = [
    ("rent", "Rent", "housing", 1, "key", [1250] * 8),
    ("electricity", "Electricity", "housing", 10, "bolt", [88, 91, 95, 102, 108, 104, 95, 95]),
    ("heating", "Heating", "housing", 10, "heat", [70, 85, 110, 140, 155, 140, 110, 110]),
    ("internet", "Internet", "housing", 3, "wifi", [39] * 8),
    ("studio-upkeep", "Studio upkeep", "housing", 5, "tools", [84] * 8),
    ("groceries", "Groceries", "food", None, "basket", [610, 635, 620, 690, 640, 605, 620, 620]),
    ("eating-out", "Eating out", "food", None, "utensils", [140, 180, 155, 210, 120, 165, 160, 160]),
    ("nursery", "Nursery", "children", 2, "baby", [290] * 8),
    ("swimming", "Swimming lessons", "children", 8, "water", [48] * 8),
    ("lunches", "School lunches", "children", None, "bread", [75, 75, 75, 40, 75, 75, 75, 75]),
    ("transit", "Transit passes", "transport", 1, "bus", [98] * 8),
    ("car-insurance", "Car insurance", "transport", 15, "insurance", [62] * 8),
    ("fuel", "Fuel", "transport", None, "fuel", [110, 125, 90, 160, 105, 115, 120, 120]),
    ("gym", "Cloudstep gym", "memberships", 12, "fitness", [32] * 7 + [35]),
    ("streaming", "Lantern streaming", "memberships", 31, "tv", [17] * 8),
    ("pharmacy", "Pharmacy", "health", None, "medicine", [35, 20, 35, 60, 45, 35, 35, 35]),
]
BILLS = [
    ("broadcast-fee", "Broadcast fee", "housing", 15, "radio", 5508, "bills", 3, -5),
    ("home-insurance", "Home insurance", "housing", 20, "insurance", 40200, "bills", 12, 4),
    ("inspection", "Vehicle inspection", "transport", 18, "car", 16500, "car", 24, 2),
    ("dishwasher", "New dishwasher", "housing", 22, "tools", 38000, "repairs", 0, 0),
]
POCKETS = [
    ("emergency", "Emergency fund", "emergency", "#387ADC", "Comet Bank savings", None),
    ("holiday", "Holiday", "beach", "#BE8119", "Comet Bank savings", [350, 350, 350, 350, 400, 400, 400, 400]),
    ("repairs", "Home repairs", "tools", "#825BCE", "Comet Bank savings", [150] * 8),
    ("car", "Car", "car", "#2594B6", "Envelope", [120] * 8),
    ("gifts", "Gifts", "gift", "#C7498D", "Envelope", [60, 60, 60, 120, 60, 60, 60, 60]),
    ("bills", "Bills", "receipt", "#555AA7", "Comet Bank savings", [52] * 8),
]
WEALTH = [("aster-holdings", 26, [500, 500, 500, 400, 500, 500, 500, 500]), ("briar-loan", 5, [650] * 8), ("clover-holdings", None, [25] * 8), ("reed-holdings", None, [25] * 8)]
MOVES = [
    (-6, 1, "existing", "pocket:emergency", 4000, "Savings from before"), (-6, 1, "existing", "pocket:holiday", 600, "Savings from before"),
    (-6, 1, "existing", "pocket:car", 350, "Cash in the envelope"), (-6, 1, "existing", "pocket:bills", 100, "Savings from before"), (-4, 6, "existing", "wealth:aster-holdings", 1000, "Bonus from last year"),
    (-3, 18, "pocket:car", "spent:transport", 420, "New tyres"), (-3, 20, "pocket:gifts", "spent:children", 95, "Clover's birthday"),
    (-2, 14, "pocket:holiday", "spent:transport", 780, "Train tickets to the coast"), (-1, 9, "pocket:repairs", "available", 100, "The boiler repair was cheaper"),
    (-1, 21, "wealth:aster-holdings", "pocket:repairs", 500, "Sold units for the studio roof"), (0, 7, "pocket:emergency", "pocket:holiday", 200, "One more night at the coast"),
    (0, 16, "available", "spent:children", 45, "School trip"),
]


def place(text):
    kind, _, key = text.partition(":")
    if not key:
        return dict(kind=kind)
    return {"kind": kind, "category_id" if kind == "spent" else "id": key}


def bill(key, name, category, day, icon, amount, pocket, every, _):
    return dict(id=key, name=name, category_id=category, amount_cents=amount, icon=icon, day=day, pocket_id=pocket, every=every)


def bills_due(offset):
    return [bill(*row) for row in BILLS if offset == row[-1] or (row[-2] and offset > row[-1] and (offset - row[-1]) % row[-2] == 0)]


def repeats(when):
    return dict(costs=[dict(bill(*row), first=when(row[-1])) for row in BILLS if row[-2]],
                income=[dict(asset_id="lantern-bonus", every=12, first=when(-3), amount_cents=90000, day=25)])


def budget_months(when):
    months = {}
    for index, offset in enumerate(FILLED):
        costs = [dict(id=key, name=name, category_id=category, amount_cents=amounts[index] * 100, icon=icon, **(dict(day=day) if day else {}))
                 for key, name, category, day, icon, amounts in COSTS]
        upkeep = next(line for line in costs if line["id"] == "studio-upkeep")
        upkeep["property_id"] = "briar-studio"
        if not offset:
            upkeep["note"] = "New filters for the workshop"
        wealth = [dict(asset_id=key, amount_cents=amounts[index] * 100, **(dict(day=day) if day else {})) for key, day, amounts in WEALTH]
        saved = [dict(pocket_id=key, amount_cents=amounts[index] * 100) for key, *_, amounts in POCKETS if amounts]
        moved = sum(amount * 100 * ((target == "available") - (source == "available")) for at, _, source, target, amount, _ in MOVES if at == offset)
        left = sum(row[-1][index] * 100 for row in INCOME) + moved - sum(line["amount_cents"] for line in costs + wealth + saved)
        emergency = months[when(0)]["pockets"][0]["amount_cents"] if offset > 0 else left
        months[when(offset)] = dict(**(dict(copied_from=when(FILLED[index - 1])) if index else {}), costs=costs + bills_due(offset),
                                    pockets=[dict(pocket_id="emergency", amount_cents=emergency)] + saved, wealth=wealth,
                                    income_days={key: day for key, _, _, _, day, amounts in INCOME if amounts[index]})
    return months


def create_demo(target, month):
    def when(offset):
        return month_offset(month, offset)

    created = when(HISTORY[0]) + "-01T12:00:00Z"
    linked = {"briar-loan", "studio-rent"}
    assets = [dict(id=key, name=name, person_id=owner, category_id=category, projected_yearly_growth=None, created_at=created,
                   **(dict(property_id="briar-studio") if key in linked else {}), **(dict(expected_end=when(45)) if key == "briar-loan" else {}))
              for key, name, owner, category, *_ in BALANCES + INCOME]
    points = [["id", "asset_id", "year_month", "value", "notes", "created_at", "updated_at"]]
    observations = [(row[0], offset, value, "Fictional opening history") for row in BALANCES for offset, value in zip(HISTORY, row[-1])]
    observations += [(row[0], offset, value, "") for row in INCOME for offset, value in zip(FILLED, row[-1]) if value]
    for key, offset, value, notes in observations:
        stamp = when(min(offset, 0)) + "-25T12:00:00Z"
        points.append([str(uuid5(NAMESPACE_URL, f"urn:wealthtrack:demo:observation:{key}:{when(offset)}")), key, when(offset), value, notes, stamp, stamp])

    budget = dict(version=2, months=budget_months(when),
                  pockets=[dict(id=key, name=name, icon=icon, icon_color=color, kept_in=kept_in) for key, name, icon, color, kept_in, _ in POCKETS],
                  movements=[{"id": str(uuid5(NAMESPACE_URL, f"urn:wealthtrack:demo:move:{month}:{index}")), "date": f"{when(offset)}-{day:02d}",
                              "from": place(source), "to": place(destination), "amount_cents": amount * 100, "note": note}
                             for index, (offset, day, source, destination, amount, note) in enumerate(MOVES)], repeats=repeats(when))
    property_plan = dict(enabled=True, owner_id="briar", deposit_month=when(1), deposit_cents=200000,
                         closing_month=when(3), price_cents=4000000, value_cents=4000000, annual_growth_pct=0,
                         loan_month=when(2), loan_cents=2800000, loan_interest_pct=3, monthly_principal_cents=9000,
                         rent_month=when(4), monthly_rent_cents=30000, rent_asset_id=None)
    planning = dict(as_of=when(-1), years=2, include_budget=True, cash_pct=50, investment_pct=0, investment_growth_pct=0,
                    cash_asset_ids=[row[0] for row in BALANCES if row[3] == "cash"], excluded_budget_sources=[],
                    budget_owners=[dict(source="cost:" + row[0], owner_id="briar" if row[0] in ("studio-upkeep", "nursery") else "aster") for row in COSTS + BILLS],
                    property=property_plan, vsop=dict(enabled=False, owner_id="aster", month=when(6), payout_cents=150000),
                    transfers=[dict(id="clover-demo-transfer", month=when(1), from_owner="aster", to_owner="clover",
                                    amount_cents=2500, destination="investments")])
    database = dict(persons=[dict(id=k, name=n) for k, n in PEOPLE],
                    categories=[dict(id=k, name=n, type=t, color=c, icon=i, projected_yearly_growth=g) for k, n, t, c, i, g in CATEGORIES],
                    assets=assets, budget=budget, planning=planning)
    target.mkdir(mode=0o700)
    data = target / "data"
    samples = target / "samples"
    data.mkdir()
    samples.mkdir()
    with (data / "database.yaml").open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(database, ensure_ascii=False, indent=2) + "\n")
    write_csv(data / "datapoints.csv", points)
    n26 = ["Booking Date,Value Date,Partner Name,Partner Iban,Type,Payment Reference,Account Name,Amount (EUR),Original Amount,Original Currency,Exchange Rate".split(",")]
    for day, merchant, kind, reference, amount in [
        ("12", "Cloudstep gym", "Direct Debit", "Demo membership", "-32.00"),
        ("16", "Lantern Orchard Market", "Card Payment", "Basket, fruit and bread", "-24.00"),
        ("25", "Lantern Works", "Salary", "Demo payroll", "3200.00"),
    ]:
        n26.append([month + "-" + day, month + "-" + day, merchant, "", kind, reference, "Aster demo", amount, "", "", ""])
    write_csv(samples / "aster-n26.csv", n26)
    tr_header = "datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code".split(",")
    tr_row = dict(datetime=month + "-09T12:00:00Z", date=month + "-09", account_type="BROKERAGE", category="Trading",
                  type="BUY", asset_class="Fund", name="Fictional Comet Fund", shares="1", price="15.00", amount="-15.00",
                  fee="0.00", tax="0.00", currency="EUR", description="Demo buy", transaction_id="DEMO-CLOVER-001")
    write_csv(samples / "clover-tr.csv", [tr_header, [tr_row.get(key, "") for key in tr_header]])
    print(f"Fictional demo created for {month} in {target}. Mount {data} and upload files from {samples}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create a fictional household in a new directory.")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--month", default=date.today().strftime("%Y-%m"), help="demo month (YYYY-MM), defaults to this month")
    args = parser.parse_args()
    try:
        anchor = date.fromisoformat(args.month + "-01")
        if not 1001 <= anchor.year <= 9996 or anchor.strftime("%Y-%m") != args.month:
            raise ValueError
    except ValueError:
        parser.error("Choose a month in YYYY-MM format between 1001 and 9996.")
    if anchor > date.today().replace(day=1):
        parser.error("Choose the current month or an earlier month so recorded balances can open the scenario.")
    try:
        create_demo(args.directory, args.month)
    except FileExistsError:
        parser.exit(1, f"Choose a new directory. The path already exists: {args.directory}\n")
