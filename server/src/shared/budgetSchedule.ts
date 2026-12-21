import type { BudgetRule, Pocket, PocketArchive, PocketTarget } from '../../../contracts/budget.js'

export function ruleInEffect(rule: BudgetRule, month: string) {
  return (!rule.end_from || month < rule.end_from)
    && !rule.pauses?.some(period => period.from <= month && month < period.until)
}

export function setRuleEnd(rule: BudgetRule, end?: string) {
  if (!end) {
    delete rule.end_from
    return
  }
  rule.end_from = end
  stopRuleFrom(rule, end)
}

export function linkedCutoff(rule: BudgetRule, end: string) {
  const cutoff = end < rule.revisions[0].effective_from ? rule.revisions[0].effective_from : end
  if (rule.end_from && rule.end_from <= cutoff && !rule.exceptions.some(e => 'active' in e && e.active && e.month >= end)) return
  return cutoff
}

export function stopRuleFrom(rule: BudgetRule, month: string) {
  if (!rule.end_from || rule.end_from > month) rule.end_from = month
  rule.exceptions = rule.exceptions.map(edit => {
    if (edit.month < month || !('active' in edit && edit.active)) return edit
    const adjusted = { ...edit }
    delete adjusted.active
    return Object.keys(adjusted).length > 1 ? adjusted : { month: edit.month, skip: true }
  })
}

export function resumeRule(rule: BudgetRule, month: string) {
  if (ruleInEffect(rule, month)) return
  const previous = { ...rule }
  const end = rule.end_from
  const periods = rule.pauses ?? []
  const earlier = periods.filter(p => p.until <= month)
  const later = periods.filter(p => p.from > month)
  const current = periods.find(p => p.from < month && month < p.until)
  if (current) earlier.push({ from: current.from, until: month })
  if (end && end <= month) {
    delete rule.end_from
    if (end < month) {
      const first = earlier.findIndex(p => p.until >= end)
      const from = first >= 0 && earlier[first].from < end ? earlier[first].from : end
      if (first >= 0) earlier.splice(first)
      earlier.push({ from, until: month })
    }
  }
  if (earlier.length || later.length) rule.pauses = [...earlier, ...later]
  else delete rule.pauses
  rule.exceptions = rule.exceptions.map(edit => {
    if ('skip' in edit || edit.active || edit.month <= month || !edit.timing || edit.timing.month > month) return edit
    return !ruleInEffect(previous, edit.month) && ruleInEffect(rule, edit.month) ? { month: edit.month, skip: true } : edit
  })
}

export function pocketArchive(pocket: Pocket, month: string) {
  return pocket.archives?.find(p => p.from <= month && (!p.until || month < p.until))
}

export function archivePeriods(periods: PocketArchive[] = [], month: string, archive: boolean) {
  const past = periods.filter(p => p.until && p.until <= month)
  const future = periods.filter(p => p.from > month)
  const current = periods.find(p => p.from <= month && (!p.until || month < p.until))
  if (archive) {
    if (current) return periods
    const previous = past[past.length - 1]
    const from = previous?.until === month ? previous.from : month
    if (previous?.until === month) past.pop()
    const until = future.shift()?.until
    return [...past, { from, until }, ...future]
  }
  if (current && current.from < month) past.push({ from: current.from, until: month })
  return [...past, ...future]
}

export function setPocketArchive(pocket: Pocket, month: string, archive: boolean) {
  const periods = archivePeriods(pocket.archives, month, archive)
  if (periods.length) pocket.archives = periods
  else delete pocket.archives
  if (archive) {
    pocket.overrides = pocket.overrides.map(edit => {
      if (!('active' in edit && edit.active) || edit.month < month || !pocketArchive(pocket, edit.month)) return edit
      return { month: edit.month, amount_cents: edit.amount_cents }
    })
  } else {
    pocket.overrides = pocket.overrides.filter(edit => edit.month !== month || !('skip' in edit))
  }
}

export function setPocketAmount(pocket: Pocket, target: PocketTarget, monthOnly = false) {
  const { month, amount_cents } = target
  pocket.overrides = pocket.overrides.filter(t => t.month !== month)
  const archived = pocketArchive(pocket, month)
  if (monthOnly) {
    pocket.overrides.push(archived ? { ...target, active: true } : target)
    return
  }
  if (archived) setPocketArchive(pocket, month, false)
  const usual = [...pocket.targets].reverse().find(t => t.month <= month)
  if (amount_cents !== usual?.amount_cents) {
    pocket.targets = [...pocket.targets.filter(t => t.month !== month), target].sort((a, b) => a.month.localeCompare(b.month))
  }
}
