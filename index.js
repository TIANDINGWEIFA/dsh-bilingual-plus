/**
 * dsh-bilingual-plus — Host half.
 *
 * Owns the translation route: the browser sends the units it decided to
 * translate (it never holds a key), this half answers who translated what,
 * caches results and reports per-unit failures.
 *
 * Engine order: the app's own model route first (the machine's free endpoints
 * answered every request with a timeout), free `translator` chain second.
 * A request may override the model route with `{provider, model}`; the settings
 * page stores that override in the browser.
 *
 * @module dsh-bilingual-plus
 */
import { appendFileSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { classifyConflicts } from './lib/conflicts.mjs'
import { redactText, restoreText } from './lib/redact.mjs'
import { normalizeChain } from './lib/chain.mjs'
import { languageName, freeLanguageCode } from './lib/languages.mjs'

/** Loader row identity. */
export const name = 'dsh-bilingual-plus'

/** All routes ride the Web server's lifetime. */
export const inject = ['webServer']

const VERSION = '0.1.0'
const PREFIX = '/api/dsh-bilingual-plus'
const HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const LOG_FILE = join(HOME, 'dsh-bilingual-plus-diag.log')

const CACHE_LIMIT = 2000
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const CACHE_FILE = join(HOME, 'dsh-bilingual-plus-cache.json')
const LOG_LIMIT_BYTES = 2 * 1024 * 1024
const MAX_UNIT_CHARS = 8000
let logWrites = 0
const COOLDOWN_MS = 5 * 60 * 1000
const FREE_UNIT_TIMEOUT_MS = 10 * 1000
const LLM_TIMEOUT_MS = 60 * 1000
const MAX_UNITS = 40
const CONCURRENCY = 3
/** Batches larger than this are split for the model route (long arrays drift). */
const LLM_CHUNK = 6

const cache = new Map()
const cooldownUntil = new Map()
const failStreak = new Map()

function log(event) {
  logWrites += 1
  if (logWrites % 200 === 1) {
    try {
      if (statSync(LOG_FILE).size > LOG_LIMIT_BYTES) renameSync(LOG_FILE, `${LOG_FILE}.1`)
    } catch { /* no log file yet, or rotation failed: keep appending */ }
  }
  try {
    appendFileSync(LOG_FILE, `${new Date().toISOString()} ${JSON.stringify(event)}\n`, 'utf8')
  } catch { /* logging never fails a request */ }
}

function sendJson(res, status, value) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

function routeOf(req) {
  const path = String((req && req.url) || '').split('?')[0]
  return path.startsWith(PREFIX) ? path.slice(PREFIX.length) || '/' : '/'
}

async function readJson(req, limit = 128 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error(`request body exceeds ${limit} bytes`)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text === '' ? {} : JSON.parse(text)
}

// ------------------------------------------------------------------ cache
// Host cache: LRU + 30-day TTL, persisted to CACHE_FILE. The key names the
// translation-affecting facts (target, route/provider/model, glossary revision,
// plugin version, role), so changing the model or target never reuses stale text.

const cacheStats = { hits: 0, misses: 0 }
let cacheSaveTimer = null

function cacheKey(text, target, label) {
  return createHash('sha256')
    .update(['v2', 'glossary:0', 'role:assistant', target, label, String(text)].join('\u0000'))
    .digest('hex')
}

function cacheLookup(text, target, labels) {
  for (const label of labels) {
    const key = cacheKey(text, target, label)
    const hit = cache.get(key)
    if (hit === undefined) continue
    if (Date.now() - hit.at > CACHE_TTL_MS) {
      cache.delete(key)
      continue
    }
    cache.delete(key)
    cache.set(key, hit)
    cacheStats.hits += 1
    return hit.value
  }
  cacheStats.misses += 1
  return undefined
}

function cacheStore(text, target, label, value) {
  cache.set(cacheKey(text, target, label), { value, at: Date.now() })
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
  scheduleCacheSave()
}

function scheduleCacheSave() {
  if (cacheSaveTimer !== null) return
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null
    saveCache()
  }, 1500)
  if (typeof cacheSaveTimer === 'object' && cacheSaveTimer !== null && typeof cacheSaveTimer.unref === 'function') {
    cacheSaveTimer.unref()
  }
}

function saveCache() {
  try {
    const entries = {}
    for (const [key, item] of cache) entries[key] = item
    writeFileSync(CACHE_FILE, JSON.stringify({ version: 1, savedAt: Date.now(), entries }), 'utf8')
  } catch { /* cache persistence is best-effort */ }
}

function loadCache() {
  try {
    const parsed = JSON.parse(readFileSync(CACHE_FILE, 'utf8'))
    const entries = parsed && parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {}
    const now = Date.now()
    for (const [key, item] of Object.entries(entries)) {
      if (item === null || typeof item !== 'object' || typeof item.value !== 'string') continue
      if (typeof item.at !== 'number' || now - item.at > CACHE_TTL_MS) continue
      cache.set(key, { value: item.value, at: item.at })
    }
    while (cache.size > CACHE_LIMIT) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  } catch { /* no cache file yet */ }
}

// ------------------------------------------------------------------ free chain

async function translateFreeProvider(translator, text, target, provider) {
  // 客户端用短码（zh / zh-TW / ja ...）；免费引擎各要自己的语言码。
  const language = freeLanguageCode(target, provider)
  const until = cooldownUntil.get(provider) || 0
  if (until > Date.now()) return { ok: false, errors: [{ provider, code: 'COOLDOWN' }] }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FREE_UNIT_TIMEOUT_MS)
  try {
    const spec = translator.resolve({ text, targetLanguage: language, provider })
    const output = await translator.translate(spec, controller.signal)
    const value = String(output === null || output === undefined ? '' : output).trim()
    if (value === '') throw new Error('engine returned empty text')
    failStreak.set(provider, 0)
    return { ok: true, text: value, provider }
  } catch (error) {
    const streak = (failStreak.get(provider) || 0) + 1
    failStreak.set(provider, streak)
    if (streak >= 3) {
      cooldownUntil.set(provider, Date.now() + COOLDOWN_MS)
      failStreak.set(provider, 0)
    }
    return {
      ok: false,
      errors: [{
        provider,
        code: String((error && error.code) || 'TRANSLATION_ERROR'),
        message: String((error && error.message) || error),
      }],
    }
  } finally {
    clearTimeout(timer)
  }
}

// ------------------------------------------------------------------ model route

function modelRoute(ctx, override) {
  let provider = 'opencode-go'
  let model = 'deepseek-v4.1-flash'
  try {
    const selection = ctx.get('agentDefaultModel')
    const current = selection !== undefined && typeof selection.currentSelection === 'function' ? selection.currentSelection() : null
    if (current !== null && current !== undefined && typeof current.provider === 'string' && typeof current.model === 'string') {
      provider = current.provider
      model = current.model
    }
  } catch { /* keep the defaults */ }
  if (override !== null && override !== undefined) {
    if (typeof override.provider === 'string' && override.provider !== '') provider = override.provider
    if (typeof override.model === 'string' && override.model !== '') model = override.model
  }
  return { provider, model }
}

/** One model call for up to a handful of units; returns {ok,texts} or {ok:false,code}. */
async function llmOnce(ctx, texts, target, sessionId, route, withEffort) {
  const llm = ctx.get('llm')
  if (llm === undefined) return { ok: false, code: 'NO_LLM' }

  const system = 'You are a translation engine. Translate every input string into the target language. '
    + `Reply with a JSON array of exactly ${texts.length} strings, in the same order, no commentary, no code fences.`
  const targetName = languageName(target)
  const user = `Target language: ${targetName}\nInput JSON array:\n${JSON.stringify(texts)}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS)
  try {
    const options = {
      provider: route.provider,
      model: route.model,
      sessionId,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      temperature: 0,
      signal: controller.signal,
    }
    // Translation does not need deliberation; ask for the cheapest effort and retry without it if unsupported.
    if (withEffort) options.reasoningEffort = 'off'
    const stream = llm.stream(options)
    let text = ''
    for await (const chunk of stream) {
      if (chunk === null || chunk === undefined) continue
      if (chunk.type === 'text-delta') text += chunk.text || chunk.delta || ''
      if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
        throw new Error((chunk.reason.failure && chunk.reason.failure.message) || 'model error')
      }
    }
    return parseLlmTranslations(text, texts.length)
  } catch (error) {
    return { ok: false, code: 'LLM_FAILED', message: String((error && error.message) || error) }
  } finally {
    clearTimeout(timer)
  }
}

function parseLlmTranslations(raw, count) {
  let text = String(raw === null || raw === undefined ? '' : raw).trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start === -1 || end === -1 || end < start) return { ok: false, code: 'LLM_PARSE' }
  try {
    const parsed = JSON.parse(text.slice(start, end + 1))
    if (!Array.isArray(parsed) || parsed.length !== count) return { ok: false, code: 'LLM_LENGTH' }
    return { ok: true, texts: parsed.map(value => String(value)) }
  } catch {
    return { ok: false, code: 'LLM_PARSE' }
  }
}

/**
 * Translate a batch through the model route with a bounded retry ladder:
 * whole batch → chunks of LLM_CHUNK → single strings. A bad array length never
 * fails the whole request when smaller calls would have succeeded.
 */
async function translateWithLlm(ctx, texts, target, sessionId, override) {
  if (typeof sessionId !== 'string' || sessionId === '') return { ok: false, code: 'NO_SESSION' }
  const route = modelRoute(ctx, override)

  const run = async (chunk) => {
    let outcome = await llmOnce(ctx, chunk, target, sessionId, route, true)
    if (!outcome.ok && (outcome.code === 'LLM_FAILED' || outcome.code === 'NO_LLM')) {
      // An unsupported reasoningEffort rejects like any failure: retry without it once.
      const retry = await llmOnce(ctx, chunk, target, sessionId, route, false)
      if (retry.ok) outcome = retry
    }
    return outcome
  }

  const whole = texts.length <= LLM_CHUNK ? await run(texts) : { ok: false, code: 'LLM_LENGTH' }
  if (whole.ok) return { ok: true, texts: whole.texts, route }

  const out = new Array(texts.length)
  for (let start = 0; start < texts.length; start += LLM_CHUNK) {
    const chunk = texts.slice(start, start + LLM_CHUNK)
    let outcome = await run(chunk)
    if (!outcome.ok) {
      // Last resort: one unit at a time, so one stubborn string cannot sink the batch.
      outcome = { ok: true, texts: [] }
      for (const single of chunk) {
        const one = await run([single])
        outcome.texts.push(one.ok ? String(one.texts[0]) : '')
      }
      if (outcome.texts.every(value => value === '')) return { ok: false, code: 'LLM_FAILED', route }
    }
    outcome.texts.forEach((value, offset) => { out[start + offset] = value })
  }
  return { ok: true, texts: out, route }
}

function profileName() {
  return process.env.DSH_PROFILE || 'desktop'
}

/** Enabled bundles of this profile, read from its manifest (static truth). */
function readProfileBundles() {
  try {
    const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'profiles', profileName(), 'package.json')
    const manifest = JSON.parse(readFileSync(dir, 'utf8'))
    const bundles = manifest && manifest.dsh && manifest.dsh.profile && manifest.dsh.profile.bundles
    return Array.isArray(bundles) ? bundles.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
}

/** Live Loader entries: whether a plugin is actually mounted, not merely installed. */
function liveLoaderEntries(ctx) {
  try {
    const loader = ctx.get('loader')
    if (loader === undefined || typeof loader.entries !== 'function') return []
    return [...loader.entries()].map(entry => ({
      name: entry && entry.options ? entry.options.name : undefined,
      disabled: entry ? entry.disabled === true : true,
      state: entry && entry.fiber ? entry.fiber.state : undefined,
    }))
  } catch {
    return []
  }
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

/**
 * Mount the Host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning Cordis context.
 * @returns {void}
 */
export function apply(ctx) {
  console.error(`[dsh-bilingual-plus] host apply v${VERSION}`)
  loadCache()

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: PREFIX,
    handler: async (req, res) => {
      const route = routeOf(req)
      try {
        if (route === '/diag' && req.method === 'POST') {
          const body = await readJson(req)
          const detail = body && body.detail
          log({ kind: body && body.kind, build: body && body.build, ...(detail === undefined ? {} : { detail }) })
          return sendJson(res, 200, { ok: true })
        }

        if (route === '/status' && req.method === 'GET') {
          const translator = ctx.get('translator')
          let providers = []
          let providerError = null
          if (translator !== undefined) {
            try { providers = (await translator.availableProviders()).map(String) } catch (error) { providerError = String(error) }
          }
          // 可用模型清单（供设置页下拉）：provider → listModels() 的 id 列表
          const models = []
          try {
            const llm = ctx.get('llm')
            if (llm !== undefined && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
              const list = llm.listProviders()
              for (const info of (Array.isArray(list) ? list : [])) {
                if (models.length >= 200) break
                const id = typeof info === 'string' ? info : (info && (info.id || info.provider || info.name))
                if (typeof id !== 'string') continue
                try {
                  const entries = await llm.listModels(id)
                  for (const entry of (Array.isArray(entries) ? entries : [])) {
                    if (models.length >= 200) break
                    const modelId = typeof entry === 'string' ? entry : (entry && (entry.id || entry.name))
                    if (typeof modelId === 'string') models.push({ provider: id, model: modelId })
                  }
                } catch { /* one provider's listing may fail; keep the rest */ }
              }
            }
          } catch { /* models are optional */ }
          return sendJson(res, 200, {
            ok: true,
            version: VERSION,
            translator: translator !== undefined,
            llm: ctx.get('llm') !== undefined,
            currentModel: modelRoute(ctx, null),
            models,
            providers,
            providerError,
            chain: ['llm', 'bing', 'google'],
            cooldown: Object.fromEntries([...cooldownUntil].map(([key, until]) => [key, Math.max(0, until - Date.now())])),
            cache: {
              size: cache.size,
              limit: CACHE_LIMIT,
              ttlDays: Math.round(CACHE_TTL_MS / 86400000),
              hits: cacheStats.hits,
              misses: cacheStats.misses,
              file: CACHE_FILE,
            },
            logFile: LOG_FILE,
          })
        }

        if (route === '/conflicts' && req.method === 'GET') {
          const bundles = readProfileBundles()
          const entries = liveLoaderEntries(ctx)
          const officialCot = ctx.get('cotTranslation') !== undefined
          const report = classifyConflicts({ bundles, liveEntries: entries, officialCot })
          log({ kind: 'conflicts', count: report.findings.length, warn: report.warn, ids: report.findings.map(item => `${item.id}:${item.level}`) })
          return sendJson(res, 200, {
            ok: true,
            profile: profileName(),
            bundles: bundles.length,
            findings: report.findings,
            warn: report.warn,
            autoDisabled: false,
          })
        }

        if (route === '/cache/clear' && req.method === 'POST') {
          const removed = cache.size
          cache.clear()
          cacheStats.hits = 0
          cacheStats.misses = 0
          try { unlinkSync(CACHE_FILE) } catch { /* no file */ }
          return sendJson(res, 200, { ok: true, removed })
        }

        if (route === '/test' && req.method === 'POST') {
          const startedAt = Date.now()
          const body = await readJson(req)
          const engine = String(body.engine || '')
          const text = String(body.text || 'The plugin folds translated text under each paragraph.')
          const target = String(body.target || 'zh')
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
          const override = { provider: body.provider, model: body.model }
          if (engine === 'llm') {
            let effectiveSession = sessionId
            if (effectiveSession === '') {
              // 设置页可能还没记住会话：从当前活动 Agent 里挑一个兜底。
              try {
                const agents = ctx.get('agents')
                const list = agents !== undefined && typeof agents.list === 'function' ? agents.list() : []
                for (let i = list.length - 1; i >= 0 && effectiveSession === ''; i -= 1) {
                  const agent = list[i]
                  const id = agent && (agent.sessionId ?? agent.id ?? (agent.session && agent.session.id))
                  if (typeof id === 'string' && id !== '') effectiveSession = id
                }
              } catch { /* fall through to NO_SESSION */ }
            }
            if (effectiveSession === '') return sendJson(res, 400, { ok: false, engine, error: { code: 'NO_SESSION', message: 'sessionId is required for the model route' } })
            const outcome = await translateWithLlm(ctx, [text], target, effectiveSession, override)
            log({ kind: 'test', engine, ok: outcome.ok, ms: Date.now() - startedAt, code: outcome.ok ? null : (outcome.code || null) })
            return sendJson(res, 200, outcome.ok
              ? { ok: true, engine, ms: Date.now() - startedAt, output: outcome.texts[0], route: outcome.route }
              : { ok: false, engine, ms: Date.now() - startedAt, error: { code: outcome.code || 'LLM_FAILED', message: outcome.message || null } })
          }
          if (engine === 'bing' || engine === 'google') {
            const translator = ctx.get('translator')
            if (translator === undefined) return sendJson(res, 200, { ok: false, engine, ms: Date.now() - startedAt, error: { code: 'NO_TRANSLATOR' } })
            const outcome = await translateFreeProvider(translator, text, target, engine)
            log({ kind: 'test', engine, ok: outcome.ok, ms: Date.now() - startedAt })
            return sendJson(res, 200, outcome.ok
              ? { ok: true, engine, ms: Date.now() - startedAt, output: outcome.text }
              : { ok: false, engine, ms: Date.now() - startedAt, error: outcome.errors[0] || { code: 'FAILED' } })
          }
          return sendJson(res, 400, { ok: false, error: `unknown engine ${engine}` })
        }

        if (route === '/translate' && req.method === 'POST') {
          const startedAt = Date.now()
          const body = await readJson(req)
          const target = String(body.target || '')
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
          const units = Array.isArray(body.units) ? body.units.slice(0, MAX_UNITS) : []
          const override = { provider: body.provider, model: body.model }
          const route = modelRoute(ctx, override)
          const routeLabel = `${route.provider}/${route.model}`
          const redactOn = body.redact !== false
          if (target === '') return sendJson(res, 400, { ok: false, error: 'target is required' })
          if (units.length === 0) return sendJson(res, 200, { ok: true, target, results: [] })

          const results = new Array(units.length)
          const pending = []
          units.forEach((unit, index) => {
            const raw = String(unit.text || '')
            if (raw.trim() === '') {
              results[index] = { id: unit.id, ok: false, error: { code: 'EMPTY_TEXT' } }
              return
            }
            if (raw.length > MAX_UNIT_CHARS) {
              results[index] = { id: unit.id, ok: false, error: { code: 'TOO_LONG', limit: MAX_UNIT_CHARS, length: raw.length } }
              return
            }
            // Redact secrets before anything leaves the Host; the cache key and stored value use the placeholder form.
            const redacted = redactOn ? redactText(raw) : { text: raw, tokens: [] }
            const hit = cacheLookup(redacted.text, target, [routeLabel, 'free'])
            if (hit !== undefined) {
              const restored = restoreText(hit, redacted.tokens)
              if (restored.ok) {
                results[index] = { id: unit.id, ok: true, text: restored.text, provider: 'cache' }
                return
              }
            }
            pending.push({ index, text: redacted.text, tokens: redacted.tokens })
          })
          log({ kind: 'translate-in', target, count: units.length, pending: pending.length, redact: redactOn, llm: sessionId !== '', version: VERSION })

          const settle = (entry, translated, provider, cacheLabel) => {
            const restored = restoreText(translated, entry.tokens)
            if (!restored.ok) {
              results[entry.index] = { id: units[entry.index].id, ok: false, error: { code: 'REDACTION_LOST', missing: restored.missing } }
              return
            }
            cacheStore(entry.text, target, cacheLabel, translated)
            results[entry.index] = { id: units[entry.index].id, ok: true, text: restored.text, provider }
          }

          const chain = normalizeChain(body.chain)
          const translator = ctx.get('translator')
          let remaining = pending.slice()
          for (const engine of chain) {
            if (remaining.length === 0) break
            if (engine === 'llm') {
              if (sessionId === '') {
                log({ kind: 'chain-skip', engine, reason: 'no-session' })
                continue
              }
              const texts = remaining.map(entry => entry.text)
              const outcome = await translateWithLlm(ctx, texts, target, sessionId, override)
              log({ kind: 'llm-primary', ok: outcome.ok, code: outcome.code || null, count: texts.length, route: outcome.route })
              if (!outcome.ok) continue
              remaining.forEach((entry, offset) => {
                const value = outcome.texts[offset]
                if (value === '') {
                  results[entry.index] = { id: units[entry.index].id, ok: false, error: { code: 'LLM_EMPTY' } }
                  return
                }
                settle(entry, value, 'llm', routeLabel)
              })
              remaining = remaining.filter(entry => results[entry.index] === undefined)
              continue
            }
            // free provider (bing / google), one provider per chain slot
            if (translator === undefined) {
              log({ kind: 'chain-skip', engine, reason: 'no-translator' })
              continue
            }
            await mapPool(remaining, CONCURRENCY, async (entry) => {
              const outcome = await translateFreeProvider(translator, entry.text, target, engine)
              if (!outcome.ok) return
              const restored = restoreText(outcome.text, entry.tokens)
              if (!restored.ok) {
                results[entry.index] = { id: units[entry.index].id, ok: false, error: { code: 'REDACTION_LOST', missing: restored.missing } }
                return
              }
              cacheStore(entry.text, target, 'free', outcome.text)
              results[entry.index] = { id: units[entry.index].id, ok: true, text: restored.text, provider: engine }
            })
            remaining = remaining.filter(entry => results[entry.index] === undefined)
          }
          for (const entry of remaining) {
            results[entry.index] = { id: units[entry.index].id, ok: false, error: { code: 'ALL_ENGINES_FAILED', chain } }
          }

          const failed = results.filter(result => result !== undefined && result.ok !== true).length
          const providers = {}
          for (const result of results) {
            if (result === undefined || result.ok !== true) continue
            providers[result.provider] = (providers[result.provider] || 0) + 1
          }
          log({ kind: 'translate-out', ms: Date.now() - startedAt, failed, target, providers })
          return sendJson(res, 200, {
            ok: failed === 0,
            target,
            failed,
            providers,
            results: results.map((result, index) => result || { id: units[index].id, ok: false, error: { code: 'UNHANDLED' } }),
          })
        }

        return sendJson(res, 404, { ok: false, error: `unknown route ${route}` })
      } catch (error) {
        return sendJson(res, 500, { ok: false, error: String(error) })
      }
    },
  }))
}
