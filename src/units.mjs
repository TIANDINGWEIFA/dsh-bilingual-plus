/**
 * Markdown 单元切分（纯函数，可在 Node 里单测）。
 *
 * 目标：把一段助手正文 Markdown 切成"可翻译单元"，同时保证 **渲染时原文一字不丢**。
 * 与 dsh-bilingual 的 `markdown.cjs` 同源（MIT，© Hemuchuan），此处只保留切分与
 * 语言判断，把"把译文插回字符串"换成了"按单元渲染 + 折叠行"。
 *
 * 约定：
 *   - 代码围栏、块级公式、缩进代码、块级 HTML、分隔线 **不参与翻译**，但必须原样保留，
 *     它们会落进相邻的 `raw` 段；
 *   - 连续的列表项合并成一个单元（否则有序列表每渲染一段就重新从 1 编号）；
 *   - 每个单元带 lineStart / lineEnd（0 基、含端点），渲染时用原始行重建，不做格式化。
 */

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g
const LATIN_RE = /[A-Za-z]/g
const BLOCK_TAG_RE = /^\s*<(?:address|article|aside|blockquote|details|div|dl|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|main|nav|ol|p|pre|section|summary|table|ul|video|audio|iframe|script|style|svg)\b/i

function countMatches(text, regex) {
  const matches = String(text).match(regex)
  return matches === null ? 0 : matches.length
}

export function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line)
}

function isHorizontalRule(line) {
  return /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)
}

function isFenceStart(line) {
  return /^\s*(`{3,}|~{3,})/.test(line)
}

function isBlockStart(line) {
  return (
    /^(#{1,6})\s+/.test(line) ||
    /^\s*>/.test(line) ||
    isFenceStart(line) ||
    /^\s*\$\$/.test(line) ||
    isHorizontalRule(line) ||
    /^\s*([-*+]|\d+[.)])\s+/.test(line) ||
    BLOCK_TAG_RE.test(line)
  )
}

/**
 * 把一段 Markdown 切成可翻译单元。
 * @param {string} text - 原始 Markdown。
 * @returns {Array<{kind: string, lineStart: number, lineEnd: number, content: string}>}
 */
export function splitUnits(text) {
  const source = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : ''
  const lines = source.split('\n')
  const units = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (line.trim() === '') {
      i += 1
      continue
    }

    if (isFenceStart(line)) {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
      const fenceChar = fenceMatch[1].charAt(0)
      const fenceLen = fenceMatch[1].length
      i += 1
      while (i < lines.length) {
        const closeMatch = lines[i].match(/^\s*(`{3,}|~{3,})\s*$/)
        if (closeMatch !== null && closeMatch[1].charAt(0) === fenceChar && closeMatch[1].length >= fenceLen) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }

    if (/^\s*\$\$/.test(line)) {
      i += 1
      while (i < lines.length && !/\$\$\s*$/.test(lines[i])) i += 1
      i += 1
      continue
    }

    if (line.indexOf('|') !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const tableStart = i
      const tableLines = [line, lines[i + 1]]
      i += 2
      while (i < lines.length && lines[i].trim() !== '' && lines[i].indexOf('|') !== -1) {
        tableLines.push(lines[i])
        i += 1
      }
      const tableContent = tableLines.join('\n').trim()
      if (tableContent !== '') {
        units.push({ kind: 'table', lineStart: tableStart, lineEnd: i - 1, content: tableContent })
      }
      continue
    }

    if (BLOCK_TAG_RE.test(line)) {
      i += 1
      while (i < lines.length && lines[i].trim() !== '') i += 1
      continue
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/)
    if (headingMatch !== null) {
      const headingContent = headingMatch[2].replace(/\s+#+\s*$/, '').trim()
      if (headingContent !== '') {
        units.push({ kind: 'heading', lineStart: i, lineEnd: i, content: headingContent })
      }
      i += 1
      continue
    }

    const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)
    if (listMatch !== null) {
      const indent = listMatch[1].length
      const marker = listMatch[2]
      const contentIndent = indent + marker.length + 1
      let j = i + 1
      while (j < lines.length) {
        const next = lines[j]
        if (next.trim() === '') break
        const lead = next.match(/^\s*/)[0].length
        if (/^(\s*)([-*+]|\d+[.)])\s+/.test(next)) break
        if (lead <= indent) break
        j += 1
      }
      const contentLines = lines.slice(i, j)
      const firstContent = listMatch[3]
      const rest = contentLines.slice(1).map(part => part.replace(new RegExp('^\\s{0,' + contentIndent + '}'), ''))
      const listContent = [firstContent].concat(rest).join('\n').trim()
      if (listContent !== '') {
        units.push({ kind: 'list', lineStart: i, lineEnd: j - 1, content: listContent, indent, contentIndent })
      }
      i = j
      continue
    }

    if (/^\s*>/.test(line)) {
      let q = i
      const quoteParts = []
      while (q < lines.length && /^\s*>/.test(lines[q])) {
        quoteParts.push(lines[q].replace(/^\s*>\s?/, ''))
        q += 1
      }
      const quoteContent = quoteParts.join('\n').trim()
      if (quoteContent !== '') {
        units.push({ kind: 'quote', lineStart: i, lineEnd: q - 1, content: quoteContent })
      }
      i = q
      continue
    }

    if (isHorizontalRule(line)) {
      i += 1
      continue
    }

    if (/^( {4,}|\t)/.test(line) && !/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      i += 1
      while (i < lines.length && (lines[i].trim() === '' || /^( {4,}|\t)/.test(lines[i]))) i += 1
      continue
    }

    let p = i
    const paragraphParts = []
    while (p < lines.length && lines[p].trim() !== '') {
      if (p > i && isBlockStart(lines[p])) break
      if (p > i && lines[p].indexOf('|') !== -1 && p + 1 < lines.length && isTableSeparator(lines[p + 1])) break
      paragraphParts.push(lines[p])
      p += 1
    }
    if (p === i) {
      i += 1
      continue
    }
    const paragraphContent = paragraphParts.join('\n').trim()
    if (paragraphContent !== '') {
      units.push({ kind: 'paragraph', lineStart: i, lineEnd: p - 1, content: paragraphContent })
    }
    i = p
  }

  return units
}

/**
 * 把整段正文切成"渲染段"：每个可翻译单元一段，单元之间的空隙（代码块、公式、分隔线等）
 * 合成 `raw` 段原样渲染，保证原文完整。
 * @param {string} text - 原始 Markdown。
 * @returns {Array<{kind: string, start: number, end: number, text: string, units: object[]}>}
 */
export function segmentsOf(text) {
  const source = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : ''
  const lines = source.split('\n')
  const segments = []
  let cursor = 0

  const pushRaw = (start, end) => {
    if (end < start) return
    segments.push({ kind: 'raw', start, end, text: lines.slice(start, end + 1).join('\n'), units: [] })
  }

  for (const unit of splitUnits(source)) {
    if (unit.lineStart > cursor) pushRaw(cursor, unit.lineStart - 1)
    const last = segments[segments.length - 1]
    if (
      unit.kind === 'list' &&
      last !== undefined &&
      last.kind === 'list' &&
      last.end + 1 === unit.lineStart
    ) {
      // One list run stays one render unit so ordered numbering survives.
      last.end = unit.lineEnd
      last.text = lines.slice(last.start, last.end + 1).join('\n')
      last.units.push(unit)
    } else {
      segments.push({
        kind: unit.kind,
        start: unit.lineStart,
        end: unit.lineEnd,
        text: lines.slice(unit.lineStart, unit.lineEnd + 1).join('\n'),
        units: [unit],
      })
    }
    cursor = unit.lineEnd + 1
  }
  if (cursor < lines.length) pushRaw(cursor, lines.length - 1)

  return segments.filter(segment => segment.text.trim() !== '' || segment.kind === 'raw')
}

/** 稳定短哈希（FNV-1a 32 位），用作折叠状态键。 */
export function unitHash(text) {
  let hash = 0x811c9dc5
  const source = String(text)
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function textForLanguage(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_~>#]/g, ' ')
}

const KANA_RE = /[\u3040-\u30ff]/g
const HANGUL_RE = /[\uac00-\ud7af\u1100-\u11ff]/g
const CYRILLIC_RE = /[\u0400-\u04ff]/g
const ARABIC_RE = /[\u0600-\u06ff]/g
const THAI_RE = /[\u0e00-\u0e7f]/g
const DEVANAGARI_RE = /[\u0900-\u097f]/g

/** 判断主要语言：按文字系统区分；拉丁语系统一返回 'en'（其余请手动指定源语言）。 */
export function languageOf(text) {
  const plain = textForLanguage(text)
  if (countMatches(plain, KANA_RE) > 0) return 'ja'
  if (countMatches(plain, HANGUL_RE) > 0) return 'ko'
  if (countMatches(plain, CYRILLIC_RE) > 0) return 'ru'
  if (countMatches(plain, ARABIC_RE) > 0) return 'ar'
  if (countMatches(plain, THAI_RE) > 0) return 'th'
  if (countMatches(plain, DEVANAGARI_RE) > 0) return 'hi'
  const cjk = countMatches(plain, CJK_RE)
  const latin = countMatches(plain, LATIN_RE)
  const total = cjk + latin
  if (total < 2) return null
  const cjkRatio = cjk / total
  const latinRatio = latin / total
  if (cjk >= 2 && (cjkRatio >= 0.3 || /[。！？；：，、]/.test(plain))) return 'zh'
  if (latinRatio > 0.6 && /\s/.test(plain.trim())) return 'en'
  if (cjk > 0) return 'zh'
  return null
}

/**
 * 该单元值不值得送翻；返回 { source, target } 或 null。
 * @param {object} unit
 * @param {{source?: string, target?: string}} [policy] - source: auto 或语言码；target: auto-other 或语言码
 */
export function translationTarget(unit, policy) {
  if (unit === null || unit === undefined) return null
  if (['heading', 'paragraph', 'list', 'quote', 'table'].indexOf(unit.kind) === -1) return null
  const content = String(unit.content || '').trim()
  if (content.length < 2) return null
  // 单段过长不送：防止一次翻译烧掉大量 token（宿主侧另有 8000 字符硬上限）。
  if (content.length > 4000) return null
  if (/^(https?:\/\/|www\.)\S+$/i.test(content)) return null
  if (/^\s*!?\[[^\]]*\]\([^)]*\)\s*$/.test(content)) return null
  const noCjk = countMatches(content, CJK_RE) === 0
  const symbols = countMatches(content, /[{}[\]();=<>|\\]/g)
  if (unit.kind !== 'table' && noCjk && content.length > 0 && symbols / content.length > 0.22) return null
  if (unit.kind !== 'table' && noCjk && /^\s*(?:const|let|var|function|class|import|export|def|return|if|for|while|async|await)\b/.test(content)) return null
  if (unit.kind !== 'table' && noCjk && /(?:=>|\{\s*$)/.test(content)) return null
  const options = policy && typeof policy === 'object' ? policy : {}
  const source = typeof options.source === 'string' && options.source !== '' && options.source !== 'auto'
    ? options.source
    : languageOf(content)
  if (source === null) return null
  const target = typeof options.target === 'string' && options.target !== '' && options.target !== 'auto-other'
    ? options.target
    : (source.indexOf('zh') === 0 ? 'en' : 'zh')
  if (target === source) return null
  return { source, target }
}

/**
 * M1 假译文：确定性、明显是占位，用来验证折叠布局与逐段对齐。
 * M2 换真实引擎后此函数只剩测试用途。
 */
export function fakeTranslation(unit) {
  const content = String(unit.content || '')
  const body = unit.kind === 'table'
    ? content.split('\n').filter(row => !isTableSeparator(row)).join('\n').replace(/\|/g, '；')
    : content
  return '（示例译文）' + body
}
