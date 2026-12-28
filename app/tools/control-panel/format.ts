import { language } from '../../lib/languages'

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const short = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
const onlyDay = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const long = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export const number = (value: number) => whole.format(value)
export const clock = (seconds: number) => short.format(seconds * 1000)
export const day = (seconds: number) => onlyDay.format(seconds * 1000)
export const date = (seconds: number) => long.format(seconds * 1000)

const unit = (unit: string) => new Intl.NumberFormat('en-US', { style: 'unit', unit, unitDisplay: 'narrow' })
const units = { day: unit('day'), hour: unit('hour'), minute: unit('minute'), second: unit('second') }
/** "3d". German has "12 Min." and "5 Sek.", which are too long and look like the end of a sentence. */
const inUnit = (value: number, name: keyof typeof units) => units[name].format(value).replace('Min.', 'min').replace('Sek.', 's').replace(/\.$/, '')

/** "3d 4h", "12m 5s": the two largest parts. */
export function duration(seconds: number) {
  const parts = [
    [Math.floor(seconds / 86400), 'day'],
    [Math.floor(seconds / 3600) % 24, 'hour'],
    [Math.floor(seconds / 60) % 60, 'minute'],
    [Math.floor(seconds) % 60, 'second'],
  ] as const
  const first = parts.findIndex(([value]) => value > 0)
  if (first < 0) return inUnit(0, 'second')
  return parts
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, name]) => inUnit(value, name))
    .join(' ')
}

export function bytes(value: number) {
  const units = ['B', 'KB', 'MB', 'GB']
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

/** 13.5 to 13:30. */
export const hour = (value: number) => `${String(Math.floor(value)).padStart(2, '0')}:${String(Math.floor((value % 1) * 60)).padStart(2, '0')}`

export const plural = (count: number, one: string, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`

/** A label as a word in a sentence. German writes its nouns with a capital there too. */
export const inSentence = (label: string) => (language === 'de' ? label : label.toLowerCase())

/** A value for a console command. Quotes and backslashes would end it early. */
export const quote = (text: string) => `"${text.replace(/["\\\p{Cc}]/gu, ' ').trim()}"`

export const withoutExtension = (file: string) => file.replace(/\.[^.]+$/, '')
