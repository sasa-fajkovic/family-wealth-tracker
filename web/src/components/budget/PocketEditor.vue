<script setup lang="ts">
import { tr } from '../../i18n'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { computed, ref } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import type { BudgetSave, BudgetState, MonthlyPocket, PocketMovement } from '../../types/budget'
import { amountInput, archivePeriods, budgetId, budgetMoney, currentMonth, inputCents, monthName, setPocketArchive, setPocketAmount } from '../../utils/budget'
import { formatDay } from '../../utils/format'

const confirmDanger = useDangerConfirm()
const props = defineProps<{
  state: BudgetState; month: string; pocket?: MonthlyPocket; saving: boolean; error: string; conflict: boolean
}>()
const emit = defineEmits<{ save: [state: BudgetSave]; close: []; reload: [] }>()
const existing = props.state.budget.pockets?.find(p => p.id === props.pocket?.id)
const archived = props.pocket?.archived_from
type Mode = 'movements' | 'target' | 'manage' | 'delete'
const mode = ref<Mode>(!props.pocket ? 'target' : archived ? 'manage' : 'movements')
const cancel = ref<{ $el: HTMLButtonElement }>()
const periods = archivePeriods(existing?.archives, props.month, !archived)
const resume = periods.find(period => period.from <= props.month && (!period.until || props.month < period.until))?.until
const override = existing?.overrides.find(t => t.month === props.month)
const restoredAmount = override && !('skip' in override) ? override.amount_cents : props.pocket?.usual_cents ?? 0
const single = ref(!!override && !('skip' in override))
const name = ref(existing?.name ?? '')
const target = ref(amountInput(restoredAmount))
const day = currentMonth() === props.month ? String(new Date().getDate()).padStart(2, '0') : '01'
const date = ref(props.month + '-' + day)
const deposit = ref(true)
const note = ref('')
const remaining = Math.max(0, (props.pocket?.target_cents ?? 0) - (props.pocket?.deposits_cents ?? 0))
const amount = ref(remaining ? amountInput(remaining) : '')
const validation = ref('')
const movements = existing?.movements.filter(m => m.date.startsWith(props.month)).sort((a, b) => b.date.localeCompare(a.date)) ?? []
const editing = ref<PocketMovement>()
const next = existing?.targets.find(t => t.month > props.month)
const scheduledArchive = existing?.archives?.find(period => period.from > props.month)
const submitLabel = computed(() => ({
  movements: editing.value ? tr('updateMovement') : tr('recordMovement'),
  target: tr('savePocket'),
  manage: archived ? tr('restorePocket') : tr('archivePocket'),
  delete: tr('deletePocket'),
})[mode.value])
function show(view: Mode) {
  validation.value = ''
  mode.value = view
  if (view === 'delete') cancel.value?.$el.focus()
}
const lastDay = computed(() => {
  const d = new Date(props.month + '-01T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + 1, 0)
  return d.toISOString().slice(0, 10)
})
function edit(m: PocketMovement) {
  editing.value = m
  date.value = m.date
  deposit.value = m.amount_cents > 0
  amount.value = amountInput(Math.abs(m.amount_cents))
  note.value = m.note
}
async function submit() {
  if (props.saving || props.conflict) return
  validation.value = ''
  try {
    const state: BudgetSave = structuredClone(props.state)
    const pockets = state.budget.pockets ??= []
    const pocket = pockets.find(p => p.id === existing?.id)
    if (props.pocket && !pocket) throw new Error(tr('thisPocketChangedReloadTheBudget'))
    if (mode.value === 'delete' && pocket) {
      if (pocket.movements.length) throw new Error(tr('pocketsWithRecordedMovementsCanOnlyBeArchived'))
      if (!await confirmDanger({
        title: tr('deleteNamed', { name: pocket.name }),
        message: tr('allAllocationsForThisPocketWillBePermanently'),
        action: tr('deletePermanently'),
      })) return
      state.delete_pocket_id = pocket.id
      state.budget.pockets = pockets.filter(p => p.id !== pocket.id)
    } else if (mode.value === 'manage' && pocket) {
      setPocketArchive(pocket, props.month, !archived)
    } else if (mode.value === 'target') {
      if (!name.value.trim()) throw new Error(tr('enterAPocketName'))
      if (pockets.some(p => p.id !== pocket?.id && p.name.toLowerCase() === name.value.trim().toLowerCase())) {
        throw new Error(tr('thatPocketAlreadyExists'))
      }
      const entry = { month: props.month, amount_cents: inputCents(target.value) }
      if (!pocket) {
        pockets.push({ id: budgetId(), name: name.value.trim(), targets: [entry], overrides: [], movements: [] })
      } else {
        pocket.name = name.value.trim()
        if (entry.amount_cents !== restoredAmount || single.value !== !!override) setPocketAmount(pocket, entry, single.value)
      }
    } else if (pocket) {
      const cents = inputCents(amount.value)
      if (!cents && !editing.value) throw new Error(tr('enterANonzeroAmount'))
      pocket.movements = pocket.movements.filter(m => m.id !== editing.value?.id)
      if (cents) pocket.movements.push({ id: editing.value?.id ?? budgetId(), date: date.value,
        amount_cents: deposit.value ? cents : -cents, note: note.value.trim() })
      else if (!editing.value || !await confirmDanger({
        title: tr('removeMovementFrom', { name: pocket.name }),
        review: tr('zeroEntered', { amount: budgetMoney(editing.value.amount_cents), date: editing.value.date }),
        message: tr('deleteMovementDetails', { amount: budgetMoney(editing.value.amount_cents), date: editing.value.date }),
        action: tr('deletePermanently'),
      })) return
    }
    emit('save', state)
  } catch (e) {
    validation.value = e instanceof Error ? e.message : tr('checkThePocketDetails')
  }
}
</script>

<template>
  <Dialog visible modal :header="mode === 'delete' ? $t('deletePocketLabel') : pocket?.name ?? $t('newPocket')" :dismissable-mask="!saving" :draggable="false" :closable="!saving" :close-on-escape="!saving"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    :style="{ width: '29rem', maxWidth: '95vw' }" @update:visible="emit('close')">
    <form id="pocket-form" class="wt-fields" @submit.prevent="submit">
      <fieldset :disabled="saving || conflict" class="grid gap-3">
        <div v-if="pocket && mode !== 'delete'" class="flex gap-2">
          <button type="button" :aria-pressed="mode === 'movements'" @click="show('movements')">{{ $t('movements') }}</button>
          <button v-if="!archived" type="button" :aria-pressed="mode === 'target'" @click="show('target')">{{ $t('monthlyTarget') }}</button>
          <button type="button" :aria-pressed="mode === 'manage'" @click="show('manage')">{{ archived ? $t('restore') : $t('remove') }}</button>
        </div>
        <template v-if="mode === 'delete' && existing">
          <p role="status">{{ $t('permanentlyDelete') }} <strong>{{ existing.name }}</strong> {{ $t('andItsAllocationsFromEveryMonthIncludingPast') }}</p>
        </template>
        <template v-else-if="mode === 'manage' && pocket && existing">
          <template v-if="archived">
            <h3>{{ $t('restoreFrom') }} {{ monthName(month) }}</h3>
            <p>{{ $t('thisMonthSTargetWillBe') }} {{ budgetMoney(restoredAmount) }}. Earlier months stay unchanged.</p>
          </template>
          <template v-else>
            <h3>{{ $t('archiveFrom') }} {{ monthName(month) }}</h3>
            <p>{{ $t('stopAllocatingMoneyToThisPocketEarlierBudgets') }} {{ budgetMoney(pocket.balance_cents) }} {{ $t('balanceAndAllMovementsUnderArchivedPockets') }}</p>
            <p v-if="resume">{{ $t('thePocketWillReturnIn') }} {{ monthName(resume) }} {{ $t('asScheduled') }}</p>
          </template>
          <div class="deletion">
            <p v-if="existing.movements.length">{{ $t('youCanTDeleteAPocketWithRecorded') }}</p>
            <button v-else type="button" class="danger" @click="show('delete')"><i class="pi pi-trash" aria-hidden="true" /> {{ $t('deletePermanentlyLabel') }}</button>
          </div>
        </template>
        <template v-else-if="mode === 'target'">
          <label>{{ $t('pocketName') }}<input v-model="name" required :placeholder="$t('eGHolidays')"></label>
          <label>{{ $t('monthlyAmount') }}<input v-model="target" inputmode="decimal" required></label>
          <label v-if="existing" class="once"><input v-model="single" type="checkbox"> {{ $t('thisMonthOnly') }}</label>
          <p v-if="single">{{ $t('onlyThe') }} {{ monthName(month) }} {{ $t('amountChangesLaterMonthsKeepTheirOwnTargets') }}</p>
          <p v-else>{{ $t('appliesFrom') }} {{ monthName(month) }}{{ next ? ' until ' + monthName(next.month) : ' onwards' }}.</p>
          <p v-if="scheduledArchive && !single">{{ $t('allocationsPauseFrom') }} {{ monthName(scheduledArchive.from) }}{{ scheduledArchive.until ? ' until ' + monthName(scheduledArchive.until) : '' }}.</p>
        </template>
        <template v-else-if="pocket">
          <p>{{ monthName(month) }} {{ $t('opening') }} {{ budgetMoney(pocket.opening_cents) }} {{ $t('balanceLabelText') }} {{ budgetMoney(pocket.balance_cents) }}</p>
          <div class="flex gap-2">
            <button type="button" :aria-pressed="deposit" @click="deposit = true">{{ $t('deposit') }}</button>
            <button type="button" :aria-pressed="!deposit" @click="deposit = false">{{ $t('withdrawal') }}</button>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label>{{ $t('amount') }}<input v-model="amount" inputmode="decimal" required></label>
            <label>{{ $t('date') }}<input v-model="date" type="date" :min="month + '-01'" :max="lastDay" required></label>
          </div>
          <label>{{ $t('note') }}<input v-model="note" :placeholder="$t('optionalLabel')"></label>
          <p>{{ editing ? $t('enterZeroToRemoveThisMovement') : $t('recordMoneyAlreadyMovedThisDoesNotTransfer') }}</p>
          <button v-for="m in movements" :key="m.id" type="button" class="move" :aria-pressed="editing?.id === m.id" @click="edit(m)">
            {{ formatDay(m.date) }} · {{ m.note || (m.amount_cents > 0 ? $t('deposit') : $t('withdrawal')) }} <strong>{{ budgetMoney(m.amount_cents) }}</strong>
          </button>
        </template>
      </fieldset>
      <p v-if="validation || error" role="alert">{{ validation || error }}</p>
    </form>
    <template #footer>
      <Button ref="cancel" :label="$t('cancel')" severity="secondary" :disabled="saving" @click="emit('close')" />
      <Button v-if="conflict" :label="$t('reloadBudget')" @click="emit('reload')" />
      <Button v-else :key="mode === 'delete' ? 'delete' : 'save'" type="submit" form="pocket-form" :label="submitLabel" :severity="mode === 'delete' ? 'danger' : undefined" :disabled="saving" />
    </template>
  </Dialog>
</template>

<style scoped>
.wt-fields .once { display: flex; flex-direction: row; align-items: center; gap: .55rem; cursor: pointer; }
.wt-fields .once input { width: 1.05rem; height: 1.05rem; accent-color: var(--wt-accent); }
fieldset { font-size: .875rem; overflow-wrap: anywhere; }
h3 { font-weight: 600; font-size: 1rem; }
label { display: grid; gap: .3rem; font-weight: 600; min-width: 0; }
fieldset button { flex: 1; min-height: 44px; border: 1px solid var(--wt-surface-border); border-radius: 4px; }
button[aria-pressed=false]:enabled:hover { background: var(--wt-hover); }
button[aria-pressed]:focus-visible { outline-offset: -3px; }
button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); font-weight: 600; }
.move { display: flex; justify-content: space-between; align-items: center; text-align: left; padding: .5rem; overflow-wrap: anywhere; }
p { color: var(--wt-text-muted); }
.deletion { border-top: 1px solid var(--wt-surface-border); padding-top: .75rem; }
.danger { display: flex; align-items: center; gap: .5rem; border: none; }
.danger:hover { text-decoration: underline; }
[role=alert], .deletion .danger { color: var(--wt-danger); }
</style>
