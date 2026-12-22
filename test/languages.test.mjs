/**
 * Language detection and policy tests. Run with `node --test test/languages.test.mjs`.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { languageOf, translationTarget } from '../src/units.mjs'
import { freeLanguageCode, languageName } from '../lib/languages.mjs'

test('script-based language detection', () => {
  assert.equal(languageOf('これは日本語の文章です。'), 'ja')
  assert.equal(languageOf('이것은 한국어 문장입니다.'), 'ko')
  assert.equal(languageOf('Это русское предложение.'), 'ru')
  assert.equal(languageOf('هذه جملة عربية للاختبار.'), 'ar')
  assert.equal(languageOf('นี่คือประโยคภาษาไทย'), 'th')
  assert.equal(languageOf('यह हिन्दी वाक्य है।'), 'hi')
  assert.equal(languageOf('这是一句中文。'), 'zh')
  assert.equal(languageOf('This is an English sentence.'), 'en')
})

test('policy accepts extended language codes', () => {
  const zh = { kind: 'paragraph', content: '这是中文句子，用来测试语言策略。' }
  const en = { kind: 'paragraph', content: 'This is an English sentence used for the policy test.' }
  assert.deepEqual(translationTarget(zh, { source: 'auto', target: 'ja' }), { source: 'zh', target: 'ja' })
  assert.deepEqual(translationTarget(zh, { source: 'auto', target: 'zh-TW' }), { source: 'zh', target: 'zh-TW' })
  assert.equal(translationTarget(zh, { source: 'zh', target: 'zh' }), null)
  assert.deepEqual(translationTarget(en, { source: 'auto', target: 'auto-other' }), { source: 'en', target: 'zh' })
  assert.deepEqual(translationTarget(en, { source: 'fr', target: 'de' }), { source: 'fr', target: 'de' })
  assert.equal(translationTarget(en, { source: 'fr', target: 'fr' }), null)
})

test('language names and free-provider codes', () => {
  assert.equal(languageName('ja'), 'Japanese')
  assert.equal(freeLanguageCode('zh', 'bing'), 'zh-Hans')
  assert.equal(freeLanguageCode('zh', 'google'), 'zh-CN')
  assert.equal(freeLanguageCode('zh-TW', 'bing'), 'zh-Hant')
  assert.equal(freeLanguageCode('zh-TW', 'google'), 'zh-TW')
  assert.equal(freeLanguageCode('fr', 'bing'), 'fr')
})
