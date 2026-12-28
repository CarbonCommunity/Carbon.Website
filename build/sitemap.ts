import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { href, isEnglishOnly, LANGUAGES } from '../app/lib/languages'

/** Lists every page for search engines in /sitemap.xml, each with the languages it is there in. */
export async function writeSitemap(outDir: string, hostname: string, addresses: string[]) {
  const urls = addresses
    .flatMap((address) => {
      if (isEnglishOnly(address)) return [`<url><loc>${hostname}${address}</loc></url>`]
      const all = LANGUAGES.map(({ id }) => ({ id, url: hostname + href(address, id) }))
      const links = all.map(({ id, url }) => `<xhtml:link rel="alternate" hreflang="${id}" href="${url}"/>`).join('')
      return all.map(({ url }) => `<url><loc>${url}</loc>${links}</url>`)
    })
    .join('')
  await writeFile(join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>`)
}
