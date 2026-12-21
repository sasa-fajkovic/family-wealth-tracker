<script setup lang="ts">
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
  movements: editing.value ? 'Update movement' : 'Record movement',
  target: 'Save pocket',
  manage: archived ? 'Restore pocket' : 'Archive pocket',
  delete: 'Delete pocket',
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
    if (props.pocket && !pocket) throw new Error('This pocket changed. Reload the budget.')
    if (mode.value === 'delete' && pocket) {
      if (pocket.movements.length) throw new Error('Pockets with recorded movements can only be archived.')
      if (!await confirmDanger({
        title: `Delete “${pocket.name}”?`,
        message: 'All allocations for this pocket will be permanently deleted, including those in past budgets.',
        action: 'Delete permanently',
      })) return
      state.delete_pocket_id = pocket.id
      state.budget.pockets = pockets.filter(p => p.id !== pocket.id)
    } else if (mode.value === 'manage' && pocket) {
      setPocketArchive(pocket, props.month, !archived)
    } else if (mode.value === 'target') {
      if (!name.value.trim()) throw new Error('Enter a pocket name.')
      if (pockets.some(p => p.id !== pocket?.id && p.name.toLowerCase() === name.value.trim().toLowerCase())) {
        throw new Error('That pocket already exists.')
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
      if (!cents && !editing.value) throw new Error('Enter a nonzero amount.')
      pocket.movements = pocket.movements.filter(m => m.id !== editing.value?.id)
      if (cents) pocket.movements.push({ id: editing.value?.id ?? budgetId(), date: date.value,
        amount_cents: deposit.value ? cents : -cents, note: note.value.trim() })
      else if (!editing.value || !await confirmDanger({
        title: `Remove movement from “${pocket.name}”?`,
        review: `You entered zero for the movement of ${budgetMoney(editing.value.amount_cents)} on ${editing.value.date}.`,
        message: `Deleting this movement of ${budgetMoney(editing.value.amount_cents)} on ${editing.value.date} changes the recorded pocket balance. You can’t undo this.`,
        action: 'Delete permanently',
      })) return
    }
    emit('save', state)
  } catch (e) {
    validation.value = e instanceof Error ? e.message : 'Check the pocket details.'
  }
}
</script>

<template>
  <Dialog visible modal :header="mode === 'delete' ? 'Delete pocket?' : pocket?.name ?? 'New pocket'" :dismissable-mask="!saving" :draggable="false" :closable="!saving" :close-on-escape="!saving"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    :style="{ width: '29rem', maxWidth: '95vw' }" @update:visible="emit('close')">
    <form id="pocket-form" class="wt-fields" @submit.prevent="submit">
      <fieldset :disabled="saving || conflict" class="grid gap-3">
        <div v-if="pocket && mode !== 'delete'" class="flex gap-2">
          <button type="button" :aria-pressed="mode === 'movements'" @click="show('movements')">Movements</button>
          <button v-if="!archived" type="button" :aria-pressed="mode === 'target'" @click="show('target')">Monthly target</button>
          <button type="button" :aria-pressed="mode === 'manage'" @click="show('manage')">{{ archived ? 'Restore' : 'Remove' }}</button>
        </div>
        <template v-if="mode === 'delete' && existing">
          <p role="status">Permanently delete <strong>{{ existing.name }}</strong> and its allocations from every month, including past budgets? This cannot be undone.</p>
        </template>
        <template v-else-if="mode === 'manage' && pocket && existing">
          <template v-if="archived">
            <h3>Restore from {{ monthName(month) }}</h3>
            <p>This month’s target will be {{ budgetMoney(restoredAmount) }}. Earlier months stay unchanged.</p>
          </template>
          <template v-else>
            <h3>Archive from {{ monthName(month) }}</h3>
            <p>Stop allocating money to this pocket. Earlier budgets stay unchanged. You can still see the {{ budgetMoney(pocket.balance_cents) }} balance and all movements under Archived pockets.</p>
            <p v-if="resume">The pocket will return in {{ monthName(resume) }} as scheduled.</p>
          </template>
          <div class="deletion">
            <p v-if="existing.movements.length">You can’t delete a pocket with recorded movements, even when its balance is zero.</p>
            <button v-else type="button" class="danger" @click="show('delete')"><i class="pi pi-trash" aria-hidden="true" /> Delete permanently…</button>
          </div>
        </template>
        <template v-else-if="mode === 'target'">
          <label>Pocket name<input v-model="name" required placeholder="e.g. Holidays"></label>
          <label>Monthly amount (€)<input v-model="target" inputmode="decimal" required></label>
          <label v-if="existing" class="once"><input v-model="single" type="checkbox"> This month only</label>
          <p v-if="single">Only the {{ monthName(month) }} amount changes. Later months keep their own targets.</p>
          <p v-else>Applies from {{ monthName(month) }}{{ next ? ' until ' + monthName(next.month) : ' onwards' }}.</p>
          <p v-if="scheduledArchive && !single">Allocations pause from {{ monthName(scheduledArchive.from) }}{{ scheduledArchive.until ? ' until ' + monthName(scheduledArchive.until) : '' }}.</p>
        </template>
        <template v-else-if="pocket">
          <p>{{ monthName(month) }} · Opening {{ budgetMoney(pocket.opening_cents) }} · Balance {{ budgetMoney(pocket.balance_cents) }}</p>
          <div class="flex gap-2">
            <button type="button" :aria-pressed="deposit" @click="deposit = true">Deposit</button>
            <button type="button" :aria-pressed="!deposit" @click="deposit = false">Withdrawal</button>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label>Amount (€)<input v-model="amount" inputmode="decimal" required></label>
            <label>Date<input v-model="date" type="date" :min="month + '-01'" :max="lastDay" required></label>
          </div>
          <label>Note<input v-model="note" placeholder="Optional"></label>
          <p>{{ editing ? 'Enter zero to remove this movement.' : 'Record money already moved. This does not transfer money or change spending.' }}</p>
          <button v-for="m in movements" :key="m.id" type="button" class="move" :aria-pressed="editing?.id === m.id" @click="edit(m)">
            {{ formatDay(m.date) }} · {{ m.note || (m.amount_cents > 0 ? 'Deposit' : 'Withdrawal') }} <strong>{{ budgetMoney(m.amount_cents) }}</strong>
          </button>
        </template>
      </fieldset>
      <p v-if="validation || error" role="alert">{{ validation || error }}</p>
    </form>
    <template #footer>
      <Button ref="cancel" label="Cancel" severity="secondary" :disabled="saving" @click="emit('close')" />
      <Button v-if="conflict" label="Reload budget" @click="emit('reload')" />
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
