<script setup lang="ts">
import { tr } from '../../i18n'
import ActionLink from '../ui/ActionLink.vue'
import { isActiveItem } from '../../utils/household'
import { ref, computed, inject } from 'vue'
import { inventoryKey } from '../../composables/useInventory'
import { formatMonth } from '../../utils/format'
import { ArrowRight, Pencil, Trash2 } from '@lucide/vue'
import { createPerson, ApiError } from '../../api/client'
import type { Asset, Person } from '../../types/index'
import PersonModal from './PersonModal.vue'
import PersonName from './PersonName.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import DeleteReference from './DeleteReference.vue'
import { useDataRefresh } from '../../composables/useDataRefresh'
import Glyph from '../../design/Glyph.vue'

const inventory = inject(inventoryKey)!
const { month } = inventory
const rows = inventory.people
const { loading, error } = inventory
const adding = ref(false)
const names = new Map<string, InstanceType<typeof PersonName>>()
const saving = ref(false)
const saveError = ref<string | null>(null)
const removing = ref<Person>()
const { notifyReferenceDataChanged } = useDataRefresh()
const assets = inventory.items
const categories = computed(() => new Map(inventory.categories.value.map(c => [c.id, c])))
const members = computed(() => {
  const groups = new Map<string, Asset[]>()
  for (const asset of assets.value) {
    const group = groups.get(asset.person_id) ?? []
    group.push(asset)
    groups.set(asset.person_id, group)
  }
  return rows.value.map(person => {
    const items = groups.get(person.id) ?? []
    const active = items.filter(item => isActiveItem(item, month.value))
    const monthly = active.filter(item => inventory.balances.value.get(item.id)?.active && categories.value.get(item.category_id)?.type !== 'cash-inflow')
    const entered = monthly.filter(item => inventory.balances.value.get(item.id)?.value != null).length
    return { person, active, items, monthly, entered, missing: monthly.length - entered }
  })
})

async function add(name: string) {
  saving.value = true
  saveError.value = null
  try {
    await createPerson({ name })
    adding.value = false
    notifyReferenceDataChanged()
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : tr('unexpectedError')
  } finally {
    saving.value = false
  }
}

function keep(id: string, name: unknown) {
  if (name) names.set(id, name as InstanceType<typeof PersonName>)
  else names.delete(id)
}
function openCreate() {
  saveError.value = null
  adding.value = true
}

defineExpose({ openCreate })
</script>

<template>
  <div class="people-pane">
    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadPersons') }} {{ error }}</Message>
      <div class="mt-2">
        <Button :label="$t('retry')" text size="small" @click="inventory.refresh()" />
      </div>
    </div>

    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <div v-else-if="!error && !rows.length" class="wt-card inventory-empty">
      <Glyph type="person" name="" />
      <h2>{{ $t('firstPerson') }}</h2>
      <Button :label="$t('addPerson')" icon="pi pi-plus" @click="openCreate" />
    </div>

    <div v-else-if="!error" class="house-members house-people">
      <article v-for="({person,active,items,monthly,entered,missing}, i) in members" :key="person.id" class="member-card wt-card person-card"
        :style="{ '--tint': 'var(--chart-' + ['in','fund','out','blue','gold','pink'][i%6]+')' }">
        <header>
          <span class="member-face" aria-hidden="true">{{ person.name.slice(0,1).toLocaleUpperCase() }}</span>
          <div><PersonName :ref="name => keep(person.id, name)" :person="person" /><p>{{ $t('activeItemsCount', { count: active.length }) }}<template v-if="active.length < items.length"> · {{ items.length - active.length }} {{ $t('closedLabel') }}</template></p></div>
          <button :aria-label="$t('editPerson') + ' ' + person.name" :title="$t('editPerson')" @click="names.get(person.id)?.edit()"><Pencil /></button>
          <button class="remove" :aria-label="$t('deletePerson') + ' ' + person.name" :title="$t('removePerson')" @click="removing = person"><Trash2 /></button>
        </header>
        <RouterLink v-if="monthly.length" class="member-progress"
          :aria-label="person.name + ' · ' + formatMonth(month) + ' · ' + (missing ? $t('missingCount', { count: missing }) : $t('allBalancesEntered'))"
          :to="{path:'/monthly-update',query:{person:person.id,month,missing:missing ? '1' : undefined}}">
          <span>{{ formatMonth(month, 'short') }} · {{ entered }} {{ $t('of') }} {{ monthly.length }} {{ $t('entered') }}</span>
          <b>{{ missing ? $t('missingCount', { count: missing }) : $t('complete') }} <ArrowRight /></b>
          <span class="member-track"><i :style="{ width: (100 * entered / monthly.length) + '%' }"></i></span>
        </RouterLink>
        <div class="member-list">
          <template v-for="item in active.slice(0,4)" :key="item.id">
            <RouterLink :to="{ path: '/data-points', query: { asset: item.id } }" :style="{ '--chip': categories.get(item.category_id)?.color }">
              <i aria-hidden="true"></i>{{ item.name }}
            </RouterLink>
          </template>
          <RouterLink v-if="active.length > 4" :to="{path:'/monthly-update',query:{person:person.id,month}}">+{{ active.length - 4 }} {{ $t('more') }}</RouterLink>
          <p v-else-if="!active.length">{{ $t('noActiveItemsYet') }}</p>
        </div>
        <footer>
          <ActionLink :to="{path:'/admin',query:{view:'assets',person:person.id,add:'1'}}">{{ $t('addAsset') }}</ActionLink>
          <RouterLink v-if="monthly.length" :to="{path:'/monthly-update',query:{person:person.id,month}}">{{ $t('balances') }} <ArrowRight /></RouterLink>
        </footer>
      </article>
    </div>

    <DeleteReference v-if="removing" :target="removing" @close="removing = undefined" />
    <PersonModal v-if="adding" :names="rows.map(({ name }) => name)" :saving="saving" :save-error="saveError" @save="add" @close="adding = false" />
  </div>
</template>
