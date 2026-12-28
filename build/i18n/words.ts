import { language } from './current'

/** The few words the build itself puts into pages. */
const WORDS = {
  en: { tip: 'TIP', info: 'INFO', warning: 'WARNING', danger: 'DANGER', details: 'Details', copy: 'Copy Code', permalink: 'Permalink to' },
  de: { tip: 'TIPP', info: 'INFO', warning: 'ACHTUNG', danger: 'VORSICHT', details: 'Details', copy: 'Code kopieren', permalink: 'Link zu' },
  fr: { tip: 'ASTUCE', info: 'INFO', warning: 'ATTENTION', danger: 'DANGER', details: 'Détails', copy: 'Copier le code', permalink: 'Lien vers' },
  es: { tip: 'CONSEJO', info: 'INFO', warning: 'ATENCIÓN', danger: 'PELIGRO', details: 'Detalles', copy: 'Copiar código', permalink: 'Enlace a' },
  ru: { tip: 'СОВЕТ', info: 'ИНФО', warning: 'ВНИМАНИЕ', danger: 'ОПАСНО', details: 'Подробнее', copy: 'Скопировать код', permalink: 'Ссылка на' },
  zh: { tip: '提示', info: '信息', warning: '注意', danger: '危险', details: '详情', copy: '复制代码', permalink: '链接到' },
}
export const words = WORDS[language]
