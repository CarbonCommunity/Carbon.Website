import { shallowRef } from 'vue'
import { isPicture } from './logic'
import { newShowcase, readBrand, type ShowcaseData } from './showcase'
import { keep, kept } from './storage'

const KEY = 'showcase-brand'

export type Brand = Pick<ShowcaseData, 'mark' | 'outro'> & { logo: string | null }

/** The watermark, outro and logo somebody had last, for their next map. */
export const lastBrand = shallowRef<Brand | null>(null)
let isAsked = false

export function askBrand() {
  if (isAsked) return
  isAsked = true
  kept<{ logo?: string }>(KEY).then((x) => {
    if (x && !lastBrand.value) lastBrand.value = { ...readBrand(x), logo: isPicture(x.logo) ? x.logo : null }
  }).catch(() => {})
}

/** Nothing but what it starts with. */
export function freshShowcase(): ShowcaseData {
  const { mark, outro } = lastBrand.value ?? newShowcase()
  // The title is about the last map.
  return { ...newShowcase(), mark, outro: { ...outro, title: '' } }
}

export function rememberBrand(brand: Brand) {
  lastBrand.value = brand
  void keep(KEY, JSON.parse(JSON.stringify(brand))).catch(() => {})
}
