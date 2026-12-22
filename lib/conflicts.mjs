/**
 * Conflict detection against the other translation plugins. Pure: takes the
 * profile's bundle list and the live Loader entries and returns structured
 * findings. It never disables anything — the settings page only shows a notice.
 */
export const OWN_ID = 'dsh-bilingual-plus'

/** Plugins that translate in the same pipeline and can overlap with this one. */
export const KNOWN_TRANSLATORS = [
  { id: 'dsh-bilingual', role: 'assistant', label: 'dsh-bilingual' },
  { id: 'dsh-think-translate', role: 'assistant', label: 'dsh-think-translate' },
  { id: 'dsh-prompt-translation', role: 'question', label: 'dsh-prompt-translation' },
  { id: '@deepseek-ai/dsh-experimental-cot-translation-bundle', role: 'reasoning', label: '官方 CoT 翻译' },
  { id: '@deepseek-ai/dsh-experimental-client-ui-cot-translation', role: 'reasoning', label: '官方 CoT 翻译 (UI)' },
]

/** Loader fiber states that mean the entry is not running (see keep-alive states). */
const DEAD_STATES = new Set([3, 4, 5])

/** Whether one Loader entry counts as live. */
export function isLiveEntry(entry) {
  if (entry === null || entry === undefined) return false
  if (entry.disabled === true) return false
  return !DEAD_STATES.has(entry.state)
}

/**
 * @param {{ bundles?: readonly string[], liveEntries?: ReadonlyArray<{name?: string, disabled?: boolean, state?: number}>, officialCot?: boolean, ownId?: string }} input
 * @returns {{ findings: Array<{id: string, label: string, role: string, inBundles: boolean, live: boolean, level: 'warn'|'info'}>, warn: boolean, autoDisabled: false }}
 */
export function classifyConflicts(input) {
  const bundles = Array.isArray(input && input.bundles) ? input.bundles : []
  const entries = Array.isArray(input && input.liveEntries) ? input.liveEntries : []
  const bundleSet = new Set(bundles.filter(item => typeof item === 'string'))
  const liveByName = new Map()
  for (const entry of entries) {
    const name = entry && entry.name
    if (typeof name !== 'string') continue
    if (isLiveEntry(entry)) liveByName.set(name, true)
    else if (!liveByName.has(name)) liveByName.set(name, false)
  }

  const findings = []
  for (const known of KNOWN_TRANSLATORS) {
    const inBundles = bundleSet.has(known.id)
    const live = liveByName.get(known.id) === true
    if (!inBundles && !live) continue
    findings.push({
      id: known.id,
      label: known.label,
      role: known.role,
      inBundles,
      live,
      level: live ? 'warn' : 'info',
    })
  }
  if (input && input.officialCot === true) {
    findings.push({
      id: 'cotTranslation',
      label: '官方 CoT 翻译服务',
      role: 'reasoning',
      inBundles: false,
      live: true,
      level: 'warn',
    })
  }
  findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1))
  return {
    findings,
    warn: findings.some(item => item.level === 'warn'),
    autoDisabled: false,
  }
}
