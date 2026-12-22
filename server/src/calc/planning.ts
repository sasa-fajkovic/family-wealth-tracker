import type { Simulation, Owner, ScenarioEventKind } from '../../../contracts/planning.js'
import type { Database, DataPoint } from '../models/index.js'
import type { Planning } from '../models/planning.js'
import { entriesOf, incomeRows, lastFilled, readBudget, type BudgetData } from './budget.js'
import { payments } from './ledger.js'
import { resolveInclusion } from './inclusion.js'
import { ObservationIndex } from './observations.js'
import { isActiveInMonth } from './closure.js'
import { compoundMonthlyRate, resolveGrowthRate } from './projections.js'
import { toMonthKey } from './utils.js'

function cents(value: number) {
  const rounded = Math.round(value)
  if (!Number.isSafeInteger(rounded)) throw new RangeError('Scenario exceeds safe cent precision')
  return rounded
}

function shifted(month: string, count: number) {
  const [year, part] = month.split('-').map(Number)
  const index = year * 12 + part - 1 + count
  if (index >= 120000) throw new RangeError('Scenario extends beyond year 9999')
  return toMonthKey(Math.floor(index / 12), index % 12 + 1)
}

function balances() {
  return { cash_cents: 0, investments_cents: 0, unallocated_cents: 0, recorded_assets_cents: 0, recorded_debt_cents: 0,
    property_cents: 0, deposit_cents: 0, loan_cents: 0 }
}

function expectedRows(data: BudgetData, month: string) {
  const carried = !data.filled.includes(month)
  const source = carried ? lastFilled(data, month) : month
  if (!source) return []
  const { costs, wealth } = entriesOf(data, source)
  const income = incomeRows(data, source).filter(row => !carried || !data.items.get(row.asset_id)!.asset.archived)
  const debts = wealth.filter(line => data.items.get(line.asset_id)!.category.type === 'liability')
  return [
    ...income.map(row => ({ key: 'income:' + row.asset_id, asset_id: row.asset_id, label: row.name, amount_cents: row.amount_cents })),
    ...costs.map(line => ({ key: 'cost:' + line.id, asset_id: null, label: line.name, amount_cents: -line.amount_cents })),
    ...debts.map(line => ({ key: 'wealth:' + line.asset_id, asset_id: line.asset_id, label: data.items.get(line.asset_id)!.asset.name, amount_cents: -line.amount_cents })),
  ].filter(row => !row.asset_id || isActiveInMonth(data.items.get(row.asset_id)!.asset, month))
}

export function simulate(db: Database, points: DataPoint[], p: Planning, ownerId?: Owner): Simulation {
  if (ownerId != null && !db.persons.some(person => person.id === ownerId)) throw new RangeError('Unknown projection owner')
  const included = (owner: string | null) => ownerId === undefined || ownerId === owner
  const states = new Map<string | null, ReturnType<typeof balances>>([[null, balances()], ...db.persons.map(person => [person.id, balances()] as const)])
  function snapshot() {
    const total = balances()
    let fundingGap = 0
    for (const [owner, state] of states) {
      if (!included(owner)) continue
      fundingGap = cents(fundingGap - Math.min(0, state.cash_cents))
      for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] = cents(total[key] + state[key])
    }
    const netWorth = total.cash_cents + total.investments_cents + total.recorded_assets_cents + total.recorded_debt_cents
      + total.property_cents + total.deposit_cents + total.loan_cents
    return { ...total, funding_gap_cents: fundingGap, net_worth_cents: cents(netWorth) }
  }
  const asOf = p.as_of
  const observations = new ObservationIndex(points)
  const data = readBudget(db, points)
  const debts = new Map<string, { account: ReturnType<typeof balances>; owed: number }>()
  const recorded: Simulation['recorded'] = []
  const stocks: { account: ReturnType<typeof balances>; key: 'recorded_assets_cents' | 'recorded_debt_cents'; value: number; rate: number }[] = []
  const schedules: { account: ReturnType<typeof balances>; value: number; points: DataPoint[]; next: number }[] = []
  const cashIds = new Set(p.cash_asset_ids)
  for (const asset of db.assets) {
    const cat = db.categories.find(c => c.id === asset.category_id)
    if (!cat || !isActiveInMonth(asset, asOf)) continue
    const flags = resolveInclusion(asset, cat)
    if (!flags.effective_include_in_current_wealth) continue
    const observation = observations.latest(asset.id, asOf)
    const value = observation ? cents(observation.value * 100) : null
    const key = cat.type === 'liability' ? 'recorded_debt_cents' : cashIds.has(asset.id) ? 'cash_cents' : 'recorded_assets_cents'
    if (included(asset.person_id)) recorded.push({ id: asset.id, label: asset.name, owner_id: asset.person_id, observation_month: observation?.year_month ?? null, amount_cents: value, bucket: key })
    if (value === null) continue
    const account = states.get(asset.person_id)!
    account[key] = cents(account[key] + value)
    if (key === 'recorded_assets_cents' && flags.effective_include_in_projections) {
      stocks.push({ account, key, value, rate: compoundMonthlyRate(resolveGrowthRate(asset, db.categories)) })
    }
    if (key === 'recorded_debt_cents') {
      const scheduled = observations.after(asset.id, asOf)
      if (!scheduled.length) debts.set(asset.id, { account, owed: -value })
      else if (flags.effective_include_in_projections) schedules.push({ account, value, next: 0, points: scheduled })
    }
  }
  const opening = snapshot()
  const settled = new Set(db.review ? payments(db.review).filter(a => a.occurrence_id && a.date.slice(0, 7) <= asOf).map(a => a.occurrence_id) : [])
  const owners = new Map(p.budget_owners.map(s => [s.source, s.owner_id]))
  const excluded = new Set(p.excluded_budget_sources)
  const property = p.property
  const investmentRate = compoundMonthlyRate(p.investment_growth_pct / 100)
  const propertyRate = compoundMonthlyRate(property.annual_growth_pct / 100)
  const months: Simulation['months'] = []
  for (let i = 1; i <= p.years * 12; i++) {
    const month = shifted(asOf, i)
    const events: Simulation['months'][number]['events'] = []
    const event = (label: string, owner: string | null, amount: number, kind?: ScenarioEventKind) => {
      if (included(owner)) events.push({ kind, label, owner_id: owner, amount_cents: amount })
    }
    const income = new Map<string | null, number>()
    const addIncome = (owner: string | null, amount: number) => income.set(owner, cents((income.get(owner) ?? 0) + amount))
    for (const stock of stocks) {
      const gain = cents(stock.value * stock.rate)
      stock.value = cents(stock.value + gain)
      stock.account[stock.key] = cents(stock.account[stock.key] + gain)
    }
    for (const debt of schedules) {
      while (debt.next < debt.points.length && debt.points[debt.next].year_month <= month) {
        const value = cents(debt.points[debt.next++].value * 100)
        debt.account.recorded_debt_cents = cents(debt.account.recorded_debt_cents + value - debt.value)
        debt.value = value
      }
    }
    for (const state of states.values()) state.investments_cents = cents(state.investments_cents * (1 + investmentRate))
    const estate = states.get(property.owner_id)!
    if (property.enabled) {
      estate.property_cents = cents(estate.property_cents * (1 + propertyRate))
      const interest = cents(-estate.loan_cents * property.loan_interest_pct / 1200)
      const repayment = Math.min(-estate.loan_cents, property.monthly_principal_cents)
      if (interest || repayment) {
        addIncome(property.owner_id, -interest - repayment)
        estate.loan_cents += repayment
        event('Loan interest', property.owner_id, -interest, 'scenarioLoanInterest')
        event('Loan principal', property.owner_id, -repayment, 'scenarioLoanPrincipal')
      }
      if (month === property.loan_month) {
        estate.cash_cents += property.loan_cents
        estate.loan_cents -= property.loan_cents
        event('Loan draw', property.owner_id, property.loan_cents, 'scenarioLoanDraw')
      }
      if (month === property.deposit_month) {
        estate.cash_cents -= property.deposit_cents
        estate.deposit_cents += property.deposit_cents
        event('Purchase deposit', property.owner_id, -property.deposit_cents, 'scenarioPurchaseDeposit')
      }
      if (month === property.closing_month) {
        const remainder = property.price_cents - estate.deposit_cents
        estate.cash_cents -= remainder
        estate.deposit_cents = 0
        estate.property_cents += property.value_cents
        event('Purchase closing', property.owner_id, -remainder, 'scenarioPurchaseClosing')
      }
      if (!property.rent_asset_id && property.rent_month && month >= property.rent_month) {
        addIncome(property.owner_id, property.monthly_rent_cents)
        event('Expected rent', property.owner_id, property.monthly_rent_cents, 'scenarioExpectedRent')
      }
    }
    if (p.include_budget || property.rent_asset_id) for (const row of expectedRows(data, month)) {
      if (settled.has(row.key + ':' + month)) continue
      const linked = property.rent_asset_id !== null && row.key === 'income:' + property.rent_asset_id
      if (linked ? !property.enabled || !property.rent_month || month < property.rent_month : !p.include_budget || excluded.has(row.key)) continue
      const item = row.asset_id ? data.items.get(row.asset_id)!.asset : null
      const owner = linked ? property.owner_id : owners.has(row.key) ? owners.get(row.key)! : item?.person_id ?? null
      let amount = row.amount_cents
      const debt = row.amount_cents < 0 && item && debts.get(item.id)
      if (debt) {
        amount = -Math.min(debt.owed, -amount)
        debt.owed = cents(debt.owed + amount)
        debt.account.recorded_debt_cents = cents(debt.account.recorded_debt_cents - amount)
        if (!amount) continue
      }
      addIncome(owner, amount)
      event(row.label, owner, amount)
    }
    if (p.vsop.enabled && month === p.vsop.month) {
      addIncome(p.vsop.owner_id, p.vsop.payout_cents)
      event('Contingent VSOP payout', p.vsop.owner_id, p.vsop.payout_cents, 'scenarioContingentVsopPayout')
    }
    let netFlow = 0
    for (const [owner, net] of income) {
      const account = states.get(owner)!
      if (net > 0) {
        const cash = cents(net * p.cash_pct / 100)
        const investment = Math.min(net - cash, cents(net * p.investment_pct / 100))
        account.cash_cents += cash
        account.investments_cents += investment
        account.unallocated_cents += net - cash - investment
      } else account.cash_cents += net
      if (included(owner)) netFlow = cents(netFlow + net)
    }
    for (const t of p.transfers.filter(t => t.month === month)) {
      states.get(t.from_owner)!.cash_cents -= t.amount_cents
      states.get(t.to_owner)![t.destination === 'cash' ? 'cash_cents' : 'investments_cents'] += t.amount_cents
      event('Transfer out', t.from_owner, -t.amount_cents, 'scenarioTransferOut')
      event('Transfer to ' + t.destination, t.to_owner, t.amount_cents, t.destination === 'cash' ? 'scenarioTransferToCash' : 'scenarioTransferToInvestments')
    }
    const closing = snapshot()
    months.push({ month, ...closing, expected_flow_cents: netFlow, events })
  }
  const followed = new Set(schedules.flatMap(debt => debt.points.map(point => point.asset_id)))
  const owned = new Set([...data.items.values()].filter(({ asset, category }) =>
    category.type !== 'cash-inflow' && included(asset.person_id) && !followed.has(asset.id)).map(({ asset }) => asset.id))
  return { as_of: asOf, opening, recorded, months, ignored_future_points: points.filter(dp => dp.year_month > asOf && owned.has(dp.asset_id)).length,
    missing_opening: recorded.filter(r => r.amount_cents === null).length }
}
