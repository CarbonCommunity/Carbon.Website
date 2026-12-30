import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs before the page's own code. Folders only come through a file input, which a script can fill. The pointer is never
 * locked, as mouse events from here get no answer then. On foot, dragging looks around instead.
 */
const PREPARE = `
  Element.prototype.requestPointerLock = () => Promise.reject(new DOMException('Not here', 'NotSupportedError'))
  delete window.showDirectoryPicker
  delete Window.prototype.showDirectoryPicker
`

/** A place on the way, in a slight bend as a hand goes, without a jerk at either end. */
export function along([x, y], [toX, toY], part) {
  const eased = part ** 3 * (part * (part * 6 - 15) + 10)
  const bend = Math.sin(Math.PI * eased) * 0.05
  return [x + (toX - x) * eased - (toY - y) * bend, y + (toY - y) * eased + (toX - x) * bend]
}

const KEYS = { Escape: 27, Enter: 13, Tab: 9, Delete: 46, Shift: 16, Control: 17, Alt: 18 }

/** One tab. Everything is done with real mouse and key events, so the page behaves as for a person. */
export class Page {
  at = [800, 450]
  frames = null
  looks = []
  steps = []
  /** Where the pointer went, when a button was down, and from when it isn't shown. */
  ways = []
  focuses = []
  presses = []
  hidden = Infinity
  /** How long was left out of the recording so far (s). */
  skipped = 0
  isSkipping = false
  waiting = new Map()
  id = 0
  errors = []

  static async attach(target) {
    const page = new Page()
    page.target = target.id
    page.socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => Object.assign(page.socket, { onopen: resolve, onerror: reject }))
    page.socket.onmessage = ({ data }) => page.hear(JSON.parse(data))
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('DOM.enable')
    return page
  }

  static async open(port, url, { width, height, scale = 1, prepare = '' }) {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
    const page = await Page.attach(target)
    await page.resize(width, height, scale)
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prepare + PREPARE })
    await page.send('Page.navigate', { url })
    await page.front()
    return page
  }

  /** A tab behind another one only draws three times a second. */
  front() {
    return this.send('Page.bringToFront')
  }

  async resize(width, height, scale) {
    Object.assign(this, { width, height })
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  }

  hear(message) {
    if (message.id) {
      const { resolve, reject } = this.waiting.get(message.id)
      this.waiting.delete(message.id)
      return message.error ? reject(new Error(message.error.message)) : resolve(message.result)
    }
    if (message.method === 'Page.screencastFrame') {
      const { data, metadata, sessionId } = message.params
      void this.send('Page.screencastFrameAck', { sessionId })
      if (!this.isSkipping) this.frames?.push({ data, time: metadata.timestamp - this.skipped })
    }
    if (message.method === 'Page.javascriptDialogOpening') void this.send('Page.handleJavaScriptDialog', { accept: true })
    if (message.method === 'Runtime.exceptionThrown') this.errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      this.waiting.set(++this.id, { resolve, reject })
      this.socket.send(JSON.stringify({ id: this.id, method, params }))
    })
  }

  async run(code) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async until(code, { most = 60_000, what = code } = {}) {
    for (const end = Date.now() + most; Date.now() < end; await wait(200)) if (await this.run(`return !!(${code})`).catch(() => false)) return
    throw new Error(`Waited too long for: ${what}`)
  }

  /** The middle of the first thing that can be seen: a selector, or [selector, text it starts with]. */
  async find(what) {
    const [selector, text = ''] = Array.isArray(what) ? what : [what]
    const place = await this.run(`
      const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((x) => x.getClientRects().length && (x.textContent.trim() || x.title || x.getAttribute('aria-label') || '').startsWith(${JSON.stringify(text)}))
      if (!all[0]) return null
      all[0].scrollIntoView({ block: 'nearest' })
      const box = all[0].getBoundingClientRect()
      return [box.x + box.width / 2, box.y + box.height / 2]`)
    if (!place) throw new Error(`Not there: ${selector} ${text}`)
    return place
  }

  mouse(type, [x, y], more = {}) {
    return this.send('Input.dispatchMouseEvent', { type, x, y, modifiers: this.modifiers ?? 0, ...more })
  }

  /**
   * Goes there like a hand does, slower at both ends, and longer when it's far. The page only gets as many events as it
   * has time for. What is drawn on the clip later is the whole way, so it's smooth also while the editor is busy.
   */
  async move(to, ms, more = {}) {
    const [x, y] = Array.isArray(to) && typeof to[0] === 'number' ? to : await this.find(to)
    const from = this.at
    const far = Math.hypot(x - from[0], y - from[1])
    if (far < 1) return
    ms ??= Math.min(1000, 380 + far * 0.6)
    const begun = performance.now()
    const way = { begin: this.now(), from, to: [x, y] }
    for (let part = 0; part < 1; ) {
      part = Math.min(1, (performance.now() - begun) / ms)
      this.at = along(from, [x, y], part)
      await this.mouse('mouseMoved', this.at, more)
      await wait(8)
    }
    this.ways.push({ ...way, end: this.now() })
  }

  async click(to, { ms, button = 'left', count = 1 } = {}) {
    if (to) await this.move(to, ms)
    await wait(140)
    for (let i = 1; i <= count; i++) {
      this.presses.push({ begin: this.now(), end: this.now() + 0.1 })
      await this.mouse('mousePressed', this.at, { button, clickCount: i })
      await wait(50)
      await this.mouse('mouseReleased', this.at, { button, clickCount: i })
    }
  }

  /** Along these places with a button down. */
  async drag(places, { ms = 700, button = 'left' } = {}) {
    const buttons = { left: 1, right: 2, middle: 4 }[button]
    await this.move(places[0])
    await wait(120)
    const press = { begin: this.now(), end: Infinity }
    this.presses.push(press)
    await this.mouse('mousePressed', this.at, { button, buttons, clickCount: 1 })
    for (const place of places.slice(1)) await this.move(place, ms, { button, buttons })
    await this.mouse('mouseReleased', this.at, { button, clickCount: 1 })
    press.end = this.now()
  }

  async key(name, { hold = 40, ctrl = false, shift = false } = {}) {
    const code = KEYS[name] ? { Shift: 'ShiftLeft', Control: 'ControlLeft', Alt: 'AltLeft' }[name] ?? name : /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}` : name
    const event = { key: name, code, windowsVirtualKeyCode: KEYS[name] ?? name.toUpperCase().charCodeAt(0), modifiers: (ctrl ? 2 : 0) + (shift ? 8 : 0) }
const text = name === 'Enter' ? '\r' : name.length === 1 && !ctrl ? name : ''
    await this.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, ...(text ? { text } : {}) })
    await wait(hold)
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
  }

  async type(text, pace = 70) {
    for (const letter of text) {
      await this.send('Input.insertText', { text: letter })
      await wait(pace)
    }
  }

  async wheel(by, times = 1) {
    for (let i = 0; i < times; i++) {
      await this.mouse('mouseWheel', this.at, { deltaX: 0, deltaY: by })
      await wait(60)
    }
  }

  /** Puts files or a folder into a file input. */
  async files(selector, paths) {
    const { root } = await this.send('DOM.getDocument')
    const { nodeId } = await this.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    await this.send('DOM.setFileInputFiles', { nodeId, files: paths })
  }

  async shoot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })
    writeFileSync(path, Buffer.from(data, 'base64'))
  }

  /**
   * What stays bright from now on, while everything else gets dark: things on the page, or round places on the map as
   * { at, r }. Without any, all of it is bright.
   */
  async focus(...things) {
    const lit = []
    for (const thing of things) {
      if (thing.r) {
        lit.push(thing)
        continue
      }
      const [selector, text = ''] = Array.isArray(thing) ? thing : [thing]
      await this.find(thing)
      lit.push({ box: await this.run(`
        const it = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.getClientRects().length && (x.textContent.trim() || x.title || x.getAttribute('aria-label') || '').startsWith(${JSON.stringify(text)}))
        const { x, y, width, height } = it.getBoundingClientRect()
        return [x, y, width, height]`) })
    }
    this.focuses.push({ time: this.now(), lit })
  }

  /** Shows where something is, before the pointer goes there. */
  async point(what, ms = 750) {
    await this.focus(what)
    await wait(ms)
  }

  /** What the clip is close to from now on: a place and how much larger it gets. Without one it's all of the window. */
  async look(what = null, scale = 1) {
    const [x, y] = !what ? [this.width / 2, this.height / 2] : typeof what[0] === 'number' ? what : await this.find(what)
    this.looks.push({ time: this.now(), x: x / this.width, y: y / this.height, scale })
  }

  now() {
    return Date.now() / 1000 - this.skipped
  }

  /** What is written next to the clip from now on, and the key that does the same. */
  step(text, key) {
    this.steps.push({ time: this.now(), text, key })
  }

  /** Without a pointer from now on, for as long as the clip goes. */
  hidePointer() {
    this.hidden = this.now()
  }

  /** Leaves out what takes long and shows nothing. */
  /** Until the page answers the pointer at once. What was just loaded keeps it busy for a while, and that would be in the clip. */
  async calm(most = 40_000) {
    const [x, y] = this.at
    const begun = performance.now()
    for (let quick = 0, i = 0; quick < 25 && performance.now() - begun < most; i++) {
      const asked = performance.now()
      await this.mouse('mouseMoved', [x + (i % 2) * 3, y])
      await this.run('await new Promise(requestAnimationFrame)')
      quick = performance.now() - asked < 70 ? quick + 1 : 0
      await wait(30)
    }
    await this.mouse('mouseMoved', [x, y])
  }

  async skip(work) {
    const begun = Date.now()
    this.isSkipping = true
    try {
      await work()
    } finally {
      this.skipped += (Date.now() - begun) / 1000
      this.isSkipping = false
    }
  }

  async record() {
    Object.assign(this, { frames: [], looks: [], steps: [], ways: [], focuses: [], presses: [], hidden: Infinity, skipped: 0, start: this.at })
    await this.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 })
  }

  async stop() {
    await this.send('Page.stopScreencast')
    const { frames, looks, steps, ways, focuses, presses, hidden, start, width, height } = this
    this.frames = null
    return { frames, looks, steps, ways, focuses, presses, hidden, start, width, height }
  }
}

/**
 * A browser with a profile of its own, which stays between runs so Rust's files are read faster. Edge signs in by itself and
 * brings the extensions of whoever uses the computer, and one for passwords took the Enter key.
 */
export async function launch(profile, { isHeadless = true } = {}) {
  const path = EDGE.find(existsSync)
  if (!path) throw new Error('Neither Edge nor Chrome is here.')
  mkdirSync(profile, { recursive: true })
  const file = join(profile, 'DevToolsActivePort')
  rmSync(file, { force: true })
  const child = spawn(path, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio', '--hide-scrollbars=false', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--window-size=1600,900', ...(isHeadless ? ['--headless=new'] : []), 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 100 && !existsSync(file); i++) await wait(100)
  const port = Number(readFileSync(file, 'utf8').split('\n')[0])
  return { port, close: () => child.kill() }
}
