/**
 * Common translation languages shared by the Host (LLM prompt names and
 * free-provider language codes). The browser keeps its own display list in
 * client.src.js; codes here must match.
 */
export const LANGUAGES = [
  { code: 'zh', label: '中文', name: 'Simplified Chinese' },
  { code: 'zh-TW', label: '繁體中文', name: 'Traditional Chinese' },
  { code: 'en', label: 'English', name: 'English' },
  { code: 'ja', label: '日本語', name: 'Japanese' },
  { code: 'ko', label: '한국어', name: 'Korean' },
  { code: 'fr', label: 'Français', name: 'French' },
  { code: 'de', label: 'Deutsch', name: 'German' },
  { code: 'es', label: 'Español', name: 'Spanish' },
  { code: 'ru', label: 'Русский', name: 'Russian' },
  { code: 'pt', label: 'Português', name: 'Portuguese' },
  { code: 'it', label: 'Italiano', name: 'Italian' },
  { code: 'ar', label: 'العربية', name: 'Arabic' },
  { code: 'th', label: 'ไทย', name: 'Thai' },
  { code: 'vi', label: 'Tiếng Việt', name: 'Vietnamese' },
  { code: 'id', label: 'Bahasa Indonesia', name: 'Indonesian' },
  { code: 'tr', label: 'Türkçe', name: 'Turkish' },
  { code: 'nl', label: 'Nederlands', name: 'Dutch' },
  { code: 'pl', label: 'Polski', name: 'Polish' },
  { code: 'uk', label: 'Українська', name: 'Ukrainian' },
  { code: 'hi', label: 'हिन्दी', name: 'Hindi' },
]

const NAME_BY_CODE = Object.fromEntries(LANGUAGES.map(item => [item.code, item.name]))

/** Human-readable language name for the LLM prompt. */
export function languageName(code) {
  return NAME_BY_CODE[code] || String(code || '')
}

/**
 * Language code a free provider expects. Bing distinguishes scripts
 * (`zh-Hans` / `zh-Hant`); Google uses `zh-CN` / `zh-TW`.
 */
export function freeLanguageCode(target, provider) {
  if (provider === 'bing') {
    if (target === 'zh') return 'zh-Hans'
    if (target === 'zh-TW') return 'zh-Hant'
    return target
  }
  if (target === 'zh') return 'zh-CN'
  return target
}
