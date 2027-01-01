<script lang="ts">
const opened = reactive(new Set<string>())
</script>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight } from '@lucide/vue'
import FullCard from '../../components/ui/FullCard.vue'
import FullTitle from '../../components/ui/FullTitle.vue'
import { tr } from '../../i18n'
import type { Person } from '../../types'
import { formatEur } from '../../utils/format'
import { formatShare } from '../../utils/formatters'
import { balancePage, pocketGroup } from '../../utils/pocketWealth'
import { compareNames } from '../../utils/sorting'
import Glyph from '../Glyph.vue'
import Change from './Change.vue'
import type { Row } from './timeline'

const props = defineProps<{ title: string; shows: string; note?: string; rows: Row[]; people: Pick<Person, 'id' | 'name'>[]; unfolded?: boolean }>()
const names = computed(() => new Map(props.people.map(({ id, name }) => [id, name])))
const whose = ({ owners }: Row) => owners.map(id => id ? names.value.get(id) ?? '' : tr('everyone')).filter(Boolean).sort(compareNames).join(', ')
const keep = (id: string, { open }: HTMLDetailsElement) => open ? opened.add(id) : opened.delete(id)
</script>

<template>
  <FullCard v-slot="{ full, to, shown }" name="own" :page="$t('overview')" :note="shows">
    <section class="wt-card rows">
      <header>
        <FullTitle :title="title" :to="to" :note="shown" />
        <span v-if="note">{{ note }}</span>
      </header>
      <div class="groups">
        <details v-for="row in rows" :key="row.id + full" class="group" :open="full || unfolded || opened.has(row.id)" @toggle="full || unfolded || keep(row.id, $event.currentTarget as HTMLDetailsElement)">
          <summary class="line" :class="{ gone: !row.value, bare: !row.share }">
            <Glyph :name="row.name" :icon="row.icon" :type="row.debt ? 'liability' : 'asset'" :color="row.color" />
            <span class="name">{{ row.name }}<em>{{ whose(row) }}</em></span>
            <span class="share">{{ row.share ? formatShare(row.share) : '' }}</span>
            <Change v-if="row.change" class="moved" :value="row.change" /><span v-else class="moved" />
            <strong>{{ row.value ? formatEur(row.value) : '—' }}</strong>
            <ChevronRight aria-hidden="true" />
          </summary>
          <RouterLink v-for="item in row.items" :key="item.id" class="item" :to="balancePage(item.id, 'overview', { query: $route.query })">
            <Glyph :name="item.tint ? item.name : item.name + ' ' + row.name" :icon="item.icon" :type="item.tint ? 'pocket' : item.debt ? 'liability' : 'asset'" :color="item.tint ?? item.color" :item-color="item.iconColor" />
            <span class="name">{{ item.name }} <small v-if="item.closed">{{ $t(item.debt ? 'paidOff' : 'closedLabel') }}</small><em v-if="row.owners.length > 1">{{ whose(item) }}</em></span>
            <Change v-if="item.change" class="moved" :value="item.change" /><span v-else class="moved" />
            <strong>{{ formatEur(item.value) }}</strong>
          </RouterLink>
          <RouterLink v-if="row.id === pocketGroup" class="item all" to="/pockets">{{ $t('openPockets') }}</RouterLink>
        </details>
      </div>
    </section>
  </FullCard>
</template>

<style scoped>
.rows { min-width: 0; padding: var(--panel-pad); padding-bottom: calc(var(--panel-pad) * .55); font-size: .92rem; font-variant-numeric: tabular-nums; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .1rem 1rem; min-height: 1.9rem; margin-bottom: .55rem; }
header span { color: var(--wt-text-muted); font-size: .82rem; }
.group + .group { border-top: 1px solid color-mix(in srgb, var(--wt-surface-border) 65%, transparent); }
.line { display: grid; grid-template-columns: auto minmax(6rem, 1fr) minmax(0, 4.5rem) 6.6rem 8.2rem 1rem; gap: .85rem; align-items: center; width: calc(100% + 1rem); min-height: 3rem; margin-inline: -.5rem; padding: .3rem .5rem; border-radius: var(--wt-radius); color: var(--wt-text); list-style: none; cursor: pointer; }
.line::-webkit-details-marker { display: none; }
:is(.line, .item):hover { background: var(--wt-hover); }
:is(.line, .item):focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
.house-glyph { width: 2.1rem; height: 2.1rem; }
.item .house-glyph { width: 1.85rem; height: 1.85rem; }
.name { min-width: 0; font-weight: 580; overflow-wrap: anywhere; }
small { margin-left: .25rem; color: var(--wt-text-muted); font-size: .8rem; font-weight: 450; }
em { display: block; color: var(--wt-text-muted); font-size: .8rem; font-style: normal; font-weight: 450; line-height: 1.35; }
.share { color: var(--wt-text-muted); font-size: .84rem; text-align: right; }
.moved { text-align: right; font-size: .86rem; }
strong { font-weight: 640; text-align: right; white-space: nowrap; }
.gone { opacity: .45; }
@media (min-width: 1100px) {
  .groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 29rem), 1fr)); column-gap: calc(var(--panel-pad) * 2); align-items: start; }
  .group:nth-child(2) { border-top: 0; }
  .full-card .groups { display: block; columns: 2; column-gap: calc(var(--panel-pad) * 2); }
  .full-card .group { break-inside: avoid; border-top: 1px solid var(--wt-surface-border); }
}
.line > svg { width: 1rem; height: 1rem; color: var(--wt-text-muted); }
[open] > .line > svg { transform: rotate(90deg); }
[open] { padding-bottom: .5rem; }
.item { display: grid; grid-template-columns: auto minmax(0, 1fr) 6.6rem 8.2rem; gap: .85rem; align-items: center; min-height: 2.5rem; padding: .3rem 1.85rem .3rem 2.95rem; border-radius: var(--wt-radius); font-size: .87rem; }
.item .name { font-weight: 450; }
.item strong { font-weight: 540; }
.item.all { grid-template-columns: 1fr; color: var(--wt-text-muted); font-weight: 560; }
.item.all:hover { color: var(--wt-text); }
@media (max-width: 760px) {
  .line { grid-template-columns: auto minmax(0, 1fr) auto 1rem; gap: 0 .65rem; min-height: 3.4rem; }
  .line > :is(.house-glyph, svg) { grid-row: 1 / span 2; }
  .line > .name { grid-area: 1/2; }
  .line.bare > .name { grid-area: 1/2/3/3; }
  .line > .share { grid-area: 2/2; font-size: .8rem; text-align: left; }
  .line > strong { grid-area: 1/3; }
  .line > .moved { grid-area: 2/3; font-size: .8rem; }
  .line > .moved:empty + strong { grid-row: 1 / span 2; }
  .line > svg { grid-column: 4; }
  .item { grid-template-columns: auto minmax(0, 1fr) auto; gap: 0 .65rem; min-height: 3rem; padding-inline: 1.3rem 1.65rem; }
  .item > .house-glyph { grid-row: 1 / span 2; }
  .item > .name { grid-area: 1/2/3/3; }
  .item > strong { grid-area: 1/3; }
  .item > .moved { grid-area: 2/3; font-size: .8rem; }
  .item > .moved:empty + strong { grid-row: 1 / span 2; }
}
</style>
