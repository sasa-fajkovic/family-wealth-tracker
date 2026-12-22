<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import { TriangleAlert } from '@lucide/vue'
import type { Answer, DangerPrompt } from '../../composables/useDangerConfirm'

const props = defineProps<{ question: DangerPrompt }>()
const emit = defineEmits<{ answer: [accepted: Answer] }>()
const dialog = ref<HTMLDialogElement>()
const final = ref(!props.question.review)
function focusCancel() {
  dialog.value?.querySelector<HTMLButtonElement>('[autofocus]')?.focus()
}
onMounted(() => {
  dialog.value?.showModal()
  focusCancel()
})
onBeforeUnmount(() => dialog.value?.close())

function proceed(event: MouseEvent) {
  if (event.detail > 1) return
  if (final.value) emit('answer', true)
  else {
    final.value = true
    nextTick(focusCancel)
  }
}
</script>

<template>
  <dialog ref="dialog" class="danger-confirm" aria-labelledby="danger-title" aria-describedby="danger-message"
    @cancel.prevent="emit('answer', false)" @keydown.esc.stop @keydown.enter="($event.repeat && $event.preventDefault())">
    <div aria-live="polite">
      <div v-if="question.review" class="danger-stage"><TriangleAlert aria-hidden="true" />{{ final ? $t('finalConfirmation') : $t('reviewChanges') }}</div>
      <h2 id="danger-title">{{ question.title }}</h2>
      <p id="danger-message">{{ final ? question.message : question.review }}</p>
    </div>
    <footer v-if="question.others" class="choices">
      <Button v-for="(other, index) in question.others" :key="other" type="button" :label="other" severity="secondary" outlined @click="emit('answer', index)" />
      <Button type="button" :label="question.action" severity="danger" outlined @click="emit('answer', true)" />
      <Button type="button" :label="$t('cancel')" autofocus severity="secondary" text @click="emit('answer', false)" />
    </footer>
    <footer v-else :class="{ final }">
      <Button type="button" :label="$t('cancel')" autofocus severity="secondary" outlined @click="emit('answer', false)" />
      <Button :key="String(final)" type="button" :label="final ? question.action : $t('continue')" :severity="final ? 'danger' : 'secondary'" @click="proceed" />
    </footer>
  </dialog>
</template>

<style scoped>
.danger-confirm {
  width: min(27rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto;
  padding: clamp(1rem, 4vw, 1.5rem); color: var(--wt-text); background: var(--wt-surface);
  border: 1px solid var(--wt-surface-border); border-radius: 1.15rem; overflow-wrap: anywhere;
  box-shadow: 0 16px 70px #10182429; overscroll-behavior: contain;
}
.danger-confirm::backdrop { background: rgb(12 22 31 / 46%); }
.danger-stage { display: flex; align-items: center; gap: .45rem; color: var(--wt-danger); font-size: .84rem; font-weight: 600; }
.danger-stage svg { width: 1.1rem; height: 1.1rem; }
h2 { margin: .65rem 0 .45rem; font-size: 1.22rem; font-weight: 650; letter-spacing: -.02em; line-height: 1.28; }
p { line-height: 1.55; font-size: .94rem; color: var(--wt-control-text); }
footer { margin-top: 1.4rem; display: flex; gap: .75rem; align-items: stretch; justify-content: space-between; }
footer.final { flex-direction: row-reverse; }
footer.choices { flex-direction: column; gap: .5rem; }
footer .p-button { min-height: 2.75rem; white-space: normal; }
</style>
