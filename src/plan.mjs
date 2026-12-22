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
export function selectExpandKeys(scope, entries, viewportHeight) {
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
export function joinFoldKey(sessionId, messageKey, unitHash) {
  return String(sessionId || '') + ':' + String(messageKey || '') + ':' + String(unitHash || '')
}
