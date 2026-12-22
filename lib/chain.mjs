/**
 * Engine-chain normalisation shared by the Host and by tests.
 */
export const ENGINE_IDS = ['llm', 'bing', 'google']

/**
 * Accept a requested order, drop unknown/duplicate ids, default to
 * llm → bing → google when nothing valid was supplied.
 * @param {unknown} chain
 * @returns {string[]}
 */
export function normalizeChain(chain) {
  const out = []
  if (Array.isArray(chain)) {
    for (const item of chain) {
      if (typeof item === 'string' && ENGINE_IDS.includes(item) && !out.includes(item)) out.push(item)
    }
  }
  return out.length === 0 ? ENGINE_IDS.slice() : out
}
