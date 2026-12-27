export function hideFocusRingAfterPress(root: HTMLElement) {
  document.addEventListener('pointerdown', () => { root.dataset.pressed = '' }, true)
  document.addEventListener('keydown', ({ key, altKey, ctrlKey, metaKey }) => { if (key !== 'Shift' && !altKey && !ctrlKey && !metaKey) delete root.dataset.pressed }, true)
}
