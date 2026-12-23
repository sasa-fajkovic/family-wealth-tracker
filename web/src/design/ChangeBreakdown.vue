<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref } from 'vue'
import { ArrowRight } from '@lucide/vue'
import type { SummaryResponse } from '../types'
import { formatEur, formatMonth, formatSignedEur } from '../utils/format'
import { balanceChanges, type ItemChange } from './balanceChanges'
import ChangeGroups from './ChangeGroups.vue'

const props = defineProps<{ timeline: SummaryResponse; start: number; end: number }>()
const groups = computed(() => balanceChanges(props.timeline, props.start, props.end))
const expanded = ref(false)
const visible = computed(() => (expanded.value ? groups.value : groups.value.slice(0, 4))
  .map(group => ({ ...group, items: group.items.map(item => ({ ...item, note: status(item) })) })))
const oneSided = computed(() => groups.value.flatMap(group => group.items).filter(item => item.before === null || item.after === null))
const oneSidedSum = computed(() => oneSided.value.reduce((sum, item) => sum + item.delta, 0))
const month = (index: number) => formatMonth(props.timeline.months[index], 'short')
function status(item: ItemChange) {
  if (item.closed) return tr('closed') + ' ' + formatMonth(item.closed, 'short')
  if (item.after === null) return tr('noLongerIncluded')
  if (item.before === null) return tr('newInThisPeriod')
  if (item.carriedFrom) return tr('carriedFrom') + ' ' + formatMonth(item.carriedFrom, 'short')
  return ''
}
</script>

<template>
  <section class="changes" :aria-label="$t('whatChanged')">
    <header>
      <h3>{{ $t('whatChangedLabel') }}</h3>
      <span>{{ month(start) }} <ArrowRight :size="14" aria-hidden="true" /> {{ month(end) }}</span>
    </header>
    <div v-if="groups.length" class="entries" role="group" :aria-label="$t('changesByCategory')">
      <ChangeGroups :groups="visible" />
      <button v-if="groups.length > 4" type="button" class="more" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? $t('showFewer') : $t('showAllCategoriesCount', { count: groups.length }) }}
      </button>
    </div>
    <p v-else class="none">{{ $t('noBalancesChangedBetweenTheseMonths') }}</p>
    <p v-if="oneSided.length">{{ $t('onlyAtOneDate', { count: oneSided.length, amount: formatSignedEur(oneSidedSum) }, oneSided.length) }}</p>
    <footer>
      <span>{{ month(start) }}<strong>{{ formatEur(timeline.totals[start]) }}</strong></span>
      <ArrowRight :size="16" aria-hidden="true" />
      <span>{{ month(end) }}<strong>{{ formatEur(timeline.totals[end]) }}</strong></span>
    </footer>
  </section>
</template>

<style scoped>
.changes { font-size: .86rem; container-type: inline-size; min-width: 0; font-variant-numeric: tabular-nums; }
header, footer, header span { display: flex; align-items: center; gap: .45rem; }
header, footer { justify-content: space-between; }
header { margin-bottom: .45rem; flex-wrap: wrap; }
h3 { font-weight: 650; font-size: 1rem; }
header span, footer, p { color: var(--wt-text-muted); font-size: .8rem; }
.more { display: block; color: var(--wt-accent); font-weight: 600; margin-inline: auto; padding: .5rem .85rem; border-radius: .5rem; }
.more:hover { background: var(--wt-hover); }
p { padding: .6rem .5rem 0; }
.none { padding-block: 2.5rem; text-align: center; }
footer { margin-top: .85rem; padding-top: .65rem; border-top: 1px solid var(--wt-surface-border); }
footer span { display: flex; align-items: baseline; gap: .25rem .65rem; flex-wrap: wrap; }
footer strong { font-weight: 650; overflow-wrap: anywhere; color: var(--wt-text); font-size: .92rem; }
footer span:last-child { justify-content: flex-end; text-align: right; }
footer svg { flex: none; }
</style>
