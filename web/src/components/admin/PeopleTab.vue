<script setup lang="ts">
import { isActiveItem } from '../../utils/household'
import { ref, computed, inject } from 'vue'
import { inventoryKey } from '../../design/inventory'
import { currentMonth } from '../../utils/budget'
import { formatMonth } from '../../utils/format'
import { ArrowRight, Pencil, Trash2 } from '@lucide/vue'
import { createPerson, updatePerson, ApiError } from '../../api/client'
import type { Asset, Person, CreatePersonPayload, UpdatePersonPayload } from '../../types/index'
import PersonModal from './PersonModal.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import DeleteReference from './DeleteReference.vue'
import { useDataRefresh } from '../../composables/useDataRefresh'
import EmptyState from '../ui/EmptyState.vue'

type ModalState = { mode: 'create' } | { mode: 'edit'; item: Person }

const props = defineProps<{ month?: string }>()
const inventory = inject(inventoryKey)!
const rows = inventory.people
const { loading, error } = inventory
const modal = ref<ModalState | null>(null)
const saving = ref(false)
const saveError = ref<string | null>(null)
const removing = ref<Person>()
const { notifyReferenceDataChanged } = useDataRefresh()
const assets = inventory.items
const categoryColors = computed(() => new Map(inventory.categories.value.map(c => [c.id, c.color])))
const members = computed(() => {
  const groups = new Map<string, Asset[]>()
  for (const asset of assets.value) {
    const group = groups.get(asset.person_id) ?? []
    group.push(asset)
    groups.set(asset.person_id, group)
  }
  const month = props.month ?? currentMonth()
  return rows.value.map(person => {
    const items = groups.get(person.id) ?? []
    const active = items.filter(item => isActiveItem(item, month))
    const monthly = active.filter(item => inventory.balances.value.get(item.id)?.active)
    const entered = monthly.filter(item => inventory.balances.value.get(item.id)?.value != null).length
    return { person, active, items, monthly, entered, missing: monthly.length - entered }
  }).sort((a,b) => a.person.name.localeCompare(b.person.name))
})

async function handleSave(payload: CreatePersonPayload | UpdatePersonPayload) {
  saving.value = true
  saveError.value = null
  try {
    if (modal.value?.mode === 'create') {
      await createPerson(payload as CreatePersonPayload)
    } else if (modal.value?.mode === 'edit') {
      await updatePerson((modal.value as { mode: 'edit'; item: Person }).item.id, payload as UpdatePersonPayload)
    }
    modal.value = null
    notifyReferenceDataChanged()
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : 'Unexpected error'
  } finally {
    saving.value = false
  }
}

const editItem = computed(() =>
  modal.value?.mode === 'edit' ? (modal.value as { mode: 'edit'; item: Person }).item : undefined
)

function openCreate() {
  modal.value = { mode: 'create' }
}

defineExpose({ openCreate })
</script>

<template>
  <div class="people-pane">
    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">Could not load persons: {{ error }}</Message>
      <div class="mt-2">
        <Button label="Retry" text size="small" @click="inventory.refresh()" />
      </div>
    </div>

    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <EmptyState v-else-if="!error && rows.length === 0" icon="pi pi-users" title="No people yet">
      Click <strong>+ Add Person</strong> to get started.
    </EmptyState>

    <div v-else-if="!error" class="house-members house-people">
      <article v-for="({person,active,items,monthly,entered,missing}, i) in members" :key="person.id" class="member-card wt-card"
        :style="{ '--tint': 'var(--chart-' + ['in','fund','out','blue','gold','pink'][i%6]+')' }">
        <header>
          <span class="member-face" aria-hidden="true">{{ person.name.slice(0,1).toLocaleUpperCase() }}</span>
          <div><h2>{{ person.name }}</h2><p>{{ active.length }} active {{ active.length === 1 ? 'item' : 'items' }}<template v-if="active.length < items.length"> · {{ items.length - active.length }} closed</template></p></div>
          <button :aria-label="'Edit person ' + person.name" title="Rename person" @click="modal = { mode: 'edit', item: person }"><Pencil /></button>
          <button class="remove" :aria-label="'Delete person ' + person.name" title="Remove person" @click="removing = person"><Trash2 /></button>
        </header>
        <RouterLink v-if="props.month && monthly.length" class="member-progress"
          :aria-label="person.name + ' · ' + formatMonth(props.month) + ' · ' + (missing ? missing + ' missing' : 'All balances entered')"
          :to="{path:'/monthly-update',query:{person:person.id,month:props.month,missing:missing ? '1' : undefined}}">
          <span>{{ formatMonth(props.month, 'short') }} · {{ entered }} of {{ monthly.length }} entered</span>
          <b>{{ missing ? missing + ' missing' : 'Complete' }} <ArrowRight /></b>
          <span class="member-track"><i :style="{ width: (100 * entered / monthly.length) + '%' }"></i></span>
        </RouterLink>
        <div class="member-list">
          <template v-for="item in active.slice(0,4)" :key="item.id">
            <RouterLink :to="monthly.includes(item) ? {path:'/monthly-update',query:{asset:item.id,month:props.month}} : {path:'/data-points',query:{asset:item.id}}" :style="{ '--chip': categoryColors.get(item.category_id) }">
              <i aria-hidden="true"></i>{{ item.name }}
            </RouterLink>
          </template>
          <RouterLink v-if="active.length > 4" :to="{path:'/monthly-update',query:{person:person.id,month:props.month}}">+{{ active.length - 4 }} more</RouterLink>
          <p v-else-if="!active.length">No active items yet.</p>
        </div>
        <footer>
          <RouterLink :to="{path:'/admin',query:{view:'assets',person:person.id,month:props.month,add:'1'}}">+ Add asset</RouterLink>
          <RouterLink v-if="active.length" :to="{path:'/monthly-update',query:{person:person.id,month:props.month}}">Balances <ArrowRight /></RouterLink>
        </footer>
      </article>
    </div>


    <DeleteReference v-if="removing" :target="removing" @close="removing = undefined" />

    <PersonModal
      v-if="modal"
      :mode="modal.mode"
      :item="editItem"
      :existing-ids="rows.map(p => p.id)"
      :saving="saving"
      :save-error="saveError"
      :on-save="handleSave"
      :on-cancel="() => { modal = null; saveError = null; }"
    />
  </div>
</template>
