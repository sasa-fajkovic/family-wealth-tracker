<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from '../../composables/useTheme'

const { theme } = useTheme()
const night = computed(() => theme.value === 'dark')
</script>
<template>
  <svg viewBox="0 0 165 60" fill="none" aria-hidden="true">
    <g v-if="night" fill="#ffda91">
      <path d="M107 4a14.5 14.5 0 1 0 8 25c-12 0-19-15-8-25Z" />
      <path d="m55 5 1.4 4.6L61 11l-4.6 1.4L55 17l-1.4-4.6L49 11l4.6-1.4Zm83 9 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" />
      <circle cx="28" cy="24" r="1.5" />
      <circle cx="73" cy="8" r="1.2" />
      <circle cx="119" cy="9" r="1.2" />
    </g>
    <circle v-else cx="105" cy="21" r="15" fill="#f3bd56" />
    <path d="M37 53q22-23 45-18t39 2q23-7 42 17" :fill="night ? '#525f92' : '#87b396'" />
    <path d="M79 54Q31 27 1 54Z" :fill="night ? '#6c80b0' : '#94c2a3'" />
    <path d="M98 54Q119 40 158 54Z" :fill="night ? '#3b4670' : '#478c74'" />
    <path d="M100 54V34l-19-19-21 19v20Z" :fill="night ? '#818ac3' : '#dfa76b'" />
    <path d="M79 54V34H60v20" :fill="night ? '#acb6ea' : '#fadd9c'" />
    <path d="M87 54V36H68v18" :fill="night ? '#d7e2ff' : '#fff3cd'" />
    <path d="m67 36 10-10 10 10" :fill="night ? '#d7e2ff' : '#fff3cd'" />
    <path d="M57 35h10l10-10 10 10h16L82 14h-5Z" :fill="night ? '#5267a7' : '#c56b45'" />
    <path d="M74 54V43q4-4 8 0v11M92 38h4v6h-4" :fill="night ? '#ffbd61' : '#274941'" />
    <path d="M37 47c-6-4-1-26 5-28 5-1 11 22 6 27-3 3-9 3-11 1Zm77-9c-2-6 2-23 7-24 6 0 10 15 9 23-1 10-13 9-16 1Z" :fill="night ? '#738fd9' : '#35765a'" />
    <path d="M42 54V34m0 7 4-5m75 16V28m0 8-4-4" :stroke="night ? '#293257' : '#26473f'" stroke-width="1.6" stroke-linecap="round" />
    <path d="M10 55Q59 39 85 52t56 1q-12 8-67 6t-64-4" :fill="night ? '#394a77' : '#528d65'" />
    <path v-if="!night" d="M54 11q4-1 6 3 2-4 6-4m-33 0q3-1 4 2 2-3 5-3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
  </svg>
</template>
