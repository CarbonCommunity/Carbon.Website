import { computed, ref, watch } from 'vue'

/** How large the text of the console is. The same for all servers, and kept in this browser. */
const KEY = 'carbon-panel-console-size'
const NORMAL = 12.5
const SMALLEST = 8.5
const LARGEST = 24.5
/** How far two fingers have to go on a touchpad for one step. The wheel of a mouse makes one each time. */
const PINCH = 12

const clamp = (size: number) => Math.min(LARGEST, Math.max(SMALLEST, size))
const size = ref(clamp(Number(typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || NORMAL))
watch(size, (value) => (value === NORMAL ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, String(value))))

export function useTextSize() {
  const lineHeight = computed(() => Math.round(size.value * 1.44))
  let pinched = 0

  /** For the wheel over the text. Without Ctrl it scrolls as always. */
  function onWheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return
    // Or the browser makes the whole page larger.
    event.preventDefault()
    const isPinch = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(event.deltaY) < 50
    pinched = isPinch ? pinched + event.deltaY : 0
    if (isPinch && Math.abs(pinched) < PINCH) return
    size.value = clamp(size.value - Math.sign(isPinch ? pinched : event.deltaY))
    pinched = 0
  }

  return {
    onWheel,
    lineHeight,
    style: computed(() => ({ '--text-size': `${size.value}px`, '--line-height': `${lineHeight.value}px` })),
    percent: computed(() => Math.round((size.value / NORMAL) * 100)),
    reset: () => void (size.value = NORMAL),
  }
}
