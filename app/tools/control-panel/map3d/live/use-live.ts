import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { LiveRefusal, LiveVector } from '../../../server/live'
import type { Reader, ServerConnection } from '../../../server/types'
import { LiveFeed } from './live-feed'

/** 'refused' has a reason in `why`. */
export type LiveStatus = 'off' | 'forbidden' | 'offline' | 'waiting' | 'on' | 'refused' | 'outdated'

/** Milliseconds of one of the server's frames, for everybody who watches together. */
export interface LiveCost {
  average: number
  longest: number
}

/** Where to look, in the game's space, and how far around it (m). */
export interface LiveView extends LiveVector {
  radius: number
}

/** How often it is looked at whether the camera moved (ms), and how far it has to for the server to hear of it (m). */
const LOOK_EVERY = 250
const LOOK_MOVED = 8
/** The server forgets who says nothing. */
const LOOK_AGAIN = 8000
/** Without any answer for this long the server doesn't know the question. */
const ANSWER_WAIT = 5000
/** One that said no is asked again after this long, as an owner can change that at any time. */
const REFUSED_WAIT = 30_000
/** The server waits for word that things arrive when too much of it is on its way. */
const SEEN_BYTES = 64 * 1024
const SEEN_EVERY = 500
/** Everything around a place somebody makes a picture of is there once nothing came for this long, after so much time at least, and at most (ms). */
const VISIT_CALM = 700
const VISIT_LEAST = 1200
const VISIT_MOST = 8000

/** The first byte of a message that starts over, or of one that says no. */
const START = 0
const REFUSED = 1

interface Around {
  connection: () => ServerConnection
  isOnline: () => boolean
  isAllowed: () => boolean
  /** Whether people want to see it. */
  isWanted: () => boolean
  /** Whether what players say should come too. */
  wantsVoices: () => boolean
  /** Null while there is no map to show it on. */
  view: () => LiveView | null
}

/** What happens on the server around the camera, for as long as it's wanted. Whoever draws it takes it from the feed, where a recording can come from as well. */
export function useLive({ connection, isOnline, isAllowed, isWanted, wantsVoices, view }: Around) {
  const feed = new LiveFeed()
  const why = ref<LiveRefusal | 'newer' | null>(null)
  const cost = shallowRef<LiveCost | null>(null)
  const viewers = ref(0)
  const isHeld = ref(false)
  const isSeen = ref(!document.hidden)
  /** It goes on in a tab nobody looks at, as something is made of it there. */
  const isNeeded = ref(false)
  const isOutdated = ref(false)
  const isAnswered = ref(false)

  const canRun = computed(() => isWanted() && isAllowed() && isOnline() && (isSeen.value || isNeeded.value) && !isHeld.value)
  const status = computed<LiveStatus>(() => {
    if (!isAllowed()) return 'forbidden'
    if (!isWanted()) return 'off'
    if (!isOnline()) return 'offline'
    if (isOutdated.value) return 'outdated'
    if (why.value) return 'refused'
    return isAnswered.value ? 'on' : 'waiting'
  })
  /** Whether there is something to draw: what the server sends, or what is played instead of it. */
  const isShown = computed(() => isHeld.value || (isWanted() && isAllowed()))
  const note = computed(() => noteOf(status.value, why.value, cost.value, viewers.value))

  let timer: ReturnType<typeof setInterval> | undefined
  let isStarted = false
  let looked: LiveView | null = null
  /** What the server was told about voices. */
  let hears = false
  /** Where to look instead of around the camera. */
  let elsewhere: LiveView | null = null
  let lookedAt = -Infinity
  /** When the first question went out that has no answer yet. */
  let askedAt: number | null = null
  let total = 0
  let told = 0
  let toldAt = -Infinity

  /** False when it didn't get out: the connection is about to say so by itself. */
  function send(...what: Parameters<ServerConnection['send']>) {
    try {
      connection().send(...what)
      return true
    } catch {
      return false
    }
  }

  function look(now: number) {
    const at = elsewhere ?? view()
    if (!at) return
    const hasMoved = !looked || at.radius !== looked.radius || Math.hypot(at.x - looked.x, at.y - looked.y, at.z - looked.z) > LOOK_MOVED
    const wait = why.value && why.value !== 'full' ? REFUSED_WAIT : LOOK_AGAIN
    const voices = wantsVoices()
    if (why.value ? now - lookedAt < wait : !hasMoved && voices === hears && now - lookedAt < wait) return
    const isSent = send('LiveLook', (w) => {
      for (const value of [at.x, at.y, at.z, at.radius]) w.float(value)
      // Older servers don't read on until here.
      w.bool(voices)
    })
    if (!isSent) return
    looked = at
    hears = voices
    lookedAt = now
    if (!isAnswered.value) askedAt ??= now
  }

  function tellSeen(now: number) {
    if (total === told || !send('LiveSeen', (w) => w.uint32(total))) return
    told = total
    toldAt = now
  }

  function tick() {
    const now = performance.now()
    if (askedAt !== null && now - askedAt > ANSWER_WAIT) {
      isOutdated.value = true
      return stop()
    }
    look(now)
    if (now - toldAt > SEEN_EVERY) tellSeen(now)
  }

  function start() {
    stop()
    isStarted = isAnswered.value = false
    looked = askedAt = null
    lookedAt = -Infinity
    // The server counts from the beginning again.
    total = told = 0
    timer = setInterval(tick, LOOK_EVERY)
    tick()
  }

  function stop() {
    if (timer === undefined) return
    clearInterval(timer)
    timer = undefined
    send('LiveStop')
  }

  function take(reader: Reader) {
    if (timer === undefined) return
    const count = reader.uint32()
    const message = reader.bytes(reader.remaining)
    // What is still on its way from before belongs to nothing that is known here.
    if (!isStarted && message[0] !== START && message[0] !== REFUSED) return
    askedAt = null
    isAnswered.value = true
    if (!isStarted || message[0] === START) told = 0
    if (message[0] === START) {
      isStarted = true
      why.value = null
    }
    total = count
    try {
      feed.receive(message)
    } catch {
      why.value = 'newer'
      return stop()
    }
    const now = performance.now()
    if (total - told >= SEEN_BYTES) tellSeen(now)
  }

  feed.follow({
    onRefused: (reason) => {
      // One that is played back has its own reasons.
      if (isHeld.value) return
      why.value = reason
      isStarted = false
    },
    onCost: ({ average, longest, viewers: count }) => {
      if (isHeld.value) return
      cost.value = { average, longest }
      viewers.value = count
    },
  })

  /** Nothing of the server is left, neither here nor on the map. */
  function forget() {
    cost.value = null
    viewers.value = 0
    if (feed.entities.size) feed.clear()
  }

  watch(connection, (now, before, onCleanup) => {
    onCleanup(now.on('LiveWorld', take))
    if (!before) return
    if (!isHeld.value) forget()
    isOutdated.value = false
    why.value = null
    if (canRun.value) start()
  }, { immediate: true })
  // Turned on again it gets another chance, and so does a server that is back: it may have a newer Carbon now.
  watch([isWanted, isOnline], ([isOn], [wasOn]) => {
    isOutdated.value = false
    why.value = null
    if (wasOn && !isOn && !isHeld.value) forget()
  }, { flush: 'sync' })
  watch(canRun, (runs) => (runs ? start() : stop()), { immediate: true })

  const onVisibility = () => (isSeen.value = !document.hidden)
  document.addEventListener('visibilitychange', onVisibility)
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    stop()
  })

  /** While held the server sends nothing and the feed is left alone, for whoever plays something into it. After that it starts over. */
  function hold(isOn: boolean) {
    if (isOn === isHeld.value) return
    isHeld.value = isOn
    if (!isOn) forget()
  }

  /** Has the server send what is around another place, and waits until it's there. */
  async function visit(at: LiveView, signal: AbortSignal) {
    if (status.value !== 'on' || isHeld.value) return
    elsewhere = at
    const start = performance.now()
    look(start)
    let time = 0
    while (time < VISIT_MOST && status.value === 'on') {
      await new Promise((resolve) => setTimeout(resolve, 100))
      signal.throwIfAborted()
      time = performance.now() - start
      const { isLoading, since } = feed.cellNews
      if (time > VISIT_LEAST && !isLoading && since > VISIT_CALM) break
    }
  }

  /** While something is made of it the feed stands still, also when nobody looks at the tab. */
  function keep(isOn: boolean) {
    isNeeded.value = isOn
    if (isOn) return feed.standStill()
    elsewhere = null
    feed.goOn()
  }

  return { feed, status, why, note, cost, viewers, isShown, isHeld, hold, visit, keep }
}

const WHY: Record<LiveRefusal | 'newer', string> = {
  off: 'The server has it turned off: LiveMap in config.webpanel.json.',
  full: 'As many people as the server allows are watching already. It tries again by itself.',
  broken: 'It stopped working on the server, whose console says why. Everything else goes on.',
  newer: 'The server’s Carbon is newer than this page. Reload it.',
}

function noteOf(status: LiveStatus, why: LiveRefusal | 'newer' | null, cost: LiveCost | null, viewers: number) {
  switch (status) {
    case 'off':
      return ''
    case 'forbidden':
      return 'Your account doesn’t have the map_entities permission.'
    case 'offline':
      return 'It shows once the server is connected.'
    case 'outdated':
      return 'The server’s Carbon is too old for this. Update it to see what happens on the map.'
    case 'refused':
      return WHY[why ?? 'broken']
    case 'waiting':
      return 'Asking the server.'
    case 'on':
      return [viewers > 1 ? `${viewers} people watch.` : 'Only you watch.', cost && `It takes ${costOf(cost.average)} ms of a server frame.`].filter(Boolean).join(' ')
  }
}

const costOf = (ms: number) => (ms < 0.005 ? 'less than 0.01' : ms.toFixed(ms < 1 ? 2 : 1))
