/** Time (ms) that stands still while the page is in the background, where the server sends nothing. A demo would have a hole there. */
export function seenClock(onHidden: () => void) {
  let away = 0
  let hiddenAt = document.hidden ? performance.now() : null
  const onChange = () => {
    const now = performance.now()
    if (document.hidden) {
      hiddenAt ??= now
      onHidden()
    } else if (hiddenAt !== null) {
      away += now - hiddenAt
      hiddenAt = null
    }
  }
  document.addEventListener('visibilitychange', onChange)
  return { now: () => (hiddenAt ?? performance.now()) - away, stop: () => document.removeEventListener('visibilitychange', onChange) }
}
