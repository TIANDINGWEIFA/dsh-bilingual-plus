/**
 * Release self-test: build the browser bundle, run the manifest check, then run
 * every unit test. Fails on the first stage that fails.
 *
 *   node scripts/selftest.mjs
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const steps = [
  ['build', ['scripts/build.mjs']],
  ['manifest check', ['scripts/check.mjs']],
  ['unit tests', [
    '--test',
    'test/units.test.mjs', 'test/conflicts.test.mjs', 'test/redact.test.mjs', 'test/chain.test.mjs', 'test/plan.test.mjs',
    'test/languages.test.mjs',
  ]],
]

for (const [label, args] of steps) {
  console.log(`\n== ${label} ==`)
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) {
    console.error(`selftest: ${label} failed (exit ${result.status})`)
    process.exit(result.status ?? 1)
  }
}
console.log('\nselftest: all stages passed')
