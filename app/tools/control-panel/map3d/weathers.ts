import { CLIMATE, type WeatherId } from '../../rust-files/climate'

/** The game's weather, from fair to foul. */
export const WEATHERS: { id: WeatherId; name: string; about: string; words: string }[] = [
  { id: 'clear', name: 'Clear', about: 'Sun and a few clouds. Clear nights have northern lights in the arctic', words: 'sunny fair aurora' },
  { id: 'overcast', name: 'Overcast', about: 'Clouds all over the sky, and some wind', words: 'cloudy grey' },
  { id: 'drizzle', name: 'Light rain', about: 'Some rain, with a rainbow while the sun is low. It snows in the arctic', words: 'snow snowing drizzle rainbow' },
  { id: 'rain', name: 'Heavy rain', about: 'Dark and wet. It snows in the arctic', words: 'snow snowing blizzard' },
  { id: 'storm', name: 'Storm', about: 'Rain, wind, lightning and high waves. It snows in the arctic', words: 'thunder lightning snow blizzard' },
  { id: 'fog', name: 'Fog', about: 'Nothing far away can be seen', words: 'mist haze' },
  { id: 'dust', name: 'Dust', about: 'Dust in the air, everywhere', words: 'sandstorm sand' },
]

/** Kept or loaded from somewhere, so it may be anything. */
export const weatherOr = (value: unknown, usual: WeatherId = 'clear'): WeatherId => (typeof value === 'string' && Object.hasOwn(CLIMATE, value) ? (value as WeatherId) : usual)
