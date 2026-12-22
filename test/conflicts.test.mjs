/**
 * Conflict classification tests. Run with `node --test test/conflicts.test.mjs`.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyConflicts, isLiveEntry } from '../lib/conflicts.mjs'

test('live entry means enabled and not in a dead fiber state', () => {
  assert.equal(isLiveEntry({ name: 'x', disabled: false, state: 0 }), true)
  assert.equal(isLiveEntry({ name: 'x', disabled: true, state: 0 }), false)
  assert.equal(isLiveEntry({ name: 'x', disabled: false, state: 3 }), false)
  assert.equal(isLiveEntry(null), false)
})

test('bundle-only plugin is info, live plugin is warn and sorts first', () => {
  const result = classifyConflicts({
    bundles: ['@deepseek-ai/dsh-base', 'dsh-bilingual', 'dsh-think-translate'],
    liveEntries: [
      { name: 'dsh-think-translate', disabled: false, state: 0 },
      { name: 'dsh-bilingual', disabled: false, state: 4 },
      { name: 'some-other-plugin', disabled: false, state: 0 },
    ],
  })
  assert.equal(result.warn, true)
  assert.equal(result.autoDisabled, false)
  const think = result.findings.find(item => item.id === 'dsh-think-translate')
  const bilingual = result.findings.find(item => item.id === 'dsh-bilingual')
  assert.equal(think.live, true)
  assert.equal(think.level, 'warn')
  assert.equal(bilingual.inBundles, true)
  assert.equal(bilingual.live, false)
  assert.equal(bilingual.level, 'info')
  assert.equal(result.findings[0].id, 'dsh-think-translate')
})

test('installed-but-not-bundled plugin is not reported', () => {
  const result = classifyConflicts({
    bundles: ['@deepseek-ai/dsh-base'],
    liveEntries: [{ name: 'dsh-prompt-translation', disabled: true, state: 0 }],
  })
  assert.deepEqual(result.findings, [])
  assert.equal(result.warn, false)
})

test('official cot service adds one warn finding', () => {
  const result = classifyConflicts({ bundles: [], liveEntries: [], officialCot: true })
  assert.equal(result.findings.length, 1)
  assert.equal(result.findings[0].id, 'cotTranslation')
  assert.equal(result.warn, true)
})

test('own id and unknown bundles are never conflicts', () => {
  const result = classifyConflicts({
    bundles: ['dsh-bilingual-plus', 'dsh-opencode-go', 'dsh-cost-meter'],
    liveEntries: [{ name: 'dsh-bilingual-plus', disabled: false, state: 0 }],
  })
  assert.deepEqual(result.findings, [])
})

test('missing fields default to empty and never throw', () => {
  const result = classifyConflicts({})
  assert.deepEqual(result.findings, [])
  const second = classifyConflicts(null)
  assert.deepEqual(second.findings, [])
})
