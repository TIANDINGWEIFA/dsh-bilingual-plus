/**
 * Selection helpers tests. Run with `node --test test/plan.test.mjs`.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { joinFoldKey, selectExpandKeys } from '../src/plan.mjs'

const entries = [
  { key: 'a', messageKey: 'm1', seq: 1, top: 10, bottom: 40, enabled: true },
  { key: 'b', messageKey: 'm1', seq: 2, top: 50, bottom: 90, enabled: true },
  { key: 'c', messageKey: 'm2', seq: 3, top: 120, bottom: 160, enabled: true },
  { key: 'd', messageKey: 'm2', seq: 4, top: 200, bottom: 240, enabled: true },
]

test('session scope returns every key', () => {
  assert.deepEqual(selectExpandKeys('session', entries, 800), ['a', 'b', 'c', 'd'])
})

test('message scope returns keys of the latest message only', () => {
  assert.deepEqual(selectExpandKeys('message', entries, 800), ['c', 'd'])
})

test('visible scope filters by viewport geometry', () => {
  assert.deepEqual(selectExpandKeys('visible', entries, 100), ['a', 'b'])
  assert.deepEqual(selectExpandKeys('visible', entries, 0), [])
})

test('disabled entries are excluded', () => {
  const mixed = [...entries, { key: 'e', messageKey: 'm3', seq: 9, top: 0, bottom: 10, enabled: false }]
  assert.deepEqual(selectExpandKeys('message', mixed, 800), ['c', 'd'])
  assert.deepEqual(selectExpandKeys('session', mixed, 800), ['a', 'b', 'c', 'd'])
})

test('fold key joins session, message and hash', () => {
  assert.equal(joinFoldKey('s1', 'm1', 'abcd'), 's1:m1:abcd')
  assert.equal(joinFoldKey(undefined, null, 'h'), '::h')
})
