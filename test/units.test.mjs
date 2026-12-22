/**
 * Unit splitter tests. Run with `node --test test/`.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  fakeTranslation, segmentsOf, splitUnits, translationTarget, unitHash,
} from '../src/units.mjs'

test('paragraphs, headings, quotes and tables become units; code stays out', () => {
  const source = [
    '# 标题',
    '',
    '第一段话，含一个 `inline code`。',
    '',
    '```js',
    'const x = 1',
    '```',
    '',
    '> 引用一句',
    '',
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
  ].join('\n')

  const units = splitUnits(source)
  assert.deepEqual(units.map(unit => unit.kind), ['heading', 'paragraph', 'quote', 'table'])
  // The fence is not a unit; it must survive in a raw segment.
  const segments = segmentsOf(source)
  assert.ok(segments.some(segment => segment.kind === 'raw' && segment.text.includes('const x = 1')))
})

test('consecutive list items merge into one segment so numbering survives', () => {
  const source = ['1. 第一项', '2. 第二项', '3. 第三项'].join('\n')
  const units = splitUnits(source)
  assert.equal(units.length, 3)
  const segments = segmentsOf(source)
  assert.equal(segments.length, 1)
  assert.equal(segments[0].kind, 'list')
  assert.equal(segments[0].text, source)
})

test('segments are lossless: every source line appears exactly once and in order', () => {
  const source = [
    '开头一段。',
    '',
    '```py',
    'print(1)',
    '```',
    '',
    '$$E = mc^2$$',
    '',
    '## 小标题',
    '',
    '- 甲',
    '- 乙',
    '',
    '结尾。',
  ].join('\n')

  const segments = segmentsOf(source)
  const rebuilt = segments.map(segment => segment.text).join('\n')
  assert.equal(rebuilt, source)
})

test('language direction and skip rules', () => {
  const zh = { kind: 'paragraph', content: '这是一段中文说明，用来判断目标语言。' }
  const en = { kind: 'paragraph', content: 'This paragraph is written in English and should go to Chinese.' }
  const code = { kind: 'paragraph', content: 'const value = compute({ a: 1, b: 2 })' }
  const url = { kind: 'paragraph', content: 'https://example.com/docs' }

  assert.deepEqual(translationTarget(zh), { source: 'zh', target: 'en' })
  assert.deepEqual(translationTarget(en), { source: 'en', target: 'zh' })
  assert.equal(translationTarget(code), null)
  assert.equal(translationTarget(url), null)
})

test('unitHash is stable and distinguishes texts', () => {
  assert.equal(unitHash('abc'), unitHash('abc'))
  assert.notEqual(unitHash('abc'), unitHash('abd'))
  assert.match(unitHash('abc'), /^[0-9a-f]{8}$/)
})

test('fake translation never emits table separator rows', () => {
  const table = { kind: 'table', content: '| a | b |\n| --- | --- |\n| 1 | 2 |' }
  const fake = fakeTranslation(table)
  assert.ok(!fake.includes('---'))
  assert.ok(fake.startsWith('（示例译文）'))
})

test('language policy: fixed source and fixed target', () => {
  const zh = { kind: 'paragraph', content: '这是一段中文说明，用来看策略。' }
  const en = { kind: 'paragraph', content: 'This is an English sentence used to check the policy.' }
  // default (no policy) keeps auto -> other
  assert.deepEqual(translationTarget(zh), { source: 'zh', target: 'en' })
  // fixed target
  assert.deepEqual(translationTarget(zh, { target: 'en' }), { source: 'zh', target: 'en' })
  // source equals target -> skip
  assert.equal(translationTarget(zh, { target: 'zh' }), null)
  assert.equal(translationTarget(en, { target: 'en' }), null)
  // fixed source overrides detection
  assert.deepEqual(translationTarget(en, { source: 'zh', target: 'en' }), { source: 'zh', target: 'en' })
  // fixed target is honoured regardless of detected source
  assert.deepEqual(translationTarget(en, { target: 'zh' }), { source: 'en', target: 'zh' })
})
