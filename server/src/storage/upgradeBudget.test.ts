import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'
import type { Database, DataPoint } from '../models/index.js'

const root = await mkdtemp(join(tmpdir(), 'wt-upgrade-'))
const yamlPath = join(root, 'database.yaml')
const csvPath = join(root, 'datapoints.csv')
process.env.DATA_FILE = yamlPath
process.env.DATA_POINTS_FILE = csvPath
process.env.LOGS_DIR = join(root, 'logs')
const { bootstrapDatabase } = await import('../bootstrap.js')
const { budgetMonth, pocketHistory } = await import('../calc/budget.js')
const { readBudget } = await import('../calc/budgetData.js')
const { monthReview } = await import('../calc/monthReview.js')
const { plannedRows } = await import('../calc/plannedRows.js')
const { validateDatabase, validatePoints } = await import('../models/validation.js')
const { digest } = await import('../util/digest.js')
const { decodeDataPoints, encodeDataPoints } = await import('./csv.js')
const { readDbAndDataPoints, TRANSACTION_PATH } = await import('./index.js')
const { hasOldBudget, upgradeHousehold } = await import('./upgradeBudget.js')
const { encodeDatabase, MAX_YAML_BYTES } = await import('./yaml.js')
after(() => rm(root, { recursive: true, force: true }))

const time = '2026-01-01T00:00:00Z'
const NOW = '2026-08'
const months = Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
function point(asset_id: string, year_month: string, value: number): DataPoint {
  return { id: `${asset_id}-${year_month}`, asset_id, year_month, value, notes: 'payslip', created_at: time, updated_at: time }
}
const points = [point('lantern', '2026-02', 3100.5), point('lantern', '2026-04', 0), point('home-loan', '2026-01', -90000), point('fund', '2026-01', 12000)]
const known = (day: number) => ({ due: { day, confidence: 'known' } })
const match = (occurrence_id: string, plan_month: string) => ({ kind: 'occurrence', occurrence_id, plan_month })
const statement = { provider: 'n26', account_id: 'joint', owner_id: 'alex' }
const loanPayment = {
  ...statement, id: digest(['loan-row', 1]), identity: 'a'.repeat(64), payload_hash: 'b'.repeat(64), ordinal: 1, transaction_id: null, date: '2026-03-05',
  amount_cents: -80000, label: 'Home loan', currency: 'EUR', amount_text: '-800.00', account_name: 'Joint', type: 'Transfer', reference: '', counterparty: '',
  booked_at: null, value_date: null, issue: null, activity: 'cash',
  decision: { kind: 'split', parts: [
    { amount_cents: 60000, target: match('rule:loan:2026-03', '2026-03') }, { amount_cents: 20000, target: match('rule:groceries:2026-03-06', '2026-03') },
  ] },
  matches: [
    { occurrence_id: 'rule:loan:2026-03', plan_month: '2026-03', label: 'Home loan', category: 'Loans', bucket: 'fixed' },
    { occurrence_id: 'rule:groceries:2026-03-06', plan_month: '2026-03', label: 'Groceries', category: 'Food', bucket: 'flexible' },
  ],
}
loanPayment.id = digest([loanPayment.identity, 1])

const willow = {
  persons: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }],
  categories: [
    { id: 'salary', name: 'Salary', type: 'cash-inflow', color: '#089981', projected_yearly_growth: 0 },
    { id: 'rentals', name: 'Rent', type: 'cash-inflow', color: '#26a69a', projected_yearly_growth: 0 },
    { id: 'funds', name: 'Funds', type: 'asset', color: '#825bce', projected_yearly_growth: 0 },
    { id: 'homes', name: 'Homes', type: 'asset', item_role: 'property', color: '#7583df', projected_yearly_growth: 0 },
    { id: 'loans', name: 'Loans', type: 'liability', color: '#dc5d57', projected_yearly_growth: 0 },
  ],
  assets: [['lantern', 'Lantern Works', 'salary'], ['fund', 'World Fund', 'funds'], ['cottage', 'Cottage', 'homes'], ['home-loan', 'Home Loan', 'loans']]
    .map(([id, name, category_id]) => ({ id, name, category_id, person_id: 'alex', projected_yearly_growth: null, created_at: time })),
  expenses: [{ id: 'food-item', name: 'Groceries', category: 'Food', icon: 'basket' }],
  budget: {
    category_icons: [{ section: 'costs', name: 'Home', icon: 'house' }, { section: 'income', name: 'Side work', icon: 'tools' }],
    cost_categories: [{ name: 'Pets', effective_from: '2026-01' }, { name: 'Old', effective_from: '2026-01', end_from: '2026-02' }],
    origins: { '2026-02': { kind: 'copy', from: '2026-01', carry: true } },
    rules: [
      { id: 'pay', asset_id: 'lantern', frequency: 'monthly', exceptions: [{ month: '2026-03', skip: true }], revisions: [
        { effective_from: '2026-01', label: 'Lantern Works', category: 'Salary', bucket: 'income', amount_cents: 300000, ...known(25) },
        { effective_from: '2026-05', label: 'Lantern Works', category: 'Salary', bucket: 'income', amount_cents: 320000, ...known(25) },
      ] },
      { id: 'tenant', frequency: 'monthly', exceptions: [], revisions: [{ effective_from: '2026-02', label: 'Garden flat', category: 'rent', bucket: 'income', amount_cents: 65000, ...known(1) }] },
      { id: 'workshop', icon: 'coins', frequency: 'quarterly', exceptions: [], revisions: [{ effective_from: '2026-01', label: 'Workshop', category: 'Side work', bucket: 'income', amount_cents: 20000 }] },
      { id: 'rent', frequency: 'monthly', exceptions: [{ month: '2026-04', amount_cents: 121000, timing: { month: '2026-05', ...known(2) } }], revisions: [
        { effective_from: '2026-01', label: 'Rent', category: 'Home', bucket: 'fixed', amount_cents: 120000, property_id: 'cottage', ...known(31) },
        { effective_from: '2026-06', label: 'Rent and garage', category: 'Home', bucket: 'fixed', amount_cents: 125000, property_id: 'cottage', ...known(31) },
      ] },
      { id: 'groceries', expense_id: 'food-item', frequency: 'weekly', first_date: '2026-01-02', pauses: [{ from: '2026-07', until: '2026-08' }], exceptions: [],
        revisions: [{ effective_from: '2026-01', label: 'Groceries', category: 'Food', bucket: 'flexible', amount_cents: 9000 }] },
      { id: 'insurance', frequency: 'quarterly', exceptions: [{ month: '2026-05', skip: true }], revisions: [{ effective_from: '2026-02', label: 'Insurance', category: 'home', bucket: 'fixed', amount_cents: 30000, ...known(15) }] },
      { id: 'club', frequency: 'yearly', end_from: '2026-12', exceptions: [], revisions: [{ effective_from: '2026-03', label: 'Climbing club', category: 'Fun', bucket: 'flexible', amount_cents: 6000 }] },
      { id: 'loan', asset_id: 'home-loan', frequency: 'monthly', exceptions: [{ month: '2026-02', amount_cents: 100000 }], revisions: [{ effective_from: '2026-01', label: 'Home Loan', category: 'Loans', bucket: 'fixed', amount_cents: 80000, ...known(5) }] },
    ],
    one_offs: [
      { id: 'boiler', label: 'Boiler service', category: 'Home', bucket: 'fixed', amount_cents: 45000, timing: { month: '2026-03', ...known(12) } },
      { id: 'bonus', label: 'Bonus', category: 'Salary', bucket: 'income', amount_cents: 50000, timing: { month: '2026-06' } },
      { id: 'trip', label: 'Coast trip', category: 'Fun', bucket: 'flexible', amount_cents: 90000, timing: { month: '2026-11' } },
    ],
    pockets: [
      { id: 'holiday', name: 'Holiday', targets: [{ month: '2026-01', amount_cents: 20000 }, { month: '2026-04', amount_cents: 25000 }],
        overrides: [{ month: '2026-02', skip: true }, { month: '2026-06', amount_cents: 30000 }, { month: '2026-10', amount_cents: 5000 }],
        movements: [
          { id: 'jan', date: '2026-01-03', amount_cents: 20000, note: '' }, { id: 'gift', date: '2026-02-10', amount_cents: 5000, note: 'Gift' },
          { id: 'mar', date: '2026-03-05', amount_cents: 15000, note: '' }, { id: 'train', date: '2026-03-20', amount_cents: -12000, note: 'Train tickets' },
          { id: 'apr', date: '2026-04-02', amount_cents: 30000, note: 'Bonus share' }, { id: 'aug', date: '2026-08-04', amount_cents: 10000, note: '' },
        ] },
      { id: 'car', name: 'Car', targets: [{ month: '2026-01', amount_cents: 5000 }], overrides: [], archives: [{ from: '2026-05' }],
        movements: [{ id: 'jan', date: '2026-01-10', amount_cents: 5000, note: '' }, { id: 'tyres', date: '2026-04-01', amount_cents: -5000, note: 'Tyres' }] },
      { id: 'bike', name: 'Bike', targets: [{ month: '2026-02', amount_cents: 1000 }], overrides: [], archives: [{ from: '2026-03' }],
        movements: [{ id: 'bike-first', date: '2026-02-02', amount_cents: 1000, note: '' }] },
    ],
  },
  planning: { as_of: '2026-08', years: 5, property: { enabled: false, owner_id: null as string | null, rent_rule_id: 'tenant' },
    budget_owners: [{ source: 'rule:tenant', owner_id: 'sam' }, { source: 'rule:loan', owner_id: 'alex' }, { source: 'rule:rent', owner_id: null }, { source: 'rule:gone', owner_id: 'sam' }] },
  review: {
    manual: [
      { id: 'rule:rent:2026-04', occurrence_id: 'rule:rent:2026-04', plan_month: '2026-05', label: 'Rent', category: 'Home', bucket: 'fixed', amount_cents: 121000, date: '2026-05-02' },
      { id: 'rule:groceries:2026-01-02', occurrence_id: 'rule:groceries:2026-01-02', plan_month: '2026-01', label: 'Groceries', category: 'Food', bucket: 'flexible', amount_cents: 8800, date: '2026-01-02' },
      { id: 'rule:groceries:2026-01-09', occurrence_id: 'rule:groceries:2026-01-09', plan_month: '2026-01', label: 'Groceries', category: 'Food', bucket: 'flexible', amount_cents: 9100, date: '2026-01-09' },
      { id: 'late-fee', label: 'Late fee', category: 'Home', bucket: 'fixed', amount_cents: 500, date: '2026-02-01' },
    ],
    categories: [{ month: '2026-01', category: 'Food', mode: 'items', total_cents: null, covered_occurrence_ids: ['rule:groceries:2026-01-16', 'rule:groceries:2026-01-23'] }],
    sources: [loanPayment],
    imports: [{ ...statement, id: 'c'.repeat(64), choices_hash: 'd'.repeat(64), row_count: 1, rows: [{ row: 2, source_id: loanPayment.id, payload_hash: loanPayment.payload_hash }] }],
  },
}

function upgraded(source: unknown = willow, recorded = points) {
  const result = upgradeHousehold(source, recorded, NOW)
  const db = validateDatabase(result.db)
  validatePoints(result.points, db)
  return { db, points: result.points, data: readBudget(db, result.points) }
}

test('costs, income and debt payments of every month keep their totals', () => {
  const source = structuredClone(willow)
  const { db, data } = upgraded()
  assert.deepEqual(willow, source)
  assert.deepEqual(Object.keys(db.budget!.months), months)
  const totals = months.map(month => budgetMonth(data, month).totals)
  assert.deepEqual(totals.map(row => row.costs_cents), [165000, 186000, 207000, 36000, 286000, 161000, 125000, 191000, 161000, 170000, 281000])
  assert.deepEqual(totals.map(row => row.income_cents), [320000, 375050, 65000, 85000, 385000, 435000, 405000, 385000, 385000, 405000, 385000])
  assert.deepEqual(totals.map(row => row.wealth_cents), [80000, 100000, ...Array(9).fill(80000)])
  assert.equal(budgetMonth(data, '2026-12').filled, false)
})

test('each old payment becomes one plain line with its day, icon and property', () => {
  const { db, data } = upgraded()
  const may = budgetMonth(data, '2026-05')
  assert.deepEqual(may.costs.map(row => [row.id, row.name, row.amount_cents, row.date, row.property_id]), [
    ['rent', 'Rent', 120000, '2026-05-31', 'cottage'], ['rent-2', 'Rent', 121000, '2026-05-02', 'cottage'], ['groceries', 'Groceries', 45000, null, undefined],
  ])
  assert.deepEqual([may.costs[2].icon, may.costs[0].category_icon], ['basket', 'house'])
  assert.deepEqual(budgetMonth(data, '2026-02').costs[0].date, '2026-02-28')
  assert.equal(db.budget!.months['2026-02'].costs[0].day, 31)
  assert.deepEqual(budgetMonth(data, '2026-06').costs[0].name, 'Rent and garage')
  assert.deepEqual(budgetMonth(data, '2026-11').costs.map(row => row.id), ['rent', 'groceries', 'insurance', 'trip'])
  assert.deepEqual(may.wealth.map(row => [row.asset_id, row.date]), [['home-loan', '2026-05-05']])
  assert.deepEqual(may.income.map(row => [row.name, row.date]), [['Lantern Works', '2026-05-25'], ['Garden flat', '2026-05-01']])
  assert.deepEqual(db.categories.filter(c => c.type === 'expense').map(c => [c.name, c.icon]), [['Pets', undefined], ['Home', 'house'], ['Food', undefined], ['Fun', undefined]])
  assert.ok(!('expenses' in db))
})

test('income only gets the points that were missing, and unlinked income gets its own source', () => {
  const { db, points: all } = upgraded()
  assert.deepEqual(all.slice(0, points.length), points)
  const lantern = all.filter(p => p.asset_id === 'lantern').map(p => [p.year_month, p.value]).sort()
  assert.deepEqual(lantern, [['2026-01', 3000], ['2026-02', 3100.5], ['2026-04', 0], ...['05', '06', '07', '08', '09', '10', '11'].map(month => ['2026-' + month, 3200])])
  const created = db.assets.slice(willow.assets.length).map(({ name, person_id, category_id, icon }) => [name, person_id, db.categories.find(c => c.id === category_id)!.name, icon])
  assert.deepEqual(created, [['Workshop', 'alex', 'Side work', 'coins'], ['Garden flat', 'sam', 'Rent', undefined], ['Bonus', 'alex', 'Salary', undefined]])
  assert.equal(db.categories.find(c => c.name === 'Side work')?.icon, 'tools')
  assert.equal(all.find(p => p.asset_id === 'bonus')?.value, 500)

  const second = { ...willow, assets: [...willow.assets, { ...willow.assets[0], id: 'flat', name: 'garden FLAT', category_id: 'rentals', person_id: 'sam' }] }
  const reused = upgraded(second, [...points, point('flat', '2026-03', 700)])
  assert.ok(!reused.db.assets.some(asset => asset.name === 'Garden flat'))
  assert.deepEqual(reused.points.filter(p => p.asset_id === 'flat').slice(0, 3).map(p => p.value), [700, 650, 650])

  const landlord = upgraded({ ...willow, planning: { ...willow.planning, budget_owners: [], property: { ...willow.planning.property, owner_id: 'sam' } } })
  assert.equal(landlord.db.assets.find(asset => asset.id === 'garden-flat')?.person_id, 'sam')

  const { persons: _persons, planning: _planning, review: _review, assets: _assets, budget, ...rest } = willow
  const alone = upgraded({ ...rest, persons: [], assets: [], budget: { rules: [budget.rules[1]], one_offs: [] } }, [])
  assert.deepEqual([alone.db.persons, alone.db.assets[0].person_id], [[{ id: 'household', name: 'Household' }], 'household'])
})

test('pockets keep their balances, notes and history', () => {
  const { db, data } = upgraded()
  const balance = (id: string) => months.map(month => budgetMonth(data, month).pockets.find(row => row.id === id)?.balance_cents)
  assert.deepEqual(balance('holiday'), [20000, 25000, 28000, 58000, 58000, 58000, 58000, 83000, 108000, 113000, 138000])
  assert.deepEqual(balance('bike'), [undefined, ...Array(10).fill(1000)])
  assert.deepEqual(balance('car').slice(0, 5), [5000, 5000, 5000, 0, undefined])
  assert.deepEqual(db.budget!.pockets, [
    { open_from: '2026-01', id: 'holiday', name: 'Holiday' }, { open_from: '2026-01', id: 'car', name: 'Car', closed_at: '2026-04' }, { open_from: '2026-02', id: 'bike', name: 'Bike' },
  ])
  assert.deepEqual(months.map(month => db.budget!.months[month].pockets.find(line => line.pocket_id === 'holiday')?.amount_cents),
    [20000, undefined, 15000, 25000, undefined, undefined, undefined, 25000, 25000, 5000, 25000])
  assert.deepEqual(db.budget!.movements.map(({ id, from, to, amount_cents, note }) => [id, from.kind, to.kind, amount_cents, note]), [
    ['gift', 'existing', 'pocket', 5000, 'Gift'], ['train', 'pocket', 'spent', 12000, 'Train tickets'], ['apr', 'existing', 'pocket', 5000, 'Bonus share'],
    ['tyres', 'pocket', 'spent', 5000, 'Tyres'],
  ])
  assert.equal(pocketHistory(data, 'car')?.lines[0].balance_cents, 0)
})

test('the review follows its payments to the new ids', () => {
  const { db } = upgraded()
  assert.ok(!('planning' in db))
  assert.deepEqual(db.review!.manual.map(row => [row.id, row.occurrence_id, row.plan_month, row.amount_cents]), [
    ['cost:rent-2:2026-05', 'cost:rent-2:2026-05', '2026-05', 121000], ['cost:groceries:2026-01', 'cost:groceries:2026-01', '2026-01', 8800],
    ['rule-groceries-2026-01-09', undefined, undefined, 9100], ['late-fee', undefined, undefined, 500],
  ])
  assert.deepEqual(db.review!.categories[0].covered_occurrence_ids, ['cost:groceries:2026-01'])
  assert.deepEqual(db.review!.sources[0].matches.map(row => row.occurrence_id), ['wealth:home-loan:2026-03', 'cost:groceries:2026-03'])
})

test('a plan of the removed "What if?" page is dropped from current data', () => {
  const { db, points: all } = upgraded()
  assert.deepEqual(upgradeHousehold({ ...db, planning: willow.planning }, all, NOW), { db, points: all })
})

test('account details of a person are dropped from current and older data', () => {
  const accounts = [{ kind: 'trading', number: 'M-1' }]
  const { db, points: all } = upgraded()
  const [first, ...others] = db.persons
  assert.deepEqual(upgradeHousehold({ ...db, persons: [{ ...first, accounts }, ...others] }, all, NOW), { db, points: all })
  const old = upgraded({ ...willow, persons: willow.persons.map(person => ({ ...person, accounts })) })
  assert.deepEqual(old.db.persons, db.persons)
})

test('new, missing and empty budgets need no upgrade', () => {
  const { db, points: all } = upgraded()
  const again = upgradeHousehold(db, all, NOW)
  assert.equal(again.db, db)
  assert.equal(again.points, all)
  const { budget: _budget, planning: _planning, review: _review, expenses: _expenses, ...plain } = willow
  assert.equal(upgradeHousehold(plain, points, NOW).db, plain)
  const empty = { ...plain, budget: { rules: [], one_offs: [] } }
  assert.deepEqual([hasOldBudget(empty), hasOldBudget(willow), hasOldBudget(db), hasOldBudget(plain)], [false, true, false, false])
  assert.deepEqual(upgradeHousehold(empty, points, NOW), { db: plain, points })
  assert.throws(() => upgradeHousehold({ ...willow, budget: { rules: [{ id: 'broken' }], one_offs: [] } }, points, NOW), /budget\.rules\.0/)
})

test('a very long plan is limited to 600 months around today', () => {
  const rule = willow.budget.rules[4]
  const far = { ...willow, planning: undefined, review: undefined, budget: { rules: [{ ...rule, first_date: '1930-01-03', pauses: [], revisions: [{ ...rule.revisions[0], effective_from: '1930-01' }] }], one_offs: [] } }
  const keys = Object.keys(upgraded(far).db.budget!.months)
  assert.deepEqual([keys.length, keys.at(-1)], [600, NOW])
})

test('a payment far in the future adds only its own month', () => {
  const costs = Array.from({ length: 60 }, (_, i) => ({ id: 'cost-' + i, frequency: 'monthly', exceptions: [], revisions: [{ effective_from: '2024-01', label: 'Monthly cost ' + i, category: 'Home', bucket: 'fixed', amount_cents: 1000 + i, ...known(5) }] }))
  const roof = { ...willow.budget.one_offs[0], id: 'roof', timing: { month: '2073-12' } }
  const { db } = upgraded({ ...willow, planning: undefined, review: undefined, budget: { rules: costs, one_offs: [roof] } })
  assert.deepEqual(Object.keys(db.budget!.months).slice(-2), ['2036-08', '2073-12'])
  assert.equal(db.budget!.months['2073-12'].costs.at(-1)?.id, 'roof')
  assert.ok(Buffer.byteLength(encodeDatabase(db)) < MAX_YAML_BYTES)
})

test('reviewed categories take the spelling of the category in the budget', () => {
  const pets = { month: '2026-02', mode: 'items', total_cents: null }
  const review = {
    ...willow.review, manual: [...willow.review.manual, { id: 'snack', label: 'Snack', category: 'food', bucket: 'flexible', amount_cents: 300, date: '2026-03-02' }],
    categories: [{ month: '2026-01', category: 'food', mode: 'total', total_cents: 40000 }, { ...pets, category: 'pets' }, { ...pets, category: 'PETS' }],
    sources: [{ ...loanPayment, matches: loanPayment.matches.map(row => ({ ...row, category: row.category.toUpperCase() })) }],
  }
  const { db, points: all } = upgraded({ ...willow, review })
  assert.deepEqual(db.review!.categories.map(row => row.category), ['Food', 'pets', 'PETS'])
  assert.deepEqual([db.review!.manual.at(-1)?.category, db.review!.sources[0].matches.map(row => row.category)], ['Food', ['LOANS', 'Food']])
  const { categories } = monthReview(plannedRows(db, all), db.review!, '2026-01')
  assert.deepEqual(categories.map(row => [row.category, row.actual_cents, row.planned_cents]), [['Food', 40000, 45000]])
})

test('startup upgrades both files once and keeps the result', async () => {
  await writeFile(yamlPath, stringify(willow))
  await writeFile(csvPath, encodeDataPoints(points))
  await bootstrapDatabase()
  await assert.rejects(access(TRANSACTION_PATH), { code: 'ENOENT' })
  const kept = await Promise.all((await readdir(join(root, 'snapshots'), { recursive: true })).filter(name => /\.(yaml|csv)$/.test(name)).map(name => readFile(join(root, 'snapshots', name), 'utf8')))
  assert.deepEqual(kept.sort(), [stringify(willow), encodeDataPoints(points)].sort())
  const { db, dataPoints } = await readDbAndDataPoints()
  assert.equal(db.budget?.version, 2)
  assert.equal(parse(await readFile(yamlPath, 'utf8')).expenses, undefined)
  assert.ok(decodeDataPoints(await readFile(csvPath, 'utf8')).length > points.length)
  assert.equal(budgetMonth(readBudget(db, dataPoints), '2026-04').totals.income_cents, 85000)
  const files = [await readFile(yamlPath, 'utf8'), await readFile(csvPath, 'utf8')]
  await bootstrapDatabase()
  assert.deepEqual([await readFile(yamlPath, 'utf8'), await readFile(csvPath, 'utf8')], files)
})

test('a save of the older version that was interrupted is finished before the upgrade', async () => {
  const before = { yaml: stringify({ ...willow, budget: undefined, planning: undefined, review: undefined }), csv: encodeDataPoints([]) }
  const pending = { version: 1, targets: { yaml: yamlPath, csv: csvPath }, before, after: { yaml: stringify(willow), csv: encodeDataPoints(points) } }
  await writeFile(yamlPath, before.yaml)
  await writeFile(csvPath, before.csv)
  await writeFile(TRANSACTION_PATH, JSON.stringify({ ...pending, hash: createHash('sha256').update(JSON.stringify(pending)).digest('hex') }))
  await bootstrapDatabase()
  const { db, dataPoints } = await readDbAndDataPoints()
  assert.equal(budgetMonth(readBudget(db, dataPoints), '2026-02').totals.income_cents, 375050)
})

test('where a pocket is kept becomes the note of its months from now on, or of its last month', () => {
  const line = (pocket_id: string, note?: string) => ({ pocket_id, amount_cents: 1000, ...(note && { note }) })
  const month = (...pockets: ReturnType<typeof line>[]) => ({ costs: [], pockets, wealth: [] })
  const budget = {
    version: 2, movements: [],
    months: { '2026-07': month(line('trip'), line('car')), '2026-08': month(line('trip', 'Tickets')), '2026-09': month(line('trip')) },
    pockets: [{ id: 'trip', name: 'Trip', kept_in: 'Envelope' }, { id: 'car', name: 'Car', kept_in: 'Comet Bank' }, { id: 'gifts', name: 'Gifts' }],
  }
  const { db } = upgradeHousehold({ persons: [], categories: [], assets: [], budget }, [], NOW)
  assert.deepEqual((db as { budget: unknown }).budget, {
    ...budget, pockets: [{ open_from: '2026-07', id: 'trip', name: 'Trip' }, { open_from: '2026-07', id: 'car', name: 'Car' }, { open_from: NOW, id: 'gifts', name: 'Gifts' }],
    months: { '2026-07': month(line('trip'), line('car', 'Comet Bank')), '2026-08': month(line('trip', 'Tickets, Envelope')), '2026-09': month(line('trip', 'Envelope')) },
  })
  assert.equal(upgradeHousehold(db, [], NOW).db, db)
})

test('pockets get the months they were used in, archived ones are closed, and no amount changes', () => {
  const line = (pocket_id: string, amount_cents: number) => ({ pocket_id, amount_cents })
  const month = (pockets: ReturnType<typeof line>[], costs: object[] = []) => ({ costs, pockets, wealth: [] })
  const cost = { id: 'tent', name: 'Tent', category_id: 'home', amount_cents: 700 }
  const repeat = { ...cost, id: 'fee', every: 12, first: '2027-01' }
  const budget = {
    version: 2, repeats: { income: [], costs: [{ ...repeat, pocket_id: 'trip' }, { ...repeat, id: 'club', pocket_id: 'car' }] },
    movements: [{ id: 'm', date: '2026-02-09', from: { kind: 'existing' }, to: { kind: 'pocket', id: 'trip' }, amount_cents: 200, note: '' }],
    months: {
      '2026-01': month([line('trip', 0), line('car', 100)]), '2026-04': month([line('trip', 500), line('car', 0)]),
      '2026-06': month([line('car', 0)], [{ ...cost, pocket_id: 'trip' }]), '2026-07': month([line('trip', 0), line('gifts', 0)]),
    },
    pockets: [{ id: 'trip', name: 'Trip', archived: true }, { id: 'car', name: 'Car', archived: true }, { id: 'gifts', name: 'Gifts' }, { id: 'old', name: 'Old', archived: true }],
  }
  const db = upgradeHousehold({ persons: [], categories: [{ id: 'home', name: 'Home', type: 'expense', color: '#387adc', projected_yearly_growth: 0 }], assets: [], budget }, [], NOW).db as Database
  assert.deepEqual(db.budget!.pockets.map(({ id, open_from, closed_at }) => [id, open_from, closed_at]), [
    ['trip', '2026-02', '2026-06'], ['car', '2026-01', undefined], ['gifts', NOW, undefined], ['old', NOW, NOW],
  ])
  assert.ok(db.budget!.pockets.every(pocket => !('archived' in pocket)))
  assert.deepEqual(db.budget!.repeats!.costs.map(row => row.pocket_id), [undefined, 'car'])
  assert.deepEqual(Object.entries(db.budget!.months).map(([key, { pockets }]) => [key, pockets.map(row => [row.pocket_id, row.amount_cents])]), [
    ['2026-01', [['car', 100]]], ['2026-04', [['trip', 500], ['car', 0]]], ['2026-06', [['car', 0]]],
  ])
  const data = readBudget(db, [])
  assert.deepEqual(['2026-02', '2026-04', '2026-06', '2026-08'].map(key => budgetMonth(data, key).pockets.map(row => [row.id, row.balance_cents])), [
    [['trip', 200], ['car', 100]], [['trip', 700], ['car', 100]], [['trip', 0], ['car', 100]], [['car', 100], ['gifts', 0], ['old', 0]],
  ])
  assert.equal(upgradeHousehold(db, [], NOW).db, db)
})
