/**
 * Engine chain tests. Run with `node --test test/chain.test.mjs`.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeChain } from '../lib/chain.mjs'

test('default chain when nothing valid was supplied', () => {
  assert.deepEqual(normalizeChain(undefined), ['llm', 'bing', 'google'])
  assert.deepEqual(normalizeChain([]), ['llm', 'bing', 'google'])
  assert.deepEqual(normalizeChain(['nope', 42]), ['llm', 'bing', 'google'])
})

test('requested order is kept and duplicates/unknowns removed', () => {
  assert.deepEqual(normalizeChain(['google', 'llm', 'bing']), ['google', 'llm', 'bing'])
  assert.deepEqual(normalizeChain(['bing', 'bing', 'x', 'google']), ['bing', 'google'])
})
