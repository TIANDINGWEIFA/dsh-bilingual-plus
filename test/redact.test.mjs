/**
 * Redaction tests. Run with `node --test test/redact.test.mjs`.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { redactText, restoreText, hasAnyPlaceholder } from '../lib/redact.mjs'

test('emails, phones, keys and bearer tokens are replaced and restored', () => {
  const source = '联系 zhang.san@example.com 或 13800138000，key 是 sk-abcdefghijklmnopqrstu12345，Authorization: Bearer abcdefghijklmnopqrstuvwxyz'
  const redacted = redactText(source)
  assert.ok(!redacted.text.includes('zhang.san@example.com'))
  assert.ok(!redacted.text.includes('13800138000'))
  assert.ok(!redacted.text.includes('sk-abcdefghijklmnopqrstu12345'))
  assert.ok(!redacted.text.includes('abcdefghijklmnopqrstuvwxyz'))
  assert.ok(redacted.tokens.length >= 4)
  const restored = restoreText(redacted.text, redacted.tokens)
  assert.equal(restored.ok, true)
  assert.equal(restored.text, source)
})

test('ordinary prose is untouched', () => {
  const source = '这是一段普通的中文说明，没有敏感信息。This is a normal English sentence.'
  const redacted = redactText(source)
  assert.equal(redacted.text, source)
  assert.equal(redacted.tokens.length, 0)
  assert.equal(hasAnyPlaceholder(redacted.text, redacted.tokens), false)
})

test('url credentials keep the scheme but hide user:pass', () => {
  const source = 'see https://alice:secret-password@example.org/path for details'
  const redacted = redactText(source)
  assert.ok(!redacted.text.includes('alice:secret-password'))
  assert.ok(redacted.text.includes('https://'))
  assert.equal(restoreText(redacted.text, redacted.tokens).text, source)
})

test('assignment-shaped secrets are hidden', () => {
  const source = 'config: api_key = "AbCdEfGhIjKlMnOpQr123" and token=abcdef1234567890'
  const redacted = redactText(source)
  assert.ok(!redacted.text.includes('AbCdEfGhIjKlMnOpQr123'))
  assert.ok(!redacted.text.includes('abcdef1234567890'))
  assert.equal(restoreText(redacted.text, redacted.tokens).text, source)
})

test('restore reports missing placeholders instead of silently losing them', () => {
  const redacted = redactText('mail bob@example.com now')
  const broken = redacted.text.replace(/⟦R\d+⟧/g, '???')
  const restored = restoreText(broken, redacted.tokens)
  assert.equal(restored.ok, false)
  assert.equal(restored.missing.length, 1)
})

test('private key blocks are replaced as one token', () => {
  const source = '-----BEGIN RSA PRIVATE KEY-----\nabcdef\n-----END RSA PRIVATE KEY-----'
  const redacted = redactText(source)
  assert.equal(redacted.tokens.length, 1)
  assert.equal(redacted.tokens[0].name, 'private-key')
  assert.equal(restoreText(redacted.text, redacted.tokens).text, source)
})
