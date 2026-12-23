<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from '../../composables/useTheme'

const props = defineProps<{ month: string }>()
const { theme } = useTheme()
const night = computed(() => theme.value === 'dark')
const number = computed(() => Number(props.month.slice(5)))

const land = [
  ['#b3cbdd', '#c9dbe8', '#9dbbd1', '#dce9f2'],
  ['#a9c4bd', '#c6d9d6', '#8fb3a6', '#d9e7ee'],
  ['#a9c795', '#bcd6a6', '#82b07a', '#92bd74'],
  ['#97c484', '#abd395', '#62a66e', '#78b563'],
  ['#8fc281', '#a3d28e', '#519d69', '#66ae5d'],
  ['#87b98a', '#98c795', '#478c62', '#5b9f58'],
  ['#8fc09a', '#a5cfa6', '#4d9a78', '#f0d596'],
  ['#dcc47c', '#e8d18a', '#c4a958', '#d5b75f'],
  ['#b9bd7a', '#c9ca86', '#90a45c', '#a5af60'],
  ['#d6ab69', '#e2bc7e', '#bb8849', '#bd8f50'],
  ['#aeb0a8', '#bdbdb3', '#929489', '#a1967f'],
  ['#b3cbdd', '#c9dbe8', '#9dbbd1', '#dce9f2'],
]
const leaves: Record<number, [string, string]> = {
  4: ['#8cc56a', '#6fb35c'], 5: ['#f3a9bf', '#ee93ae'], 6: ['#3f8a55', '#35765a'], 7: ['#3f8a55', '#35765a'],
  8: ['#5f8f4c', '#4f8048'], 9: ['#8fa244', '#a9a63e'], 10: ['#e08a35', '#c9552e'],
}
const trees = ['M37 47c-6-4-1-26 5-28 5-1 11 22 6 27-3 3-9 3-11 1Z', 'M114 38c-2-6 2-23 7-24 6 0 10 15 9 23-1 10-13 9-16 1Z']
const flakes = [[14, 12], [27, 27], [37, 7], [51, 15], [62, 5], [95, 6], [112, 9], [127, 20], [139, 7], [151, 24], [135, 33], [12, 34]]
const drops = [[127, 25], [135, 28], [143, 25], [151, 28], [131, 34], [147, 34]]

function tone(day: string, moonlit = 48) {
  return night.value ? `color-mix(in srgb, ${day} ${moonlit}%, #2f3f7d)` : day
}
const ground = computed(() => land[number.value - 1].map(color => tone(color)))
const leaf = computed(() => leaves[number.value])
const snow = computed(() => [12, 1].includes(number.value))
const cloudy = computed(() => [4, 11].includes(number.value))
const sun = computed(() => ({ 1: '#f7dfa6', 2: '#f7d891', 11: '#e6dcc0', 12: '#f7dfa6', 8: '#f5a94a' })[number.value] ?? '#f3bd56')
</script>
<template>
  <svg viewBox="0 0 165 60" fill="none" aria-hidden="true" :data-month="number">
    <g v-if="night" fill="#ffda91">
      <path d="M107 4a14.5 14.5 0 1 0 8 25c-12 0-19-15-8-25Z" />
      <path v-if="!cloudy && !snow" d="m55 5 1.4 4.6L61 11l-4.6 1.4L55 17l-1.4-4.6L49 11l4.6-1.4Zm83 9 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" />
      <circle cx="73" cy="8" r="1.2" />
      <circle cx="119" cy="9" r="1.2" />
    </g>
    <circle v-else cx="105" cy="21" :r="number === 8 ? 17 : 15" :fill="sun" />
    <g v-if="number === 4" stroke-width="3.4">
      <path d="M22 54a58 50 0 0 1 116 0" :stroke="tone('#e8706b', 70)" />
      <path d="M25.4 54a54.6 46.6 0 0 1 109.2 0" :stroke="tone('#f4bf55', 70)" />
      <path d="M28.8 54a51.2 43.2 0 0 1 102.4 0" :stroke="tone('#62a8d8', 70)" />
    </g>

    <path d="M37 53q22-23 45-18t39 2q23-7 42 17" :fill="ground[0]" />
    <path d="M79 54Q31 27 1 54Z" :fill="ground[1]" />
    <path d="M98 54Q119 40 158 54Z" :fill="ground[2]" />
    <template v-if="number === 7">
      <path d="M96 54q26-11 67-6l-3 8q-30 5-64-2Z" :fill="tone('#56b2cf', 62)" />
      <path d="M142 18v24h-13q3-16 13-24Z" :fill="tone('#ffffff', 80)" :stroke="tone('#c3d5dc')" stroke-width=".8" />
      <path d="M144 24q7 8 8 18h-8Z" :fill="tone('#ee7d5b', 75)" />
      <path d="M127 44h28q-3 6-7 6h-14q-5 0-7-6Z" :fill="tone('#a8583a', 70)" />
    </template>

    <g v-if="[2, 12].includes(number)">
      <path d="M90 27V15h6v18" :fill="night ? '#6573b4' : '#b0664a'" />
      <path v-if="snow" d="M89 13.5h8v3h-8Z" :fill="tone('#ffffff', 85)" />
    </g>
    <path d="M100 54V34l-19-19-21 19v20Z" :fill="night ? '#818ac3' : '#dfa76b'" />
    <path d="M79 54V34H60v20" :fill="night ? '#acb6ea' : '#fadd9c'" />
    <path d="M87 54V36H68v18" :fill="night ? '#d7e2ff' : '#fff3cd'" />
    <path d="m67 36 10-10 10 10" :fill="night ? '#d7e2ff' : '#fff3cd'" />
    <path d="M57 35h10l10-10 10 10h16L82 14h-5Z" :fill="night ? '#5267a7' : '#c56b45'" />
    <path v-if="snow" d="M56 34 77 13h5l22 21q-3 3-5-1t-6-1-5-5-5-3-4-4q-4 1-5 4t-5 3-5 5-4 1-4 1Z" :fill="tone('#ffffff', 88)" />
    <path d="M74 54V43q4-4 8 0v11M92 38h4v6h-4" :fill="night || [11, 12, 1].includes(number) ? '#ffbd61' : '#274941'" />

    <g v-if="leaf">
      <path v-for="(shape, i) in trees" :key="i" :d="shape" :fill="tone(leaf[i], 60)" />
      <path d="M42 54V34m0 7 4-5m75 16V28m0 8-4-4" :stroke="tone('#26473f', 40)" stroke-width="1.6" stroke-linecap="round" />
    </g>
    <path v-else :d="(number === 12 ? '' : 'M42 54V24m0 18 7-9m-7 2-7-8m7 3 5-6') + 'M121 52V19m0 18 7-9m-7 1-7-8m7 3 5-6'" :stroke="tone('#6d5547', 55)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

    <path d="M10 55Q59 39 85 52t56 1q-12 8-67 6t-64-4" :fill="ground[3]" />

    <template v-if="number === 1">
      <circle cx="25" cy="48.5" r="6.5" :fill="tone('#ffffff', 90)" :stroke="tone('#9dbbd1')" />
      <circle cx="25" cy="38.5" r="4.6" :fill="tone('#ffffff', 90)" :stroke="tone('#9dbbd1')" />
      <path d="M20 35.5h10M22 35v-5h6v5Z" :fill="tone('#33475b', 60)" :stroke="tone('#33475b', 60)" stroke-width="1.6" />
      <path d="m26 38.5 6 1.2-6 1Z" fill="#ef8a3c" />
      <path d="M20.5 43q4.5 2.5 9 0v5" stroke="#d9534f" stroke-width="2.2" stroke-linecap="round" />
    </template>
    <template v-else-if="number === 2">
      <path d="M97 11c-5-4-3.5-7-1.5-7q1.5 0 1.5 1.7Q97 4 98.5 4c2 0 3.5 3-1.5 7Zm10-1c-7-5-5-9-2.3-9Q107 1 107 3q0-2 2.3-2c2.7 0 4.7 4-2.3 9Z" transform="translate(-1 1)" :fill="tone('#e2607f', 80)" />
      <path d="M40 51q9-3 17 0-9 3-17 0Zm58 5q10-3 18 0-9 2-18 0Z" :fill="tone('#8fb98a')" />
      <path d="M22 55v-8q0-3 3-3m6 12v-8q0-3 3-3m94 9v-7q0-3 3-3" :stroke="tone('#4f9560', 60)" stroke-width="1.7" stroke-linecap="round" />
      <path d="M23 44h4.5l.6 5h-5.7Zm9 1h4.5l.6 5h-5.7Zm97 0h4.5l.6 5h-5.7Z" :fill="tone('#ffffff', 90)" :stroke="tone('#a9c2b8')" stroke-width=".8" />
    </template>
    <template v-else-if="number === 3">
      <g :fill="tone('#9ed07a', 65)">
        <circle v-for="[x, y] in [[49, 32], [35, 26], [47, 23], [42, 22], [128, 27], [114, 20], [126, 17], [121, 17]]" :key="x + '-' + y" :cx="x" :cy="y" r="2.3" />
      </g>
      <path d="M18 56v-6m9 6v-7m9 5v-5m93 7v-7m9 5v-5" :stroke="tone('#4f9560', 60)" stroke-width="1.7" stroke-linecap="round" />
      <path d="M14.5 45q1.7 1 3.5-1 1.8 2 3.5 1 0 6.5-3.5 6.5T14.5 45Zm18-1q1.7 1 3.5-1 1.8 2 3.5 1 0 6.5-3.5 6.5T32.5 44Zm93 1q1.7 1 3.5-1 1.8 2 3.5 1 0 6.5-3.5 6.5t-3.5-6.5Z" :fill="tone('#8f67c4', 75)" />
      <path d="M23.5 44q1.7 1 3.5-1 1.8 2 3.5 1 0 6.5-3.5 6.5T23.5 44Zm111 0q1.7 1 3.5-1 1.8 2 3.5 1 0 6.5-3.5 6.5t-3.5-6.5Z" :fill="tone('#f3bd3f', 80)" />
    </template>
    <template v-else-if="number === 5">
      <g :fill="tone('#ffffff', 80)">
        <circle v-for="[x, y] in [[41, 26], [38, 34], [45, 33], [41, 41], [120, 21], [117, 29], [125, 28], [120, 36]]" :key="x + '-' + y" :cx="x" :cy="y" r="1.5" />
      </g>
      <g :fill="tone('#f7c948', 80)">
        <circle v-for="[x, y] in [[18, 53], [30, 50], [54, 50], [112, 54], [128, 54]]" :key="x" :cx="x" :cy="y" r="2" />
      </g>
      <path d="M18 27q-7-8-8-2t8 4q-5 5-1 6t2-6q5 6 7 2t-6-5q8 0 6-5t-8 6Zm129-8q-6-7-7-2t7 4q-4 4-1 5t2-5q4 5 6 2t-5-5q7 0 5-4t-7 5Z" :fill="tone('#f08a4b', 80)" />
    </template>
    <template v-else-if="number === 6">
      <path d="M17 56v-7m10 6v-8m10 7v-7m91 8v-7m10 6v-7" :stroke="tone('#2f6b45', 60)" stroke-width="1.6" stroke-linecap="round" />
      <g :fill="tone('#e0483e', 80)">
        <circle v-for="[x, y] in [[17, 47], [27, 45], [37, 45], [128, 47], [138, 46]]" :key="x" :cx="x" :cy="y" r="3.4" />
      </g>
      <g :fill="tone('#3a2b2b')">
        <circle v-for="[x, y] in [[17, 47], [27, 45], [37, 45], [128, 47], [138, 46]]" :key="x" :cx="x" :cy="y" r="1.1" />
      </g>
    </template>
    <template v-else-if="number === 7">
      <path d="M25 56 21 32" :stroke="tone('#8a6a4a', 60)" stroke-width="1.8" stroke-linecap="round" />
      <path d="M4 38Q6 22 20 20t19 12Z" :fill="tone('#ffffff', 85)" />
      <path d="M4 38Q6 22 20 20q-7 6-6 16.3Zm19-3q0-10-3-15 13 2 19 12Z" :fill="tone('#e8604c', 80)" />
    </template>
    <template v-else-if="number === 8">
      <path d="M14 56V38m11 17V33m11 20V39m-22 10q-5 0-6-4m17 3q6 0 7-4" :stroke="tone('#4f8048', 60)" stroke-width="1.9" stroke-linecap="round" />
      <g v-for="[x, y] in [[14, 36], [25, 30], [36, 37]]" :key="x">
        <circle :cx="x" :cy="y" r="4.4" :stroke="tone('#f6b92f', 85)" stroke-width="3.2" stroke-dasharray="2.4 1.1" />
        <circle :cx="x" :cy="y" r="3.3" :fill="tone('#6b4023', 60)" />
      </g>
      <circle cx="138" cy="46" r="8.5" :fill="tone('#eec75d', 70)" :stroke="tone('#b98d35', 60)" stroke-width="1.4" />
      <path d="M138 46q3-2 3 1.5t-5 2.5-4-6 8-3.5 4 9" :stroke="tone('#b98d35', 60)" stroke-width="1.3" stroke-linecap="round" />
    </template>
    <template v-else-if="number === 9">
      <g :fill="tone('#d8402f', 80)">
        <circle v-for="[x, y] in [[41, 27], [38, 36], [46, 35], [42, 43], [120, 21], [117, 31], [126, 29], [121, 38], [55, 51], [112, 53]]" :key="x + '-' + y" :cx="x" :cy="y" r="2.3" />
      </g>
      <path d="m18 3 9 8-6 12-9-9Z" :fill="tone('#e2674a', 80)" />
      <path d="m18 3 3 20 6-12Z" :fill="tone('#f3bd56', 80)" />
      <path d="M21 23q-7 5 0 10t-3 13" :stroke="tone('#5e6b63')" stroke-width="1.2" stroke-linecap="round" />
      <path d="m16 29 7-1-1 4Zm3 9 6-2v4Z" :fill="tone('#4d8fc0', 80)" />
    </template>
    <template v-else-if="number === 10">
      <g :fill="tone('#e8762c', 80)" :stroke="tone('#b8511b', 70)" stroke-width="1.1">
        <path v-for="[x, y, size] in [[20, 49, 1.25], [35, 51, .85], [135, 50, 1.15]]" :key="x" d="M0-5c4-2 8 0 8 4.5S4 6 0 5c-4 1-8-.5-8-5.5S-4-7 0-5Zm0 0q-4 5 0 10m0-10q4 5 0 10" :transform="`translate(${x} ${y}) scale(${size})`" />
      </g>
      <path d="m20 42 2-4m13 9 1.5-3m98.5 0 2-4" :stroke="tone('#4f7a3c', 60)" stroke-width="2" stroke-linecap="round" />
      <path d="M22 17q5-5 8 0-5 4-8 0Zm32 6q1-6 6-5-1 6-6 5Zm-43 9q5-4 7 1-5 3-7-1ZM137 13q5-5 8 0-5 4-8 0Zm11 15q1-6 6-5-1 6-6 5Zm-15 6q5-4 7 1-5 3-7-1ZM50 7q5-4 7 1-5 3-7-1Z" :fill="tone('#d9652b', 80)" />
    </template>
    <template v-else-if="number === 11">
      <path d="M12 41h34M4 47h26m84-5h36m-22 6h34M52 47h14" :stroke="tone('#eef0ee', 60)" stroke-width="2.8" stroke-linecap="round" opacity=".85" />
      <path d="M22 54q5-4 7 1-5 3-7-1Zm84 0q5-4 7 1-5 3-7-1Zm26 0q5-4 7 1-5 3-7-1ZM44 51q5-4 7 1-5 3-7-1Z" :fill="tone('#b5673a', 75)" />
    </template>
    <template v-else-if="number === 12">
      <path d="M27 58v-6" :stroke="tone('#6d5547', 55)" stroke-width="4" />
      <path d="m27 13 9 13h-4l8 11h-4l9 15H9l9-15h-4l8-11h-4Z" :fill="tone('#2f7a55', 65)" />
      <path d="m27 5 2 4.8 5.2.4-4 3.3 1.3 5L27 15.8l-4.5 2.7 1.3-5-4-3.3 5.2-.4Z" fill="#ffc94d" />
      <g v-for="([x, y], i) in [[26, 24], [31, 31], [23, 34], [30, 41], [18, 45], [27, 48], [37, 47]]" :key="i">
        <circle :cx="x" :cy="y" r="1.9" :fill="['#ffd45e', '#ef5b52', '#7cc7f0'][i % 3]" />
      </g>
      <path d="M94 11q-4-3 0-5t0-5" :stroke="tone('#a9b6c0', 60)" stroke-width="2.2" stroke-linecap="round" />
    </template>

    <template v-if="cloudy">
      <path d="M126 22q-7 0-7-6t7-6q2-8 10-8 7 0 9 6 11-1 11 7 0 7-8 7Z" :fill="tone(number === 4 ? '#dfe7ec' : '#a3abb0', 70)" />
      <path v-if="number === 11" d="M17 25q-7 0-7-6t7-6q2-8 10-8 7 0 9 6 11-1 11 7 0 7-8 7Z" :fill="tone('#b4bbbf', 65)" />
      <path :d="[...drops, ...(number === 11 ? drops.map(([x, y]) => [x - 109, y + 3]) : [])].map(([x, y]) => `M${x} ${y}l-1.5 4`).join('')" :stroke="tone('#5b9ccb', 75)" stroke-width="1.8" stroke-linecap="round" />
    </template>
    <g v-if="snow" :fill="night ? '#e4ecff' : '#8fb1ca'">
      <circle v-for="[x, y] in flakes.slice(number === 12 ? 3 : 0)" :key="x" :cx="x" :cy="y" r="1.5" />
    </g>
    <path v-if="!night && [3, 6].includes(number)" d="M54 11q4-1 6 3 2-4 6-4m-33 0q3-1 4 2 2-3 5-3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
  </svg>
</template>
