import { reactive, watch } from 'vue'

const KEY = 'carbon-sound'
/** Some microphones are quiet. */
export const LOUDEST_VOICES = 3

/** Whether the map editor and the 3D map make sounds, and how loud. The same for both, and remembered. Voices of players are turned on and off where the map shows them. */
export const soundSettings = reactive({ isOn: true, volume: 0.7, voices: 1 })

type Kind = 'sounds' | 'voices'
const outputs = new Map<AudioContext, { kind: Kind; gain: GainNode }>()
const levelOf = (kind: Kind) => (kind === 'voices' ? soundSettings.voices : soundSettings.isOn ? soundSettings.volume : 0)

function read(text: string | null) {
  try {
    const saved = JSON.parse(text ?? '{}') ?? {}
    if (typeof saved.isOn === 'boolean') soundSettings.isOn = saved.isOn
    if (Number.isFinite(saved.volume)) soundSettings.volume = Math.min(1, Math.max(0, saved.volume))
    if (Number.isFinite(saved.voices)) soundSettings.voices = Math.min(LOUDEST_VOICES, Math.max(0, saved.voices))
  } catch {
    // Unreadable counts as nothing saved.
  }
}

if (import.meta.client) {
  try {
    read(localStorage.getItem(KEY))
  } catch {
    // Blocked storage: the defaults are fine.
  }
  // Changed in another tab.
  window.addEventListener('storage', (event: StorageEvent) => event.key === KEY && read(event.newValue))
  watch(soundSettings, () => {
    for (const [context, { kind, gain }] of outputs) {
      if (context.state === 'closed') outputs.delete(context)
      else gain.gain.setTargetAtTime(levelOf(kind), context.currentTime, 0.05)
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(soundSettings))
    } catch {
      // Then it lasts until the page closes.
    }
  })
}

/** Where to connect sounds to instead of the speakers, so the settings count for them. */
export function outputOf(context: AudioContext, kind: Kind = 'sounds') {
  let output = outputs.get(context)
  if (!output) {
    output = { kind, gain: context.createGain() }
    output.gain.gain.value = levelOf(kind)
    output.gain.connect(context.destination)
    outputs.set(context, output)
  }
  return output.gain
}
