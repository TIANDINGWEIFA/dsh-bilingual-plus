/**
 * dsh-bilingual-plus — 浏览器半（手写 __ModuleLoader__ bundle，无构建依赖）。
 *
 * M1：替换 `conversation.chat.node` 的 `assistant-step` 节点，把助手正文按"段/列表/引用/表格/标题"
 * 切成单元，每段原文下面挂一行折叠译文（当前为假译文），并实现五种显示模式、展开/收起全部与快捷键。
 *
 * 关键设计（针对"点不动"的修正）：
 *   - 渲染器在 apply 时**一次性注册**，不依赖任何按钮先被点到；开关只改渲染结果，不做运行时装卸。
 *   - 默认**开启**：装好后立刻能看到折叠行。关掉时按官方样式只渲染原文，等价于"不用这个插件"。
 *   - 控制条放在输入框工具行（`conversation.input.left`），那里有空间，不会被标题栏挤掉。
 *   - `Alt+Shift+B` 全局切换开关（挂在 apply 上，不依赖任何组件挂载），`Alt+Shift+E` 展开/收起全部。
 *   - 整棵渲染树套 ErrorBoundary：出错时退化成纯文本 + 提示，绝不白屏，也不挡切换快捷键。
 *
 * 与官方一致的部分：思考块走官方 `conversation.chat.reasoning.body` 子槽，图片走
 * `conversation.chat.message.images`，工具调用行由 ChatView 自己分组，这里跳过。
 */
window.__ModuleLoader__.load({
  id: 'dsh-bilingual-plus',
  factory(require) {
    var React = require('react')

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
    
    function isTableSeparator(line) {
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
    function splitUnits(text) {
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
    function segmentsOf(text) {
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
    function unitHash(text) {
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
    function languageOf(text) {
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
    function translationTarget(unit, policy) {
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
    function fakeTranslation(unit) {
      const content = String(unit.content || '')
      const body = unit.kind === 'table'
        ? content.split('\n').filter(row => !isTableSeparator(row)).join('\n').replace(/\|/g, '；')
        : content
      return '（示例译文）' + body
    }

    /**
     * Pure selection helpers for the "expand all" scopes. The browser collects the
     * registry entries (with viewport geometry), these functions decide which keys
     * to expand; unit-tested in test/plan.test.mjs.
     */
    
    /**
     * Decide which registered segments the "expand all" action should open.
     * @param {'session'|'message'|'visible'} scope
     * @param {Array<{key: string, messageKey: string, seq: number, top?: number, bottom?: number, enabled?: boolean}>} entries
     * @param {number} [viewportHeight] - window.innerHeight for the 'visible' scope
     * @returns {string[]} keys to mark as explicitly expanded
     */
    function selectExpandKeys(scope, entries, viewportHeight) {
      const list = (Array.isArray(entries) ? entries : []).filter(entry => entry && entry.enabled !== false)
      if (scope === 'message') {
        let latest = null
        for (const entry of list) {
          if (latest === null || (entry.seq || 0) > (latest.seq || 0)) latest = entry
        }
        if (latest === null) return []
        return list.filter(entry => entry.messageKey === latest.messageKey).map(entry => entry.key)
      }
      if (scope === 'visible') {
        const height = typeof viewportHeight === 'number' && viewportHeight > 0 ? viewportHeight : 0
        return list
          .filter(entry => typeof entry.top === 'number' && typeof entry.bottom === 'number'
            && entry.bottom > 0 && entry.top < height)
          .map(entry => entry.key)
      }
      return list.map(entry => entry.key)
    }
    
    /**
     * Stable fold key for one rendered unit: session + message + unit hash.
     * @param {string} sessionId
     * @param {string} messageKey
     * @param {string} unitHash
     * @returns {string}
     */
    function joinFoldKey(sessionId, messageKey, unitHash) {
      return String(sessionId || '') + ':' + String(messageKey || '') + ':' + String(unitHash || '')
    }

    var h = React.createElement

    var BUILD = '0.1.0'

    // primitives 在 0.3.x 是共享基线里的独立包；模块 id 就是包名。
    // 它的 entry 依赖若干 package-local chunk，同步 require 可能只拿到未填完的命名空间，
    // 所以这里：同步先试一次，不行就用模块系统的 require.async（设计上就是给非 stage-one 包用的）。
    var primitives = null
    var MarkdownText = null
    var DisclosureRow = null
    var LanguageIcon = null
    var UserTextRun = null
    var loadError = null
    var ready = false

    function tryRequireSync() {
      try {
        return require('@deepseek-ai/dsh-client-ui-primitives')
      } catch (bareError) {
        var bare = String((bareError && bareError.message) || bareError)
        try {
          return require('@deepseek-ai/dsh-client-ui-primitives/client')
        } catch (clientError) {
          loadError = { bare: bare, client: String((clientError && clientError.message) || clientError) }
          return null
        }
      }
    }

    /**
     * 兼容 CJS / ESM 命名空间两种形态，只认真正带 MarkdownText 的那一层。
     * 注意：`MarkdownText` 与 `DisclosureRow` 都是 `memo(...)` 包装的组件，`typeof` 是 'object' 而不是 'function'，
     * 所以只能判断"存在且非空"，不能判断 typeof === 'function'。
     */
    function normalizePrimitives(ns) {
      var candidates = [ns, ns && ns.default, ns && ns.default && ns.default.default]
      for (var i = 0; i < candidates.length; i += 1) {
        var candidate = candidates[i]
        if (candidate && candidate.MarkdownText != null && candidate.DisclosureRow != null) return candidate
      }
      return null
    }

    // 失败要能从宿主侧读到，而不是靠用户截图。失败即上报，成功也留一行。
    function report(kind, detail) {
      try {
        fetch('/api/dsh-bilingual-plus/diag', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            build: BUILD,
            kind: kind,
            detail: detail,
            href: String(window.location && window.location.href),
            lang: String(document.documentElement.lang || ''),
            keys: primitives && typeof primitives === 'object' ? Object.keys(primitives).slice(0, 40) : null,
          }),
        }).catch(function () { /* ignore */ })
      } catch { /* ignore */ }
    }

    var NAVLANG = (function () {
      try {
        var candidates = [String(document.documentElement.lang || ''), String(navigator.language || '')]
        for (var i = 0; i < candidates.length; i += 1) {
          if (candidates[i].toLowerCase().indexOf('zh') === 0) return true
        }
      } catch { /* ignore */ }
      return false
    })()
    var READSY = NAVLANG
    function buildText(zh) {
      return zh
        ? {
          translation: '译文', think: '思考',
          fold: '折叠', inline: '内联', side: '对照', translationMode: '仅译文', original: '仅原文',
          on: '双语开', off: '双语关',
          expandAll: '展开全部', collapseAll: '收起全部', unavailable: '双语不可用',
          translating: '翻译中…', failed: '译文失败，点击重试', qTranslation: '提问译文',
          modeTitle: '双语显示模式', onHint: '双语已开，点一下关掉（Alt+Shift+B）', offHint: '双语已关，点一下打开（Alt+Shift+B）',
        }
        : {
          translation: 'Translation', think: 'Reasoning',
          fold: 'Folded', inline: 'Inline', side: 'Side by side', translationMode: 'Translation only', original: 'Original only',
          on: 'Bilingual on', off: 'Bilingual off',
          expandAll: 'Expand all', collapseAll: 'Collapse all', unavailable: 'Bilingual unavailable',
          translating: 'Translating…', failed: 'Translation failed — click to retry', qTranslation: 'Question translation',
          modeTitle: 'Bilingual display mode', onHint: 'Bilingual is on; click to turn it off (Alt+Shift+B)', offHint: 'Bilingual is off; click to turn it on (Alt+Shift+B)',
        }
    }
    var TEXT = buildText(READSY)

    // 常见翻译软件（Google/Bing/DeepL）共有的常用语言；码与 lib/languages.mjs 一致。
    var LANGUAGES = [
      ['zh', '中文'], ['zh-TW', '繁體中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어'],
      ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'], ['ru', 'Русский'], ['pt', 'Português'],
      ['it', 'Italiano'], ['ar', 'العربية'], ['th', 'ไทย'], ['vi', 'Tiếng Việt'], ['id', 'Bahasa Indonesia'],
      ['tr', 'Türkçe'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['uk', 'Українська'], ['hi', 'हिन्दी'],
    ]
    function languageLabel(code) {
      for (var i = 0; i < LANGUAGES.length; i += 1) if (LANGUAGES[i][0] === code) return LANGUAGES[i][1]
      return String(code || '')
    }

    var MODES = ['fold', 'inline', 'side', 'translation', 'original']
    function buildModeText() {
      return { fold: TEXT.fold, inline: TEXT.inline, side: TEXT.side, translation: TEXT.translationMode, original: TEXT.original }
    }
    var MODE_TEXT = buildModeText()

    /** 跟随 DSH 的语言切换（ctx.locale）；没有该服务时退回浏览器语言。 */
    function applyLocale(zh) {
      if (zh === READSY) return
      READSY = zh
      TEXT = buildText(zh)
      MODE_TEXT = buildModeText()
      emit()
    }

    var STORAGE_MODE = 'dsh-bilingual-plus.mode.v1'
    var STORAGE_FOLD = 'dsh-bilingual-plus.fold.v1.'
    var STORAGE_ENABLED = 'dsh-bilingual-plus.enabled.v1'

    function safeGet(storage, key) {
      try { return storage.getItem(key) } catch { return null }
    }
    function safeSet(storage, key, value) {
      try { storage.setItem(key, value) } catch { /* private mode / quota */ }
    }

    function loadMode() {
      var raw = safeGet(window.localStorage, STORAGE_MODE)
      if (MODES.indexOf(raw) !== -1) return raw
      var defaults = loadSettings().defaultMode
      return MODES.indexOf(defaults) === -1 ? 'fold' : defaults
    }

    // 设置（设置页写入，翻译请求读取）
    var SETTINGS_KEY = 'dsh-bilingual-plus.settings.v1'
    function loadSettings() {
      try {
        var raw = window.localStorage.getItem(SETTINGS_KEY)
        if (raw === null) return {}
        var parsed = JSON.parse(raw)
        return parsed && typeof parsed === 'object' ? parsed : {}
      } catch { return {} }
    }
    var settings = loadSettings()
    function saveSettings(patch) {
      var before = settings
      var next = Object.assign({}, settings, patch)
      settings = next
      try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch { /* ignore */ }
      if (patch && typeof patch.defaultMode === 'string') foldState.mode = patch.defaultMode
      // 影响译文内容的设置一变，客户端译文缓存（及在途去重）立刻失效；宿主按路由/语言分命名空间负责另一半。
      var keys = ['provider', 'model', 'target', 'source', 'redact', 'chain']
      var invalidate = keys.some(function (key) {
        return Object.prototype.hasOwnProperty.call(patch || {}, key)
          && JSON.stringify(before[key]) !== JSON.stringify(next[key])
      })
      if (invalidate) {
        foldState.translations.clear()
        txInflight.clear()
      }
      emit()
    }

    function loadEnabled() {
      // 默认开启；显式写入 '0' 之后才关掉。旧版本的默认值 '1'/'0' 都兼容。
      return safeGet(window.localStorage, STORAGE_ENABLED) !== '0'
    }

    // ---------------------------------------------------------------- 折叠状态
    var foldState = {
      mode: loadMode(), enabled: loadEnabled(), sessions: new Map(),
      translations: new Map(), version: 0, listeners: new Set(),
    }

    function sessionFold(sessionId) {
      var key = String(sessionId || '')
      var existing = foldState.sessions.get(key)
      if (existing !== undefined) return existing
      var state = { all: false, overrides: Object.create(null), enabled: null }
      // localStorage（不是 sessionStorage）：会话级开关/展开状态跨刷新、跨重启保留。
      var raw = safeGet(window.localStorage, STORAGE_FOLD + key)
      if (raw !== null) {
        try {
          var parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object') {
            state.all = parsed.all === true
            state.overrides = Object.assign(Object.create(null), parsed.overrides || {})
            if (typeof parsed.enabled === 'boolean') state.enabled = parsed.enabled
          }
        } catch { /* keep defaults */ }
      }
      foldState.sessions.set(key, state)
      return state
    }

    function persistFold(sessionId) {
      safeSet(window.localStorage, STORAGE_FOLD + String(sessionId || ''), JSON.stringify(sessionFold(sessionId)))
    }

    /** 会话级开关：本会话覆盖优先，否则跟随全局（settings 页里的总开关）。 */
    function isSessionEnabled(sessionId) {
      var state = sessionFold(sessionId)
      return typeof state.enabled === 'boolean' ? state.enabled : foldState.enabled
    }

    function setSessionEnabled(sessionId, value) {
      var state = sessionFold(sessionId)
      state.enabled = value === true
      persistFold(sessionId)
      emit()
    }

    function emit() {
      foldState.version += 1
      foldState.listeners.forEach(function (listener) {
        try { listener() } catch (error) { console.error('[dsh-bilingual-plus] listener failed', error) }
      })
    }

    function isOpen(sessionId, key) {
      var state = sessionFold(sessionId)
      return Object.prototype.hasOwnProperty.call(state.overrides, key) ? state.overrides[key] === true : state.all
    }

    function toggleUnit(sessionId, key) {
      var state = sessionFold(sessionId)
      state.overrides[key] = !isOpen(sessionId, key)
      persistFold(sessionId)
      emit()
    }

    function setAllOpen(sessionId, value) {
      var state = sessionFold(sessionId)
      state.all = value === true
      state.overrides = Object.create(null)
      persistFold(sessionId)
      emit()
    }

    function setMode(mode) {
      if (MODES.indexOf(mode) === -1 || foldState.mode === mode) return
      foldState.mode = mode
      safeSet(window.localStorage, STORAGE_MODE, mode)
      emit()
    }

    function cycleMode() {
      setMode(MODES[(MODES.indexOf(foldState.mode) + 1) % MODES.length])
    }

    function setEnabled(value) {
      var next = value === true
      if (foldState.enabled === next) return
      foldState.enabled = next
      safeSet(window.localStorage, STORAGE_ENABLED, next ? '1' : '0')
      emit()
    }

    function toggleEnabled() { setEnabled(!foldState.enabled) }

    function subscribeStore(listener) {
      foldState.listeners.add(listener)
      return function () { foldState.listeners.delete(listener) }
    }

    /** useSyncExternalStore：外部 store 的标准接法，不会漏掉重渲染。 */
    function useStoreVersion() {
      return React.useSyncExternalStore(
        subscribeStore,
        function () { return foldState.version },
        function () { return 0 },
      )
    }

    // ---------------------------------------------------------------- Markdown
    var labelsCache = { key: null, value: null }

    function markdownLabels(t) {
      if (labelsCache.key === t) return labelsCache.value
      var tr = function (name, fallback) {
        try {
          var value = typeof t === 'function' ? t(name) : undefined
          if (typeof value === 'string' && value !== '' && value !== name) return value
        } catch { /* missing key */ }
        return fallback
      }
      var value = {
        code: {
          copyLabel: tr('copy', READSY ? '复制' : 'Copy'),
          copiedLabel: tr('copied', READSY ? '已复制' : 'Copied'),
          toolbarLabels: {
            codeLabel: tr('codeBlock.title', READSY ? '代码' : 'Code'),
            wrapLabel: tr('codeBlock.wrap', READSY ? '自动换行' : 'Wrap lines'),
            unwrapLabel: tr('codeBlock.unwrap', READSY ? '取消自动换行' : 'No wrap'),
          },
        },
        footnotes: tr('markdown.footnotes', READSY ? '脚注' : 'Footnotes'),
      }
      labelsCache.key = t
      labelsCache.value = value
      return value
    }

    function targetLabel(target) {
      return languageLabel(target)
    }

    /** 语言策略（设置页）：source = auto 或任一语言码；target 默认英文，可选 auto-other 或任一语言码。 */
    function translationPolicy() {
      return {
        source: typeof settings.source === 'string' && settings.source !== '' && settings.source !== 'auto' ? settings.source : 'auto',
        target: typeof settings.target === 'string' && settings.target !== '' ? settings.target : 'en',
      }
    }

    /** 最近一个打开过的会话（设置页没有 sessionId，测试模型路由时借用它）。 */
    var lastSessionId = ''

    function currentChain() {
      var list = Array.isArray(settings.chain) ? settings.chain : []
      var out = []
      for (var i = 0; i < list.length; i += 1) {
        var id = list[i]
        if ((id === 'llm' || id === 'bing' || id === 'google') && out.indexOf(id) === -1) out.push(id)
      }
      return out.length === 0 ? ['llm', 'bing', 'google'] : out
    }

    // ---- 展开范围（当前消息 / 可见区域）需要的渲染段登记表 ----
    var unitRegistry = new Map()
    var unitSequence = 0

    function registerUnit(key, entry) {
      unitSequence += 1
      unitRegistry.set(key, {
        sessionId: entry.sessionId,
        messageKey: entry.messageKey,
        enabled: entry.enabled,
        element: entry.element,
        seq: unitSequence,
      })
    }

    function unregisterUnit(key) {
      unitRegistry.delete(key)
    }

    function expandScopeOf() {
      return settings.expandScope === 'message' || settings.expandScope === 'visible' ? settings.expandScope : 'session'
    }

    /** 按当前范围展开全部：session=整会话；message=最新一条助手消息；visible=与视口相交的段。 */
    function expandAll(sessionId) {
      var scope = expandScopeOf()
      if (scope === 'session') {
        setAllOpen(sessionId, true)
        return
      }
      var state = sessionFold(sessionId)
      state.all = false
      state.overrides = Object.create(null)
      var height = window.innerHeight || 0
      var entries = []
      unitRegistry.forEach(function (entry, key) {
        if (entry.sessionId !== sessionId || entry.enabled !== true) return
        var rect = entry.element !== null && typeof entry.element.getBoundingClientRect === 'function'
          ? entry.element.getBoundingClientRect()
          : null
        entries.push({
          key: key,
          messageKey: entry.messageKey,
          seq: entry.seq,
          enabled: true,
          top: rect === null ? -1 : rect.top,
          bottom: rect === null ? -1 : rect.bottom,
        })
      })
      var chosen = selectExpandKeys(scope, entries, height)
      for (var i = 0; i < chosen.length; i += 1) state.overrides[chosen[i]] = true
      persistFold(sessionId)
      emit()
    }

    function toggleAll(sessionId) {
      var state = sessionFold(sessionId)
      var anyOpen = state.all === true || Object.keys(state.overrides).some(function (key) { return state.overrides[key] === true })
      if (anyOpen) setAllOpen(sessionId, false)
      else expandAll(sessionId)
    }

    // ---------------------------------------------------------------- 翻译状态（宿主返回的译文按 text+target 缓存）
    function txKey(text, target) {
      return target + '|' + unitHash(text) + '|' + String(text).length
    }

    var txInflight = new Set()
    var txControllers = new Set()
    var TX_CACHE_LIMIT = 1500

    /** 客户端译文缓存上限：只淘汰已完成的旧条目，pending 不丢。 */
    function trimTranslations() {
      if (foldState.translations.size <= TX_CACHE_LIMIT) return
      var keys = Array.from(foldState.translations.keys())
      for (var i = 0; i < keys.length && foldState.translations.size > TX_CACHE_LIMIT; i += 1) {
        var state = foldState.translations.get(keys[i])
        if (state !== undefined && state.status !== 'pending') foldState.translations.delete(keys[i])
      }
    }

    /** 会话切换时取消在途请求，避免旧会话的请求回来把新会话的 pending 覆盖成错误/浪费。 */
    function abortTranslations() {
      txControllers.forEach(function (controller) {
        try { controller.abort() } catch { /* ignore */ }
      })
      txControllers.clear()
    }

    /** 一个渲染段里需要翻译的单元（段落/标题/列表/引用/表格）。 */
    function segmentItems(segment) {
      var items = []
      for (var i = 0; i < segment.units.length; i += 1) {
        var unit = segment.units[i]
        var target = translationTarget(unit, translationPolicy())
        if (target !== null) items.push({ text: unit.content, target: target.target, kind: unit.kind })
      }
      return items
    }

    function settleError(batch, code, message) {
      batch.forEach(function (item) {
        txInflight.delete(item.id)
        foldState.translations.set(item.id, { status: 'error', error: { code: code, message: message } })
      })
      emit()
    }

    function postTranslate(target, batch, sessionId) {
      // 挂死保护：任何一步不返回都在 45s 内落到"失败可重试"，不会无限"翻译中"。
      var settled = false
      var controller = typeof AbortController === 'function' ? new AbortController() : null
      if (controller !== null) txControllers.add(controller)
      var timer = setTimeout(function () {
        if (settled) return
        settled = true
        if (controller !== null) txControllers.delete(controller)
        report('translate-timeout', { target: target, count: batch.length })
        settleError(batch, 'TIMEOUT', 'no response within 45s')
      }, 45000)

      var finish = function () {
        settled = true
        clearTimeout(timer)
        if (controller !== null) txControllers.delete(controller)
      }

      fetch('/api/dsh-bilingual-plus/translate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller === null ? undefined : controller.signal,
        body: JSON.stringify({
          target: target,
          sessionId: String(sessionId || ''),
          provider: settings.provider || undefined,
          model: settings.model || undefined,
          redact: settings.redact !== false,
          chain: currentChain(),
          units: batch.map(function (item) { return { id: item.id, text: item.text } }),
        }),
      }).then(function (response) {
        report('translate-http', { status: response.status, ok: response.ok, target: target, count: batch.length })
        return response.text()
      }).then(function (text) {
        var body = null
        try { body = JSON.parse(text) } catch { /* non-JSON body, reported below */ }
        report('translate-body', {
          length: text.length,
          ok: body !== null && body.ok === true,
          results: body !== null && Array.isArray(body.results) ? body.results.length : null,
          error: body !== null && body.error ? String(body.error).slice(0, 200) : null,
        })
        if (settled) return
        finish()
        if (body === null || !Array.isArray(body.results)) {
          settleError(batch, 'BAD_RESPONSE', 'host returned no results array')
          return
        }
        var seen = {}
        body.results.forEach(function (item) {
          seen[item.id] = true
          txInflight.delete(item.id)
          if (item.ok === true) foldState.translations.set(item.id, { status: 'ok', text: item.text, provider: item.provider })
          else foldState.translations.set(item.id, { status: 'error', error: (item && item.error) || { code: 'UNKNOWN' } })
        })
        batch.forEach(function (item) {
          if (seen[item.id] === true) return
          txInflight.delete(item.id)
          foldState.translations.set(item.id, { status: 'error', error: { code: 'NO_RESULT' } })
        })
        trimTranslations()
        emit()
      }).catch(function (error) {
        if (settled) return
        finish()
        var aborted = error !== null && error !== undefined && (error.name === 'AbortError' || String(error.message || '').indexOf('aborted') !== -1)
        if (aborted) {
          // 会话切换主动取消：静默撤掉 pending，下次渲染会重新请求。
          batch.forEach(function (item) {
            txInflight.delete(item.id)
            var state = foldState.translations.get(item.id)
            if (state !== undefined && state.status === 'pending') foldState.translations.delete(item.id)
          })
          emit()
          return
        }
        report('translate-fetch-error', { message: String((error && error.message) || error) })
        settleError(batch, 'NETWORK', String((error && error.message) || error))
      })
    }

    /** 把还没有译文/译文的单元排队请求宿主；同文同目标只发一次。 */
    function ensureTranslations(items, sessionId) {
      var todo = []
      for (var i = 0; i < items.length; i += 1) {
        var item = items[i]
        if (item === null || item === undefined || typeof item.text !== 'string' || item.text.trim() === '') continue
        var key = txKey(item.text, item.target)
        if (foldState.translations.has(key) || txInflight.has(key)) continue
        txInflight.add(key)
        foldState.translations.set(key, { status: 'pending' })
        todo.push({ id: key, text: item.text, target: item.target })
      }
      if (todo.length === 0) return
      emit()
      var byTarget = {}
      for (var j = 0; j < todo.length; j += 1) {
        var entry = todo[j]
        if (byTarget[entry.target] === undefined) byTarget[entry.target] = []
        byTarget[entry.target].push(entry)
      }
      Object.keys(byTarget).forEach(function (target) {
        var list = byTarget[target]
        for (var start = 0; start < list.length; start += 12) {
          postTranslate(target, list.slice(start, start + 12), sessionId)
        }
      })
    }

    function retryTranslations(items, sessionId) {
      items.forEach(function (item) {
        var key = txKey(item.text, item.target)
        txInflight.delete(key)
        foldState.translations.delete(key)
      })
      ensureTranslations(items, sessionId)
    }

    function TranslationStatus(props) {
      if (props.status === 'error') {
        var detail = props.error && (props.error.code || props.error.message)
        return h('div', { className: 'dbp-translation dbp-translation-error' },
          TEXT.failed + (detail ? '（' + String(detail).slice(0, 120) + '）' : ''))
      }
      return h('div', { className: 'dbp-translation dbp-translation-pending' }, TEXT.translating)
    }

    // ---------------------------------------------------------------- 组件
    function TranslationBody(props) {
      return h('div', { className: 'dbp-translation', lang: props.target === 'en' ? 'en' : 'zh-CN' },
        h(MarkdownText, { text: props.text, labels: props.labels, variant: 'body' }))
    }

    function UnitSegment(props) {
      var segment = props.segment
      var rootRef = React.useRef(null)
      var items = React.useMemo(function () { return segmentItems(segment) }, [segment])
      var key = joinFoldKey(props.sessionId, props.messageKey, unitHash(segment.text))
      var original = h(MarkdownText, {
        text: segment.text,
        streaming: props.streaming && props.isLastSegment,
        labels: props.labels,
        textInteractionSource: props.textInteractionSource,
      })

      React.useEffect(function () {
        var element = rootRef.current
        if (element === null) return undefined
        registerUnit(key, {
          sessionId: props.sessionId,
          messageKey: props.messageKey,
          enabled: props.enabled,
          element: element,
        })
        return function () { unregisterUnit(key) }
      }, [key, props.sessionId, props.messageKey, props.enabled])

      // 关闭或没有可翻译单元：只渲染原文，等价官方观感。
      if (!props.enabled || items.length === 0) {
        return h('div', { className: 'dbp-seg', 'data-kind': segment.kind, ref: rootRef }, original)
      }

      var states = items.map(function (item) { return foldState.translations.get(txKey(item.text, item.target)) })
      var allOk = true
      var failed = false
      var failure = null
      for (var i = 0; i < states.length; i += 1) {
        var state = states[i]
        if (state === undefined || state.status !== 'ok') allOk = false
        if (state !== undefined && state.status === 'error') { failed = true; failure = state.error }
      }

      var target = items[0].target
      var mode = props.mode

      var body
      if (allOk) {
        body = h(TranslationBody, {
          text: states.map(function (state) { return state.text }).join('\n\n'),
          target: target,
          labels: props.labels,
        })
      } else {
        body = h(TranslationStatus, { status: failed ? 'error' : 'pending', error: failure })
      }

      if (mode === 'inline') {
        return h('div', { className: 'dbp-seg', 'data-kind': segment.kind, 'data-mode': 'inline', ref: rootRef }, original, body)
      }
      if (mode === 'side') {
        return h('div', { className: 'dbp-side', 'data-kind': segment.kind, ref: rootRef },
          h('div', { className: 'dbp-side-original' }, original),
          h('div', { className: 'dbp-side-translation' }, body))
      }
      if (mode === 'translation') {
        return h('div', { className: 'dbp-seg', 'data-kind': segment.kind, 'data-mode': 'translation', ref: rootRef }, body)
      }

      var title = allOk
        ? TEXT.translation + ' · ' + targetLabel(target)
        : failed ? TEXT.failed : TEXT.translating

      var row = h(DisclosureRow, {
        className: 'dbp-fold',
        icon: LanguageIcon === null ? null : h(LanguageIcon, { size: 14 }),
        title: title,
        open: failed ? true : isOpen(props.sessionId, key),
        expandable: true,
        expandOnRowClick: true,
        onToggle: function () {
          if (failed) retryTranslations(items, props.sessionId)
          else toggleUnit(props.sessionId, key)
        },
      }, body)

      return h('div', { className: 'dbp-seg', 'data-kind': segment.kind, 'data-mode': mode, ref: rootRef }, original, row)
    }

    function ReasoningDisclosure(props) {
      var pair = React.useState(false)
      var open = pair[0]
      var setOpen = pair[1]
      var canRender = typeof props.renderSlot === 'function'
      return h(DisclosureRow, {
        className: 'dbp-reasoning',
        icon: LanguageIcon === null ? null : h(LanguageIcon, { size: 14 }),
        title: TEXT.think,
        running: props.running,
        open: open,
        expandable: canRender,
        expandOnRowClick: true,
        onToggle: function () { if (canRender) setOpen(!open) },
      }, canRender
        ? h('div', { className: 'dbp-reasoning-body' },
          props.renderSlot('conversation.chat.reasoning.body', {
            rawText: props.block.text,
            text: props.block.text,
            running: props.running,
          }))
        : null)
    }

    function BilingualAssistantNode(props) {
      useStoreVersion()
      var data = (props.node && props.node.data) || {}
      var blocks = data.blocks || []
      var streaming = data.status === 'running'
      var groupPart = props.groupPart
      var labels = markdownLabels(props.t)
      var textInteractionSource = data.status === 'settled' && data.finalNode !== undefined && data.finalNode.messageId !== undefined
      var turnProcess = props.turnProcess
      var reasoningHidden = turnProcess !== undefined && turnProcess.foldable === true && turnProcess.open !== true
      var children = []
      var wanted = []
      var messageKey = data.finalNode !== undefined && data.finalNode.messageId !== undefined
        ? String(data.finalNode.messageId)
        : 'live:' + String(data.step)
      var sessionEnabled = isSessionEnabled(props.sessionId)

      for (var index = 0; index < blocks.length; index += 1) {
        var block = blocks[index]
        if (block === null || block === undefined) continue
        if (groupPart === 'reasoning' && block.kind !== 'reasoning') continue
        if (groupPart === 'response' && block.kind === 'reasoning') continue

        if (block.kind === 'text') {
          if (typeof block.text !== 'string' || block.text === '') continue
          var segments = segmentsOf(block.text)
          for (var s = 0; s < segments.length; s += 1) {
            var items = segmentItems(segments[s])
            for (var w = 0; w < items.length; w += 1) wanted.push(items[w])
            children.push(h(UnitSegment, {
              key: 'seg-' + index + '-' + s,
              segment: segments[s],
              sessionId: props.sessionId,
              messageKey: messageKey,
              enabled: sessionEnabled,
              mode: foldState.mode,
              labels: labels,
              streaming: streaming,
              isLastSegment: index === blocks.length - 1 && s === segments.length - 1,
              textInteractionSource: textInteractionSource,
            }))
          }
          continue
        }

        if (block.kind === 'reasoning') {
          if (reasoningHidden) continue
          if (typeof block.text !== 'string' || block.text.trim() === '') continue
          children.push(h(ReasoningDisclosure, {
            key: 'reasoning-' + index,
            block: block,
            running: streaming && index >= blocks.length - 1,
            renderSlot: props.renderSlot,
          }))
          continue
        }

        if (block.kind === 'image') {
          var group = [block]
          while (index + 1 < blocks.length && blocks[index + 1] !== undefined && blocks[index + 1].kind === 'image') {
            index += 1
            group.push(blocks[index])
          }
          if (typeof props.renderSlot === 'function') {
            children.push(h('div', { className: 'dbp-images', key: 'images-' + index },
              props.renderSlot('conversation.chat.message.images', {
                images: group.map(function (item) { return { attachment: item.attachment } }),
                loadImage: props.loadImage,
                align: 'start',
              })))
          }
          continue
        }
        // tool-call 由 ChatView 分组渲染；未知块静默跳过，绝不白屏。
      }

      // 一次请求本节点所有缺译文的单元（按 text+target 去重，宿主再分层缓存）。
      var signature = ''
      if (wanted.length > 0) {
        var joined = []
        for (var n = 0; n < wanted.length; n += 1) joined.push(wanted[n].target + '\u0000' + wanted[n].text)
        signature = unitHash(joined.join('\u0001'))
      }
      React.useEffect(function () {
        if (sessionEnabled && wanted.length > 0) ensureTranslations(wanted, props.sessionId)
        // eslint-disable-next-line react-hooks/exhaustive-deps -- signature covers text set
      }, [signature, sessionEnabled])

      if (children.length === 0) return null
      return h('div', { className: 'dbp-root', 'data-mode': foldState.mode, 'data-enabled': sessionEnabled || undefined, 'data-streaming': streaming || undefined }, children)
    }

    /** 出错时退化成纯文本，并提示用快捷键关掉。 */
    function AssistantBoundary(props) {
      var state = React.useState(null)
      var error = state[0]
      var setError = state[1]
      if (error !== null) {
        return h('div', { className: 'dbp-error' },
          h('div', { className: 'dbp-error-note' }, READSY ? '双语渲染出错，已退回纯文本（Alt+Shift+B 关闭双语）' : 'Bilingual rendering failed; plain text shown (Alt+Shift+B turns it off)'),
          h('pre', { className: 'dbp-fallback' }, props.plainText))
      }
      return h(BilingualBoundaryInner, { onError: setError }, props.children)
    }

    class BilingualBoundaryInner extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }
      static getDerivedStateFromError() { return { failed: true } }
      componentDidCatch(error) {
        console.error('[dsh-bilingual-plus] renderer threw', error)
        report('render-error', { message: String((error && error.message) || error), stack: String((error && error.stack) || '').slice(0, 1200) })
        try { this.props.onError(error) } catch { /* ignore */ }
      }
      render() {
        if (this.state.failed) return null
        return this.props.children
      }
    }

    /**
     * 用户提问里的纯文本节点：默认原样走官方渲染；只有设置里打开"提问翻译（仅显示）"才追加折叠译文。
     * 只读不改：消息的提交、发送、会话记录都原样保留，模型收到的仍是原文。
     */
    function QuestionTextNode(props) {
      useStoreVersion()
      var data = (props.node && props.node.data) || {}
      var text = typeof data.display === 'string' ? data.display : String(data.text || '')
      var original = UserTextRun === null
        ? h('span', { className: 'dbp-qtext' }, text)
        : h(UserTextRun, { text: text })

      var enabled = isSessionEnabled(props.sessionId) && settings.translateUser === true && props.interactive === true
      var target = null
      try { target = translationTarget({ kind: 'paragraph', content: text }, translationPolicy()) } catch { target = null }
      var targetCode = target === null ? null : target.target
      var key = targetCode === null ? null : txKey(text, targetCode)
      var state = key === null ? undefined : foldState.translations.get(key)
      var foldKey = 'q:' + String(props.sessionId || '') + ':' + unitHash(text)
      var open = isOpen(props.sessionId, foldKey)

      React.useEffect(function () {
        if (enabled && targetCode !== null) ensureTranslations([{ text: text, target: targetCode }], props.sessionId)
      }, [enabled, targetCode, text, props.sessionId])

      if (!enabled || targetCode === null) return original

      var summary = (open ? '▾ ' : '▸ ') + TEXT.qTranslation + ' · ' + targetLabel(targetCode)
      var body = null
      if (open) {
        if (state !== undefined && state.status === 'ok') {
          body = h('span', { className: 'dbp-qtrans' }, state.text)
        } else if (state !== undefined && state.status === 'error') {
          body = h('span', { className: 'dbp-qtrans dbp-qtrans-error' }, TEXT.failed)
        } else {
          body = h('span', { className: 'dbp-qtrans dbp-qtrans-pending' }, TEXT.translating)
        }
      }
      return h('span', { className: 'dbp-q' }, original,
        h('span', { className: 'dbp-qfold-wrap' },
          h('button', {
            type: 'button',
            className: 'dbp-qfold-btn',
            'aria-expanded': open,
            title: TEXT.qTranslation,
            onClick: function () {
              if (state !== undefined && state.status === 'error') retryTranslations([{ text: text, target: targetCode }], props.sessionId)
              else toggleUnit(props.sessionId, foldKey)
            },
          }, summary),
          body))
    }

    function SettingsSection() {
      useStoreVersion()
      var statusPair = React.useState(null)
      var status = statusPair[0]
      var setStatus = statusPair[1]
      var loadStatus = React.useCallback(function () {
        fetch('/api/dsh-bilingual-plus/status')
          .then(function (response) { return response.json() })
          .then(function (body) { setStatus(body) })
          .catch(function () { setStatus(null) })
      }, [])
      React.useEffect(function () { loadStatus() }, [loadStatus])

      var conflictPair = React.useState(null)
      var conflicts = conflictPair[0]
      var setConflicts = conflictPair[1]
      React.useEffect(function () {
        fetch('/api/dsh-bilingual-plus/conflicts')
          .then(function (response) { return response.json() })
          .then(function (body) {
            setConflicts(body)
            report('conflicts-client', {
              warn: !!(body && body.warn),
              count: body && Array.isArray(body.findings) ? body.findings.length : 0,
              ids: body && Array.isArray(body.findings) ? body.findings.map(function (item) { return item.id + ':' + item.level }) : [],
            })
          })
          .catch(function (error) {
            setConflicts(null)
            report('conflicts-client-error', { message: String((error && error.message) || error) })
          })
      }, [])

      var engineTestPair = React.useState({})
      var engineTests = engineTestPair[0]
      var setEngineTests = engineTestPair[1]
      var dragIndex = React.useRef(null)

      var engineLabel = function (id) {
        if (id === 'llm') return READSY ? '模型路由（应用当前模型）' : 'Model route (app model)'
        if (id === 'bing') return 'Bing'
        if (id === 'google') return 'Google'
        return String(id)
      }

      var moveEngine = function (index, delta) {
        var chain = currentChain().slice()
        var to = index + delta
        if (to < 0 || to >= chain.length) return
        var item = chain.splice(index, 1)[0]
        chain.splice(to, 0, item)
        saveSettings({ chain: chain })
      }

      var dropEngine = function (from, to) {
        if (from === null || from === undefined || from === to) return
        var chain = currentChain().slice()
        var item = chain.splice(from, 1)[0]
        chain.splice(to, 0, item)
        saveSettings({ chain: chain })
      }

      var runEngineTest = function (engine) {
        setEngineTests(function (prev) {
          var next = Object.assign({}, prev)
          next[engine] = { status: 'testing' }
          return next
        })
        var policy = translationPolicy()
        var target = policy.target === 'en' ? 'en' : 'zh'
        var sample = target === 'zh'
          ? 'The plugin folds translated text under each paragraph.'
          : '这个插件把译文折叠在每段原文下面。'
        fetch('/api/dsh-bilingual-plus/test', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            engine: engine,
            text: sample,
            target: target,
            sessionId: lastSessionId,
            provider: settings.provider || undefined,
            model: settings.model || undefined,
          }),
        }).then(function (response) { return response.json() }).then(function (body) {
          setEngineTests(function (prev) {
            var next = Object.assign({}, prev)
            next[engine] = body && body.ok === true
              ? { status: 'ok', ms: body.ms, output: body.output, route: body.route }
              : { status: 'error', ms: body && body.ms, error: (body && body.error) || { code: 'FAILED' } }
            return next
          })
          report('engine-test', { engine: engine, ok: !!(body && body.ok) })
        }).catch(function (error) {
          setEngineTests(function (prev) {
            var next = Object.assign({}, prev)
            next[engine] = { status: 'error', error: { code: 'NETWORK', message: String((error && error.message) || error) } }
            return next
          })
        })
      }

      var clearCache = function () {
        fetch('/api/dsh-bilingual-plus/cache/clear', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        }).then(function () {
          foldState.translations.clear()
          emit()
          loadStatus()
        }).catch(function () { /* keep the old state */ })
      }

      var current = status !== null && status.currentModel
        ? String(status.currentModel.provider) + ' / ' + String(status.currentModel.model)
        : '…'

      var cacheText = ''
      if (status !== null && status.cache !== null && typeof status.cache === 'object') {
        var cacheTotal = (status.cache.hits || 0) + (status.cache.misses || 0)
        var cacheRate = cacheTotal > 0 ? Math.round(((status.cache.hits || 0) * 100) / cacheTotal) : 0
        cacheText = (READSY ? '宿主缓存 ' : 'Host cache ') + String(status.cache.size)
          + (READSY ? ' 条 · 命中率 ' : ' · hit rate ') + cacheRate + '% · ' + String(status.version)
      }

      var modelOptions = status !== null && Array.isArray(status.models) ? status.models.slice() : []
      var currentPick = settings.provider && settings.model ? settings.provider + '\u0000' + settings.model : ''
      if (currentPick !== '' && !modelOptions.some(function (item) { return item.provider + '\u0000' + item.model === currentPick })) {
        modelOptions.push({ provider: settings.provider, model: settings.model })
      }

      return h('div', { className: 'dbp-settings' }, [
        h('h3', { key: 'title', className: 'dbp-settings-title' }, READSY ? '双语回复' : 'Bilingual replies'),
        h('div', { key: 'mode', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '默认显示模式' : 'Default display mode'),
          h('div', { key: 'buttons', className: 'dbp-settings-buttons' }, MODES.map(function (mode) {
            var active = (settings.defaultMode || foldState.mode) === mode
            return h('button', {
              key: mode,
              type: 'button',
              className: 'dbp-tool' + (active ? ' dbp-tool-active' : ''),
              onClick: function () {
                saveSettings({ defaultMode: mode })
                setMode(mode)
              },
            }, MODE_TEXT[mode])
          })),
        ]),
        h('div', { key: 'global', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '全局接管' : 'Global takeover'),
          h('button', {
            key: 'toggle',
            type: 'button',
            className: 'dbp-tool' + (foldState.enabled ? ' dbp-tool-active' : ''),
            'aria-pressed': foldState.enabled,
            onClick: function () { toggleEnabled() },
          }, foldState.enabled ? (READSY ? '已开' : 'On') : (READSY ? '已关' : 'Off')),
          h('span', { key: 'hint', className: 'dbp-settings-hint' },
            READSY
              ? '关掉=释放助手渲染器，让位给其他插件/官方；切换后若正文显示异常（空白/重复），请完全退出并重启 DSH。'
              : 'Off releases the assistant renderer so other plugins take over; if text renders oddly (blank/duplicated), fully quit and restart DSH.'),
        ]),
        foldState.enabled ? null : h('div', { key: 'global-warn', className: 'dbp-banner dbp-banner-warn' }, [
          h('span', { key: 'text' },
            READSY
              ? '全局接管已关闭：已让出助手渲染器。若消息出现渲染异常，请完全退出 DSH 再启动（仅刷新页面不一定够）。'
              : 'Global takeover is off: the assistant renderer has been released. If messages render oddly, fully quit and restart DSH (a page refresh may not be enough).'),
          h('button', {
            key: 'reload',
            type: 'button',
            className: 'dbp-tool',
            onClick: function () { try { window.location.reload() } catch { /* ignore */ } },
          }, READSY ? '立即刷新页面' : 'Reload page'),
        ]),
        h('div', { key: 'scope', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '展开范围' : 'Expand scope'),
          h('div', { key: 'buttons', className: 'dbp-settings-buttons' }, [
            ['session', READSY ? '整个会话' : 'Whole session'],
            ['message', READSY ? '当前消息' : 'Current message'],
            ['visible', READSY ? '可见区域' : 'Visible area'],
          ].map(function (pair) {
            var active = expandScopeOf() === pair[0]
            return h('button', {
              key: pair[0],
              type: 'button',
              className: 'dbp-tool' + (active ? ' dbp-tool-active' : ''),
              onClick: function () { saveSettings({ expandScope: pair[0] }) },
            }, pair[1])
          })),
        ]),
        h('div', { key: 'source', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '源语言' : 'Source language'),
          h('select', {
            key: 'select',
            className: 'dbp-input',
            value: translationPolicy().source,
            onChange: function (event) { saveSettings({ source: String(event.target.value || 'auto') }) },
          }, [h('option', { key: 'auto', value: 'auto' }, READSY ? '自动检测' : 'Auto detect')].concat(
            LANGUAGES.map(function (pair) { return h('option', { key: pair[0], value: pair[0] }, pair[1]) }),
          )),
        ]),
        h('div', { key: 'target', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '目标语言' : 'Target language'),
          h('select', {
            key: 'select',
            className: 'dbp-input',
            value: translationPolicy().target,
            onChange: function (event) { saveSettings({ target: String(event.target.value || 'auto-other') }) },
          }, [h('option', { key: 'auto-other', value: 'auto-other' }, READSY ? '自动（另一种语言）' : 'Auto (other language)')].concat(
            LANGUAGES.map(function (pair) { return h('option', { key: pair[0], value: pair[0] }, pair[1]) }),
          )),
        ]),
        h('div', { key: 'langhint', className: 'dbp-settings-hint' },
          READSY
            ? '自动检测按文字系统识别（中/日/韩/俄/阿/泰/印地）；拉丁语系请手动选源语言（法/德/西/葡/意等）。目标语言默认 English；选「自动（另一种语言）」时：中文原文译成英文，其余译成中文。'
            : 'Auto-detect works by writing system (zh/ja/ko/ru/ar/th/hi); choose the source manually for Latin-script languages. Target defaults to English; "Auto (other language)" means English for Chinese input, Chinese otherwise.'),
        h('div', { key: 'engines', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '翻译引擎链' : 'Translation engines'),
          h('div', { key: 'list', className: 'dbp-engine-list' }, currentChain().map(function (engine, index) {
            var test = engineTests[engine]
            return h('div', {
              key: engine,
              className: 'dbp-engine',
              draggable: true,
              onDragStart: function (event) {
                dragIndex.current = index
                if (event.dataTransfer) {
                  event.dataTransfer.effectAllowed = 'move'
                  try { event.dataTransfer.setData('text/plain', engine) } catch { /* ignore */ }
                }
              },
              onDragOver: function (event) {
                event.preventDefault()
                if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
              },
              onDrop: function (event) {
                event.preventDefault()
                var from = dragIndex.current
                dragIndex.current = null
                dropEngine(from, index)
              },
              onDragEnd: function () { dragIndex.current = null },
            }, [
              h('span', { key: 'grip', className: 'dbp-engine-grip', title: READSY ? '拖动排序（或用 ↑ ↓）' : 'Drag to reorder (or use arrows)' }, '⠿'),
              h('span', { key: 'name', className: 'dbp-engine-name' }, engineLabel(engine)),
              h('button', { key: 'up', type: 'button', className: 'dbp-tool', disabled: index === 0, title: READSY ? '上移' : 'Move up', onClick: function () { moveEngine(index, -1) } }, '↑'),
              h('button', { key: 'down', type: 'button', className: 'dbp-tool', disabled: index === currentChain().length - 1, title: READSY ? '下移' : 'Move down', onClick: function () { moveEngine(index, 1) } }, '↓'),
              h('button', { key: 'test', type: 'button', className: 'dbp-tool', disabled: test !== undefined && test.status === 'testing', title: READSY ? '用一句话测试这个引擎' : 'Test this engine with one sentence', onClick: function () { runEngineTest(engine) } }, test !== undefined && test.status === 'testing' ? (READSY ? '测试中…' : 'Testing…') : (READSY ? '测试' : 'Test')),
              h('span', { key: 'result', className: 'dbp-engine-result' }, test === undefined ? '' : test.status === 'ok'
                ? (String(test.ms) + 'ms · ' + String(test.output || '').slice(0, 36))
                : test.status === 'error' ? ((test.error && (test.error.code || test.error.message)) || 'error') : '…'),
            ])
          })),
        ]),
        h('div', { key: 'model', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '翻译模型' : 'Translation model'),
          h('div', { key: 'inputs', className: 'dbp-settings-inputs' }, [
            h('select', {
              key: 'select',
              className: 'dbp-input',
              value: currentPick,
              onChange: function (event) {
                var value = String(event.target.value || '')
                if (value === '') {
                  saveSettings({ provider: '', model: '' })
                  return
                }
                var parts = value.split('\u0000')
                saveSettings({ provider: parts[0] || '', model: parts[1] || '' })
              },
            }, [h('option', { key: 'follow', value: '' }, READSY ? '跟随应用当前模型' : 'Follow app model')].concat(
              modelOptions.map(function (item) {
                var value = item.provider + '\u0000' + item.model
                return h('option', { key: value, value: value }, item.provider + ' / ' + item.model)
              }),
            )),
            h('input', {
              key: 'provider',
              className: 'dbp-input',
              placeholder: 'provider',
              defaultValue: settings.provider || '',
              onBlur: function (event) { saveSettings({ provider: String(event.target.value || '').trim() }) },
            }),
            h('input', {
              key: 'model',
              className: 'dbp-input',
              placeholder: 'model',
              defaultValue: settings.model || '',
              onBlur: function (event) { saveSettings({ model: String(event.target.value || '').trim() }) },
            }),
          ]),
        ]),
        h('div', { key: 'hint', className: 'dbp-settings-hint' },
          (READSY ? '当前应用模型：' : 'App model: ') + current
          + (READSY ? '（两格留空即跟随它）' : ' (leave both empty to follow it)')),
        h('div', { key: 'user', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '提问翻译' : 'Question translation'),
          h('button', {
            key: 'toggle',
            type: 'button',
            className: 'dbp-tool' + (settings.translateUser === true ? ' dbp-tool-active' : ''),
            'aria-pressed': settings.translateUser === true,
            onClick: function () { saveSettings({ translateUser: settings.translateUser !== true }) },
          }, settings.translateUser === true
            ? (READSY ? '已开（只显示）' : 'On (display only)')
            : (READSY ? '已关' : 'Off')),
          h('span', { key: 'hint', className: 'dbp-settings-hint' },
            READSY ? '只改显示：你的提问按原文发送给模型，不改变正式输入' : 'Display only: your question is still sent to the model as written'),
        ]),
        h('div', { key: 'redact', className: 'dbp-settings-row' }, [
          h('span', { key: 'label', className: 'dbp-settings-label' }, READSY ? '脱敏' : 'Redaction'),
          h('button', {
            key: 'toggle',
            type: 'button',
            className: 'dbp-tool' + (settings.redact !== false ? ' dbp-tool-active' : ''),
            'aria-pressed': settings.redact !== false,
            onClick: function () { saveSettings({ redact: settings.redact === false }) },
          }, settings.redact !== false ? (READSY ? '已开' : 'On') : (READSY ? '已关' : 'Off')),
          h('span', { key: 'hint', className: 'dbp-settings-hint' },
            READSY ? '译文请求发出前把密钥/邮箱/手机号替换成占位符，译完还原；默认开' : 'Replaces keys, emails and phone numbers with placeholders before the request and restores them afterwards; on by default'),
        ]),
        h('div', { key: 'cache', className: 'dbp-settings-row' }, [
          h('button', { key: 'clear', type: 'button', className: 'dbp-tool', onClick: clearCache },
            READSY ? '清空翻译缓存' : 'Clear translation cache'),
          h('span', { key: 'count', className: 'dbp-settings-hint' }, cacheText),
        ]),
      ])
    }

    function BilingualToolbar(props) {
      useStoreVersion()
      var sessionId = props.sessionId
      if (typeof sessionId === 'string' && sessionId !== '') lastSessionId = sessionId
      var allOpen = sessionFold(sessionId).all === true

      React.useEffect(function () {
        if (!ready) return undefined
        var onKeyDown = function (event) {
          if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return
          var key = String(event.key || '').toLowerCase()
          if (key === 'e') {
            event.preventDefault()
            toggleAll(sessionId)
          } else if (key === 'm') {
            event.preventDefault()
            cycleMode()
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return function () {
          window.removeEventListener('keydown', onKeyDown)
          abortTranslations()
        }
      }, [sessionId])

      if (!ready) {
        var reason = loadError === null ? 'UI primitives missing'
          : (READSY ? '缺少 UI 基础包：' : 'UI primitives missing: ') + (loadError.bare || '').slice(0, 120)
        return h('div', { className: 'dbp-tools' }, [
          h('button', {
            key: 'unavailable', type: 'button', className: 'dbp-tool', disabled: true,
            title: reason,
          }, TEXT.unavailable),
        ])
      }

      var sessionOn = isSessionEnabled(sessionId)
      var scope = expandScopeOf()
      var scopeLabel = scope === 'message' ? (READSY ? '当前消息' : 'current message')
        : scope === 'visible' ? (READSY ? '可见区域' : 'visible area')
        : (READSY ? '整个会话' : 'whole session')
      return h('div', { className: 'dbp-tools' }, [
        h('button', {
          key: 'enabled', type: 'button', className: 'dbp-tool' + (sessionOn ? ' dbp-tool-active' : ''),
          title: READSY
            ? (sessionOn ? '本会话双语已开，点一下只关本会话（Alt+Shift+B 切全局总开关）' : '本会话双语已关，点一下只开本会话')
            : (sessionOn ? 'Bilingual is on for this session; click to turn it off for this session only' : 'Bilingual is off for this session; click to turn it on'),
          'aria-pressed': sessionOn,
          onClick: function () {
            var next = !sessionOn
            // 全局接管关着时，点「本会话·开」顺带把总开关打开，否则渲染器根本没注册、点了没反应。
            if (next && !foldState.enabled) setEnabled(true)
            setSessionEnabled(sessionId, next)
          },
        }, READSY
          ? (sessionOn ? '本会话·开' : (!foldState.enabled ? '开启双语' : '本会话·关'))
          : (sessionOn ? 'This chat · on' : (!foldState.enabled ? 'Turn on bilingual' : 'This chat · off'))),
        h('button', {
          key: 'mode', type: 'button', className: 'dbp-tool',
          title: TEXT.modeTitle + '：' + MODE_TEXT[foldState.mode] + '（Alt+Shift+M）',
          disabled: !sessionOn,
          onClick: cycleMode,
        }, MODE_TEXT[foldState.mode]),
        h('button', {
          key: 'all', type: 'button', className: 'dbp-tool',
          title: (allOpen ? TEXT.collapseAll : TEXT.expandAll) + ' · 范围：' + scopeLabel + '（Alt+Shift+E）',
          'aria-pressed': allOpen,
          disabled: !sessionOn,
          onClick: function () { toggleAll(sessionId) },
        }, allOpen ? TEXT.collapseAll : TEXT.expandAll),
      ])
    }

    var CSS = [
      '.dbp-root{display:block}',
      '.dbp-seg{margin:0}',
      '.dbp-seg>.dbp-fold{margin:2px 0 10px}',
      '.dbp-fold button{font-size:12px;line-height:20px}',
      '.dbp-translation{color:var(--dsw-alias-label-secondary);border-left:2px solid var(--dsw-alias-border-l1);padding-left:10px;margin:2px 0 10px}',
      '.dbp-translation-pending{font-size:12px;opacity:.75}',
      '.dbp-translation-error{font-size:12px;color:var(--dsw-alias-state-warn-primary)}',
      '.dbp-side{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start;margin:0 0 10px}',
      '.dbp-side-original,.dbp-side-translation{min-width:0}',
      '.dbp-side-translation{border-left:1px solid var(--dsw-alias-border-l1);padding-left:12px;color:var(--dsw-alias-label-secondary)}',
      '@media (max-width:900px){.dbp-side{grid-template-columns:minmax(0,1fr)}.dbp-side-translation{border-left:0;padding-left:0}}',
      '.dbp-reasoning{margin:0 0 6px}',
      '.dbp-reasoning-body{padding:4px 0 6px}',
      '.dbp-tools{display:flex;gap:4px;align-items:center}',
      '.dbp-tool{font:inherit;font-size:12px;line-height:20px;padding:0 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}',
      '.dbp-tool:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}',
      '.dbp-tool:disabled{opacity:.5;cursor:default}',
      '.dbp-tool:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dbp-tool-active{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.dbp-settings{padding:4px 0 12px}',
      '.dbp-settings-title{margin:0 0 12px;font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dbp-settings-row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:0 0 12px}',
      '.dbp-settings-label{min-width:96px;font-size:13px;color:var(--dsw-alias-label-secondary)}',
      '.dbp-settings-buttons{display:flex;gap:4px;flex-wrap:wrap}',
      '.dbp-settings-inputs{display:flex;gap:8px;flex-wrap:wrap}',
      '.dbp-input{font:inherit;font-size:12px;line-height:20px;padding:2px 8px;min-width:180px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary)}',
      '.dbp-input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dbp-settings-hint{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.dbp-engine-list{display:flex;flex-direction:column;gap:4px;min-width:280px}',
      '.dbp-engine{display:flex;align-items:center;gap:6px;padding:4px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;cursor:grab}',
      '.dbp-engine:active{cursor:grabbing}',
      '.dbp-engine-grip{color:var(--dsw-alias-label-secondary);user-select:none}',
      '.dbp-engine-name{flex:1 1 auto;font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.dbp-engine-result{font-size:12px;color:var(--dsw-alias-label-secondary);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dbp-banner{font-size:12px;line-height:18px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);margin:0 0 12px}',
      '.dbp-banner-warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}',
      '.dbp-q{display:inline}',
      '.dbp-qfold-wrap{display:block;margin-top:6px}',
      '.dbp-qfold-btn{font:inherit;font-size:12px;line-height:18px;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dbp-qfold-btn:hover{color:var(--dsw-alias-label-primary)}',
      '.dbp-qfold-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dbp-qtrans{display:block;margin-top:4px;white-space:pre-wrap;color:var(--dsw-alias-label-secondary);border-left:2px solid var(--dsw-alias-border-l1);padding-left:8px}',
      '.dbp-qtrans-pending{font-size:12px;opacity:.75}',
      '.dbp-qtrans-error{font-size:12px;color:var(--dsw-alias-state-warn-primary)}',
      '.dbp-error-note{font-size:12px;color:var(--dsw-alias-state-warn-primary);margin:0 0 6px}',
      '.dbp-fallback{white-space:pre-wrap;font:inherit;margin:0}',
    ].join('\n')

    function plainTextOf(node) {
      var blocks = (node && node.data && node.data.blocks) || []
      return blocks.filter(function (block) { return block.kind === 'text' })
        .map(function (block) { return block.text })
        .join('\n\n')
    }

    return {
      inject: ['slots'],
      apply: function (ctx) {
        ctx.effect(function () {
          var style = document.createElement('style')
          style.dataset.dshBilingualPlus = ''
          style.textContent = CSS
          document.head.appendChild(style)
          return function () { style.remove() }
        })

        // 跟随 DSH 的界面语言切换（ctx.locale）：文案在运行时重建，而不是只在模块加载时读一次浏览器语言。
        ctx.effect(function () {
          var locale = null
          try { locale = ctx.get('locale') } catch { locale = null }
          if (locale === null || locale === undefined || typeof locale.subscribe !== 'function') return undefined
          var read = function () {
            try {
              var snap = typeof locale.getLocale === 'function' ? locale.getLocale() : null
              var id = snap && snap.active ? String(snap.active) : ''
              if (id !== '') return id.toLowerCase().indexOf('zh') === 0
            } catch { /* fall back to the browser language */ }
            return READSY
          }
          applyLocale(read())
          return locale.subscribe(function () { applyLocale(read()) })
        })

        // 全局快捷键：不依赖任何组件挂载，是"按钮点不到"时的兜底。
        ctx.effect(function () {
          var onKeyDown = function (event) {
            if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return
            if (String(event.key || '').toLowerCase() !== 'b') return
            event.preventDefault()
            toggleEnabled()
          }
          window.addEventListener('keydown', onKeyDown, true)
          return function () { window.removeEventListener('keydown', onKeyDown, true) }
        })

        var nodeDisposer = null

        function registerNode() {
          if (nodeDisposer !== null) return
          nodeDisposer = ctx.slots.inject('conversation.chat.node', function () {
            return ctx.slots.register({
              name: 'conversation.chat.node',
              key: 'assistant-step',
              priority: -20,
              children: {
                'conversation.chat.reasoning.body': { kind: 'single', scope: 'session' },
                'conversation.chat.message.images': { kind: 'single', scope: 'session' },
              },
            }, function BoundaryNode(props) {
              return h(AssistantBoundary, { node: props.node, plainText: plainTextOf(props.node) },
                h(BilingualAssistantNode, props))
            })
          })
        }

        function unregisterNode() {
          var dispose = nodeDisposer
          nodeDisposer = null
          if (dispose === null) return
          try {
            if (typeof dispose === 'function') dispose()
            else if (dispose && typeof dispose.dispose === 'function') dispose.dispose()
          } catch (error) {
            console.error('[dsh-bilingual-plus] unregister failed', error)
          }
        }

        /** 开：接管 assistant-step；关：释放注册，让位给 think-translate / 官方渲染器。 */
        function syncRegistration() {
          if (foldState.enabled) registerNode()
          else unregisterNode()
        }

        // 提问翻译的文本节点渲染器：只有设置里打开才注册；默认完全不碰官方用户气泡。
        var questionDisposer = null

        function syncQuestion() {
          var want = ready && foldState.enabled && settings.translateUser === true
          if (want && questionDisposer === null) {
            questionDisposer = ctx.slots.inject('conversation.user.text.node', function () {
              return ctx.slots.register({
                name: 'conversation.user.text.node',
                key: 'text',
                priority: 50,
              }, QuestionTextNode)
            })
          } else if (!want && questionDisposer !== null) {
            var dispose = questionDisposer
            questionDisposer = null
            try {
              if (typeof dispose === 'function') dispose()
              else if (dispose && typeof dispose.dispose === 'function') dispose.dispose()
            } catch (error) {
              console.error('[dsh-bilingual-plus] unregister question renderer failed', error)
            }
          }
        }

        function applyPrimitives(ns, source) {
          var candidate = normalizePrimitives(ns)
          if (candidate === null) {
            report('primitives-shape', {
              source: source,
              typeofValue: typeof ns,
              markdown: ns && typeof ns.MarkdownText,
              disclosure: ns && typeof ns.DisclosureRow,
              markdownKeys: ns && typeof ns === 'object' ? Object.keys(ns).filter(function (k) { return /markdown|disclosure/i.test(k) }).slice(0, 10) : null,
              keys: ns && typeof ns === 'object' ? Object.keys(ns).slice(0, 30) : null,
              defaultKeys: ns && ns.default ? Object.keys(ns.default).slice(0, 30) : null,
            })
            return false
          }
          primitives = candidate
          MarkdownText = candidate.MarkdownText
          DisclosureRow = candidate.DisclosureRow
          LanguageIcon = candidate.IconLanguageOutlineRegular || candidate.IconChatOutlineRegular || null
          UserTextRun = candidate.UserTextRun || null
          ready = true
          // 拿到组件之后才接管渲染；拿不到就完全不接管，正文保持官方渲染。
          syncRegistration()
          syncQuestion()
          report('mounted', { source: source, keys: Object.keys(candidate).slice(0, 12) })
          emit()
          return true
        }

        // 开关切换时同步注册/释放，这样「双语关」能让位给其它渲染器。
        ctx.effect(function () {
          return subscribeStore(function () {
            if (!ready) return
            syncRegistration()
            syncQuestion()
          })
        })

        var syncNamespace = tryRequireSync()
        if (!applyPrimitives(syncNamespace, 'sync')) {
          report('sync-unusable', { typeofValue: typeof syncNamespace, loadError: loadError })
          if (typeof require.async === 'function') {
            require.async('@deepseek-ai/dsh-client-ui-primitives').then(function (namespace) {
              if (!applyPrimitives(namespace, 'async')) report('primitives-missing', loadError)
            }).catch(function (error) {
              report('async-failed', { message: String((error && error.message) || error), loadError: loadError })
            })
          } else {
            report('primitives-missing', loadError)
          }
        }

        // 控制条放在输入框工具行：空间比标题栏宽，不会被挤掉。
        ctx.slots.inject('conversation.input.left', function () {
          return ctx.slots.register({
            name: 'conversation.input.left',
            id: 'dsh-bilingual-plus-tools',
            order: 60,
          }, BilingualToolbar)
        })

        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section',
            id: 'dsh-bilingual-plus',
            order: 56,
            label: function () { return READSY ? '双语' : 'Bilingual' },
          }, SettingsSection)
        })
      },
    }
  },
})
