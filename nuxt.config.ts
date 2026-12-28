import tailwindcss from '@tailwindcss/vite'
import { languageScript, LANGUAGES } from './app/lib/languages'
import { headScript } from './app/lib/prefs'
import { language } from './build/i18n/current'
import { translations } from './build/i18n/plugin'
import site, { hostname } from './build/site'

/** Every other language is a build of its own below its name, made by scripts/build.mjs. It shares the pictures and videos with the English one. */
const isEnglish = language === 'en'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: [site],
  telemetry: false,
  devtools: { enabled: false },
  devServer: { port: 5173 },

  alias: { '@data': fileURL('./data') },
  dir: { public: fileURL(isEnglish ? './site/public' : './i18n/public') },
  buildDir: isEnglish ? '.nuxt' : `.nuxt-${language}`,
  pages: true,
  // Every import is written out, so a file says where its parts come from.
  components: false,
  imports: { autoImport: false },

  css: [
    '@fontsource-variable/archivo/wdth.css',
    '@fontsource-variable/jetbrains-mono',
    '~/styles/tokens.css',
    '~/styles/base.css',
    '~/styles/prose.css',
    '~/styles/code.css',
    '~/styles/depth.css',
    '~/styles/tailwind.css',
  ],

  app: {
    baseURL: isEnglish ? '/' : `/${language}/`,
    head: {
      htmlAttrs: { lang: LANGUAGES.find((x) => x.id === language)!.locale, dir: 'ltr' },
      charset: 'utf-8',
      viewport: 'width=device-width,initial-scale=1',
      script: [{ innerHTML: (isEnglish ? languageScript : '') + headScript, tagPriority: 'critical' }],
      link: [
        { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'alternate', type: 'application/rss+xml', title: 'Carbon news', href: '/rss.xml' },
      ],
      meta: [
        { name: 'theme-color', content: '#141312' },
        { property: 'og:site_name', content: 'Carbon' },
        { property: 'og:type', content: 'website' },
        { property: 'og:image', content: `${hostname}/social.png` },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
    },
  },

  // One stylesheet the browser keeps, not a copy of it in each of 800 pages.
  features: { inlineStyles: false },
  experimental: {
    // build/site.ts writes the data of pages to files of its own.
    payloadExtraction: false,
    appManifest: false,
  },

  vite: {
    plugins: [tailwindcss()],
    // Pictures are only in the English build, so addresses like /scenes/moon.webp have to stay as they are.
    vue: { include: [/\.vue$/, /\.md$/], ...(!isEnglish && { template: { transformAssetUrls: false } }) },
    build: { chunkSizeWarningLimit: 1500 },
    define: { __LANGUAGE__: JSON.stringify(language) },
    worker: { plugins: () => (isEnglish ? [] : [translations({ language })]) },
  },

  nitro: {
    preset: 'cloudflare_module',
    ...(!isEnglish && { output: { dir: fileURL(`./node_modules/.cache/languages/${language}`) } }),
    prerender: { crawlLinks: false, autoSubfolderIndex: false, failOnError: true, concurrency: 8 },
    cloudflare: {
      deployConfig: true,
      nodeCompat: true,
      wrangler: { name: 'carbonmod-site' },
    },
  },

  typescript: {
    tsConfig: { compilerOptions: { noUncheckedIndexedAccess: false, allowImportingTsExtensions: true } },
  },
})

function fileURL(path: string) {
  return new URL(path, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
}
