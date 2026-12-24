import { ref, watch } from 'vue'
import { tr } from '../../i18n'

const stored = 'wealthtrack-idea'
export const ideas = [
  { id: 0, label: tr('designNow'), name: tr('designNow') },
  { id: 1, label: '1', name: tr('likeHome') },
  { id: 2, label: '2', name: tr('pickAYear') },
  { id: 3, label: '3', name: tr('oneTimeline') },
]
const idea = ref(Math.max(0, ideas.findIndex(({ id }) => String(id) === localStorage.getItem(stored))))
watch(idea, value => localStorage.setItem(stored, String(value)))

export function useIdea() { return idea }
