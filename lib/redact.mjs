/**
 * Redaction before text leaves the Host for translation.
 *
 * Sensitive spans are replaced by placeholders (⟦R1⟧ ...) before the text is
 * sent to the model or a free engine, and restored in the translated result.
 * The cache stores only the placeholder form, so secrets never land in the
 * cache file. Pure functions; unit-tested in test/redact.test.mjs.
 */

const PLACEHOLDER_OPEN = '⟦R'
const PLACEHOLDER_CLOSE = '⟧'

/** Ordered: block-shaped secrets first, then token shapes, then PII. */
export const REDACTION_PATTERNS = [
  {
    name: 'private-key',
    re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  },
  { name: 'sk-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: 'github-pat', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'bearer', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  { name: 'url-credential', re: /(?<=:\/\/)[^\s/@:]+:[^\s/@]+@/gi },
  { name: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { name: 'cn-mobile', re: /(?<!\d)1[3-9]\d{9}(?!\d)/g },
  {
    name: 'secret-assignment',
    re: /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|passwd|token)\b\s*[:=]\s*['"]?[A-Za-z0-9_\-./+]{12,}['"]?/gi,
  },
]

/**
 * Replace sensitive spans with placeholders.
 * @param {string} text
 * @returns {{ text: string, tokens: Array<{ placeholder: string, value: string, name: string }> }}
 */
export function redactText(text) {
  let output = String(text === null || text === undefined ? '' : text)
  const tokens = []
  for (const pattern of REDACTION_PATTERNS) {
    pattern.re.lastIndex = 0
    output = output.replace(pattern.re, (match) => {
      // A placeholder that is already present is not sensitive text.
      if (match.startsWith(PLACEHOLDER_OPEN)) return match
      const placeholder = `${PLACEHOLDER_OPEN}${tokens.length + 1}${PLACEHOLDER_CLOSE}`
      tokens.push({ placeholder, value: match, name: pattern.name })
      return placeholder
    })
  }
  return { text: output, tokens }
}

/**
 * Put the original values back into a translated string.
 * @param {string} translated
 * @param {Array<{ placeholder: string, value: string }>} tokens
 * @returns {{ ok: boolean, text: string, missing: string[] }}
 */
export function restoreText(translated, tokens) {
  let output = String(translated === null || translated === undefined ? '' : translated)
  const missing = []
  for (const token of tokens || []) {
    const before = output
    output = output.split(token.placeholder).join(token.value)
    if (before === output) missing.push(token.placeholder)
  }
  return { ok: missing.length === 0, text: output, missing }
}

/** Whether any placeholder from the list is still present in the text. */
export function hasAnyPlaceholder(text, tokens) {
  const value = String(text === null || text === undefined ? '' : text)
  return (tokens || []).some(token => value.includes(token.placeholder))
}
