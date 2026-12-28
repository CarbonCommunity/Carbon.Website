import type { PrefabFacts } from '../../rust-files/catalog'

/** What burns, shines or plays from the start when it is on, or doesn't. */
const HAS_SWITCH = /Oven|^Stove$|LightSource|Lantern|Candle|^ElectricSwitch$|^EngineSwitch$|Generator$|BoomBox|^FlagTogglePhotoFrame$|FogMachine|StrobeLight|^Recycler$/
export const hasSwitch = (facts: PrefabFacts | null | undefined) => !!facts?.scripts.some((x) => HAS_SWITCH.test(x))
