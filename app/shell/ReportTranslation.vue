<script setup lang="ts">
import { ExternalLink, MousePointerClick, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { language, LANGUAGES, plainPath } from '../lib/languages'
import { issueLink, type Known, originOf, report } from '../lib/report'

/** First somebody clicks the text that is wrong, then a form asks what it should say, and that opens as an issue on GitHub. */
const dialog = ref<HTMLDialogElement>()
const suggestion = ref<HTMLTextAreaElement>()
const isPicking = ref(false)
const box = ref<{ left: string; top: string; width: string; height: string }>()
const texts = ref<Known[]>()
const form = reactive({ text: '', page: '', suggestion: '', note: '' })

const current = LANGUAGES.find((x) => x.id === language)!
const english = computed(() => (texts.value && form.text ? [...new Set(originOf(form.text, texts.value).map((x) => x[1]))].join('\n') : ''))
// Only the path: what is behind it can be an invitation or a password.
const link = computed(() => issueLink({ language: current.name, ...form, english: english.value }))

/** What can be in the middle of a sentence. */
const INLINE = /^(A|ABBR|B|BR|CODE|EM|I|KBD|MARK|SMALL|SPAN|STRONG|SUB|SUP)$/
/** Neither has something to read. */
const EMPTY = /^(HTML|BODY|CANVAS|IMG|VIDEO|svg|path)$/

const hasOwnText = (element: Element) => [...element.childNodes].some((x) => x.nodeType === Node.TEXT_NODE && x.textContent!.trim())

/** The element with the whole sentence at this point, and what it says. */
function textAt(x: number, y: number): { element: Element; text: string } | undefined {
  let element = document.elementsFromPoint(x, y).find((e) => !e.closest('.report-translation'))
  if (!element || EMPTY.test(element.tagName)) element = element?.closest('button, a') ?? undefined
  if (!element) return
  while (INLINE.test(element.tagName) && element.parentElement && hasOwnText(element.parentElement)) element = element.parentElement
  const seen = element instanceof HTMLElement ? element.innerText.trim() : ''
  // A button with only a picture is known by what it says to screen readers.
  const said = element.closest('[aria-label], [title], [placeholder]')
  const text = seen || element.getAttribute('placeholder') || said?.getAttribute('aria-label') || said?.getAttribute('title') || ''
  return text && text.length < 2000 ? { element, text } : undefined
}

function look(event: PointerEvent) {
  const found = textAt(event.clientX, event.clientY)
  if (!found) return void (box.value = undefined)
  const { left, top, width, height } = found.element.getBoundingClientRect()
  box.value = { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` }
}

/** Nothing on the page may notice the click, or its menus would close. With Ctrl it does, to get to a text that isn't there yet. */
function hold(event: Event) {
  if (!(event instanceof MouseEvent) || event.ctrlKey || event.metaKey || (event.target instanceof Element && event.target.closest('.report-translation'))) return
  event.preventDefault()
  event.stopImmediatePropagation()
  if (event.type !== 'click') return
  const found = textAt(event.clientX, event.clientY)
  if (found) ask(found.text)
}

function leave(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopImmediatePropagation()
  close()
}

const HELD = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const
watch(isPicking, (is) => {
  box.value = undefined
  const change = is ? addEventListener : removeEventListener
  for (const name of HELD) change(name, hold, true)
  change('pointermove', look as EventListener, true)
  change('keydown', leave as EventListener, true)
})
onBeforeUnmount(() => (isPicking.value = false))

async function ask(text: string) {
  isPicking.value = false
  Object.assign(form, { text: text.replace(/\s+/g, ' ').trim(), page: plainPath(location.pathname), suggestion: '', note: '' })
  await nextTick()
  dialog.value?.showModal()
  suggestion.value?.focus()
  texts.value ??= await fetch(`/${language}/texts.json`)
    .then((x) => (x.ok ? x.json() : []))
    .catch(() => [])
}

function pickAgain() {
  dialog.value?.close()
  isPicking.value = true
}

/** The fields stay as they are, as a click on the link to GitHub closes this, too, and it would change before it opens. */
function close() {
  isPicking.value = false
  if (dialog.value?.open) dialog.value.close()
  report.isOpen = false
}

watch(
  () => report.isOpen,
  (isOpen) => {
    if (!isOpen) return
    const marked = getSelection()?.toString().trim()
    if (marked && marked.length < 2000) void ask(marked)
    else isPicking.value = true
  },
  { immediate: true }
)
</script>

<template>
  <Teleport to="body">
    <div v-if="isPicking" class="report-translation">
      <div v-if="box" class="box" :style="box" />
      <div class="hint" role="status">
        <MousePointerClick :size="18" aria-hidden="true" />
        <p>Click the text that is wrong. Hold <kbd>Ctrl</kbd> to use the page meanwhile.</p>
        <button type="button" class="button small" @click="close">Cancel</button>
      </div>
    </div>

    <dialog ref="dialog" class="report-translation" aria-labelledby="report-title" @cancel.prevent="close">
      <header>
        <h2 id="report-title">Report a translation</h2>
        <button type="button" class="close" aria-label="Close" @click="close"><X :size="18" /></button>
      </header>
      <dl>
        <dt>On the page</dt>
        <dd>{{ form.text }}</dd>
        <template v-if="english">
          <dt>In English</dt>
          <dd lang="en">{{ english }}</dd>
        </template>
      </dl>
      <label>What it should say<textarea ref="suggestion" v-model="form.suggestion" class="field" rows="3" maxlength="1000" /></label>
      <label>What is wrong with it, if you like<input v-model="form.note" class="field" maxlength="300" /></label>
      <footer>
        <a class="button primary" :href="link" target="_blank" rel="noopener" @click="close">Go on at GitHub<ExternalLink :size="15" aria-hidden="true" /></a>
        <button type="button" class="button" @click="pickAgain">Pick another text</button>
        <p>You see everything once more there before you send it. It needs an account.</p>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.box {
  position: fixed;
  z-index: 1000;
  outline: 2px solid var(--ember);
  outline-offset: 3px;
  background: var(--ember-tint);
  pointer-events: none;
}

.hint {
  position: fixed;
  bottom: 24px;
  left: 50%;
  z-index: 1001;
  display: flex;
  align-items: center;
  gap: 12px;
  width: max-content;
  max-width: calc(100vw - 32px);
  padding: 10px 12px 10px 16px;
  border: 1px solid var(--line-strong);
  background: var(--glass);
  backdrop-filter: var(--frost);
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.5);
  color: var(--text);
  font-size: 14.5px;
  transform: translateX(-50%);
}

.hint svg {
  flex: none;
  color: var(--ember);
}

dialog {
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  margin: auto;
  padding: 18px 20px 20px;
  border: 1px solid var(--line-strong);
  background: var(--glass);
  backdrop-filter: var(--frost);
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.5);
  color: var(--text);
  font-size: 14.5px;
}

dialog::backdrop {
  background: rgb(0 0 0 / 0.45);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

h2 {
  font-size: 18px;
}

.close {
  padding: 6px;
  color: var(--muted);
}

.close:hover {
  color: var(--text);
}

dl {
  margin: 10px 0 4px;
}

dt,
label {
  color: var(--muted);
  font-size: 13.5px;
}

dd {
  max-height: 120px;
  margin: 2px 0 10px;
  overflow-y: auto;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

label {
  display: block;
  margin-bottom: 12px;
}

.field {
  display: block;
  width: 100%;
  margin-top: 4px;
  resize: vertical;
}

footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

footer .button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

footer p {
  flex-basis: 100%;
  color: var(--muted);
  font-size: 13px;
}
</style>
