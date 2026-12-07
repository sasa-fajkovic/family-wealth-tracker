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


def receipt_pdf(month):
    lines = ["Lantern Orchard Market", "Fictional purchase receipt", f"Date: {month}-16",
             "Demo basket: fruit and bread", "Total EUR 24.00", "Paid by card"]
    content = "BT /F1 18 Tf 32 270 Td 30 TL\n" + "\nT*\n".join(f"({line}) Tj" for line in lines) + "\nET\n"
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
               "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 310] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
               "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               f"<< /Length {len(content)} >>\nstream\n{content}endstream"]
    document = "%PDF-1.4\n"
    offsets = []
    for index, obj in enumerate(objects, 1):
        offsets.append(len(document))
        document += f"{index} 0 obj\n{obj}\nendobj\n"
    startxref = len(document)
    document += "xref\n0 6\n0000000000 65535 f \n"
    document += "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    return (document + f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{startxref}\n%%EOF\n").encode("ascii")


def create_demo(target, month):
    def when(offset):
        return month_offset(month, offset)

    people = [("aster", "Aster · adult"), ("briar", "Briar · adult"),
              ("clover", "Clover · child"), ("reed", "Reed · child")]
    categories = [("cash", "Cash", "#35736C", 0), ("holdings", "Investments", "#555AA7", 0.03),
                  ("property", "Property", "#AE7848", 0), ("debt", "Mortgage", "#A74D60", 0)]
    inventory = [
        ("aster-cash", "Aster current account", "aster", "cash", [13500, 13900, 14200]),
        ("aster-holdings", "Aster mixed fund", "aster", "holdings", [8800, 9000, 9200]),
        ("briar-cash", "Briar current account", "briar", "cash", [18000, 18200, 18500]),
        ("briar-studio", "Fictional Willow Studio", "briar", "property", [65000, 65000, 65000]),
        ("briar-loan", "Willow Studio mortgage balance", "briar", "debt", [-25000, -25000, -25000]),
        ("clover-cash", "Clover allowance account", "clover", "cash", [44, 49, 54]),
        ("clover-holdings", "Clover index holding", "clover", "holdings", [230, 240, 260]),
        ("reed-cash", "Reed allowance account", "reed", "cash", [32, 38, 42]),
        ("reed-holdings", "Reed index holding", "reed", "holdings", [155, 160, 170]),
    ]
    assets, points = [], [["id", "asset_id", "year_month", "value", "notes", "created_at", "updated_at"]]
    for key, name, owner, category, values in inventory:
        assets.append(dict(id=key, name=name, person_id=owner, category_id=category,
                           projected_yearly_growth=None, created_at=when(-3) + "-01T12:00:00Z"))
        for offset, value in enumerate(values, -3):
            stamp = when(offset) + "-25T12:00:00Z"
            point_id = uuid5(NAMESPACE_URL, f"urn:wealthtrack:demo:observation:{key}:{when(offset)}")
            points.append([str(point_id), key, when(offset), value, "Fictional opening history", stamp, stamp])

    def rule(key, label, bucket, category, eur, day=None, cadence="monthly", start=-3, increase=None):
        terms = dict(effective_from=when(start), label=label, bucket=bucket, category=category, amount_cents=eur * 100)
        if day:
            terms["due"] = dict(day=day, confidence="known")
        revisions = [terms]
        if increase:
            revisions.append(dict(terms, effective_from=when(1), amount_cents=increase * 100))
        return dict(id=key, frequency=cadence, revisions=revisions, exceptions=[])

    rules = [rule("salary", "Lantern Works salary", "income", "Salary", 3200, 25, increase=3320),
             rule("studio-rent", "Willow Studio rent", "income", "Rental income", 480, 4),
             rule("studio-mortgage", "Willow mortgage interest", "fixed", "Housing", 84, 5),
             rule("gym", "Cloudstep gym", "fixed", "Fitness", 32, 12, increase=35),
             rule("library", "Lantern library subscription", "fixed", "Memberships", 18, 31, "quarterly"),
             rule("groceries", "Grocery estimate", "flexible", "Groceries", 210),
             rule("workshop-rent", "Prospective workshop rent", "income", "Rental income", 300, 6, start=4)]
    one_offs = [dict(id="bike", label="Bike service", category="Travel", bucket="fixed", amount_cents=4000,
                     timing=dict(month=month, due=dict(day=19, confidence="estimated")))]
    property_plan = dict(enabled=True, owner_id="briar", deposit_month=when(1), deposit_cents=200000,
                         closing_month=when(3), price_cents=4000000, value_cents=4000000, annual_growth_pct=0,
                         loan_month=when(2), loan_cents=2800000, loan_interest_pct=3, monthly_principal_cents=9000,
                         rent_month=when(4), monthly_rent_cents=0, rent_rule_id="workshop-rent")
    planning = dict(as_of=when(-1), years=2, include_budget=True, cash_pct=50, investment_pct=0, investment_growth_pct=0,
                    cash_asset_ids=[row[0] for row in inventory if row[3] == "cash"], excluded_budget_sources=[],
                    budget_owners=[dict(source="rule:" + r["id"], owner_id="briar" if r["id"].startswith("studio-") else "aster")
                                   for r in rules if r["id"] != "workshop-rent"] + [dict(source="one-off:bike", owner_id="aster")],
                    property=property_plan, vsop=dict(enabled=False, owner_id="aster", month=when(6), payout_cents=150000),
                    transfers=[dict(id="clover-demo-transfer", month=when(1), from_owner="aster", to_owner="clover",
                                    amount_cents=2500, destination="investments")])
    database = dict(persons=[dict(id=k, name=n) for k, n in people],
                    categories=[dict(id=k, name=n, color=c, type="liability" if k == "debt" else "asset",
                                     projected_yearly_growth=g) for k, n, c, g in categories],
                    assets=assets, budget=dict(rules=rules, one_offs=one_offs), planning=planning)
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
    (samples / "orchard-receipt.pdf").write_bytes(receipt_pdf(month))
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
