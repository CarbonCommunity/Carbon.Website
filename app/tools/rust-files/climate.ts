import type { AssetFile, AssetObject, AssetSource } from './asset-source'

export type WeatherId = 'clear' | 'overcast' | 'drizzle' | 'rain' | 'storm' | 'fog' | 'dust'

/** What one of the game's weather presets says. The sun, the sky and mirrors are parts of what they are on a clear day. */
export interface Weather {
  rain: number
  wind: number
  turbulence: number
  thunder: number
  sun: number
  ambient: number
  reflection: number
  /** 5 on a clear day. */
  fog: number
  /** How high the waves are. */
  ocean: number
  /** How much of the sky is covered, and how bright those clouds are. */
  cover: number
  clouds: number
  /** The blue of the sky, and how bright all of it is. */
  blue: number
  sky: number
}

export type Climate = Record<WeatherId, Weather>

/** The names of the game's presets. */
const PRESETS: Record<string, WeatherId> = { Clear: 'clear', Overcast: 'overcast', RainMild: 'drizzle', RainHeavy: 'rain', Storm: 'storm', Fog: 'fog', Dust: 'dust' }

/** The game's own, for whoever hasn't opened its files. */
export const CLIMATE: Climate = {
  clear: { rain: 0, wind: 0, turbulence: 0.2, thunder: 0, sun: 1, ambient: 1, reflection: 1, fog: 5, ocean: 1, cover: 0, clouds: 1, blue: 1.05, sky: 1.45 },
  overcast: { rain: 0, wind: 0.4, turbulence: 0.2, thunder: 0, sun: 0.45, ambient: 1, reflection: 1, fog: 6, ocean: 1.75, cover: 0.95, clouds: 1.25, blue: 0.75, sky: 1.05 },
  drizzle: { rain: 0.1, wind: 0.1, turbulence: 0.2, thunder: 0, sun: 0.45, ambient: 1, reflection: 1, fog: 6, ocean: 1.25, cover: 0.45, clouds: 1.05, blue: 0.35, sky: 1.25 },
  rain: { rain: 1, wind: 0.2, turbulence: 0.8, thunder: 0, sun: 0.14, ambient: 0.1, reflection: 0.58, fog: 12, ocean: 1.75, cover: 0.95, clouds: 1.95, blue: 0.25, sky: 0.91 },
  storm: { rain: 0.8, wind: 50, turbulence: 0.2, thunder: 1, sun: 0.35, ambient: 1, reflection: 1, fog: 10, ocean: 10, cover: 1, clouds: 0.25, blue: 0.35, sky: 0.95 },
  fog: { rain: 0, wind: 0, turbulence: 0.2, thunder: 0, sun: 0.45, ambient: 1, reflection: 1, fog: 28, ocean: 0, cover: 1, clouds: 0.55, blue: 0.25, sky: 0.95 },
  dust: { rain: 0, wind: 0, turbulence: 0.2, thunder: 0, sun: 0.45, ambient: 1, reflection: 1, fog: 28, ocean: 0, cover: 1, clouds: 0.55, blue: 0.25, sky: 0.95 },
}

/** The weather as the game's files have it now. What they don't say stays as it is above. */
export async function readClimate(db: AssetSource, prefabRoot: (path: string) => Promise<{ file: AssetFile; root: AssetObject } | null>): Promise<Climate> {
  const climate = { ...CLIMATE }
  const found = await prefabRoot('assets/bundled/prefabs/world/climate.prefab').catch(() => null)
  if (!found) return climate
  const owner = await db.resolve(found.file, (await found.file.read(found.root)).m_GameObject)
  for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
    const script = await db.resolve(owner!.file, component)
    if (!script || (await db.scriptName(script.file, script.info).catch(() => '')) !== 'Climate') continue
    for (const pointer of (await script.file.read(script.info)).WeatherPresets ?? []) {
      const preset = await db.resolve(script.file, pointer)
      const data = preset && (await preset.file.read(preset.info))
      const id = PRESETS[data?.m_Name]
      if (id) climate[id] = weatherOf(data, CLIMATE[id])
    }
  }
  return climate
}

function weatherOf({ Atmosphere, Clouds, ...data }: any, usual: Weather): Weather {
  const read: Record<keyof Weather, unknown> = {
    rain: data.Rain,
    wind: data.Wind,
    turbulence: data.WindTurbulence,
    thunder: data.Thunder,
    sun: data.DirectionalLightMultiplier,
    ambient: data.AmbientLightMultiplier,
    reflection: data.ReflectionMultiplier,
    fog: data.FogMultiplier,
    ocean: data.OceanScale,
    cover: Clouds?.Coverage,
    clouds: Clouds?.Brightness,
    blue: Atmosphere?.RayleighMultiplier,
    sky: Atmosphere?.Brightness,
  }
  const weather = { ...usual }
  for (const key of Object.keys(usual) as (keyof Weather)[]) {
    const value = read[key]
    // Below 0 the game means that the preset doesn't say.
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) weather[key] = value
  }
  return weather
}
