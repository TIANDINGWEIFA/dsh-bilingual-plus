/**
 * Manifest self-check: run before every profile link.
 *
 * Verifies the files a bundle install needs, that locale files parse, that the
 * icon is a plausible SVG under the 256 KiB limit, and that the two runtime
 * halves declare the exports the manifest promises. It does not start DSH.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const notes = []

function readJson(relative) {
  const path = join(root, relative)
  if (!existsSync(path)) {
    problems.push(`missing ${relative}`)
    return undefined
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    problems.push(`${relative} is not valid JSON: ${error.message}`)
    return undefined
  }
}

const pkg = readJson('package.json')
if (pkg !== undefined) {
  if (pkg.name !== 'dsh-bilingual-plus') problems.push(`package.json name is ${JSON.stringify(pkg.name)}`)
  if (typeof pkg.version !== 'string' || pkg.version.length === 0) problems.push('package.json has no version')
  if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') problems.push('dsh.bundle.patch must be ./cordis.patch.yml')
  if (pkg.dsh?.client?.platform !== 'web') problems.push('dsh.client.platform must be web')
  if (!Array.isArray(pkg.dsh?.client?.inject)) problems.push('dsh.client.inject must be an array')
  for (const key of ['.', './client']) {
    if (pkg.exports?.[key] === undefined) problems.push(`exports["${key}"] is missing`)
  }
  for (const relative of pkg.files ?? []) {
    if (relative.includes('*')) continue
    if (!existsSync(join(root, relative))) problems.push(`files entry does not exist: ${relative}`)
  }
}

for (const relative of ['index.js', 'client.js', 'cordis.patch.yml', 'LICENSE', 'README.md', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'docs/DETAIL.md']) {
  if (!existsSync(join(root, relative))) problems.push(`missing ${relative}`)
}

for (const relative of ['locale/en.json', 'locale/zh.json']) {
  const locale = readJson(relative)
  if (locale !== undefined) {
    if (typeof locale.meta?.title !== 'string') problems.push(`${relative}: meta.title is missing`)
    if (typeof locale.meta?.description !== 'string') problems.push(`${relative}: meta.description is missing`)
  }
}

// localized detail documents and their feature image must exist
for (const relative of ['locale/en.json', 'locale/zh.json']) {
  const locale = readJson(relative)
  if (locale !== undefined && typeof locale.meta?.detail === 'string') {
    const detailPath = join(root, locale.meta.detail)
    if (!existsSync(detailPath)) {
      problems.push(`${relative}: meta.detail file does not exist: ${locale.meta.detail}`)
    } else {
      const doc = readFileSync(detailPath, 'utf8')
      const image = /!\[[^\]]*\]\(([^)]+)\)/.exec(doc)
      if (image !== null && !existsSync(join(root, 'docs', image[1]))) {
        problems.push(`${locale.meta.detail}: preview image missing: ${image[1]}`)
      }
    }
  }
}
if (existsSync(join(root, 'icon.svg'))) {
  const bytes = statSync(join(root, 'icon.svg')).size
  if (bytes > 256 * 1024) problems.push(`icon.svg is ${bytes} bytes (limit 262144)`)
  const svg = readFileSync(join(root, 'icon.svg'), 'utf8')
  if (!svg.includes('<svg') || !svg.includes('viewBox')) problems.push('icon.svg lacks an <svg> with viewBox')
}

if (existsSync(join(root, 'client.js'))) {
  const client = readFileSync(join(root, 'client.js'), 'utf8')
  if (!client.includes('__ModuleLoader__.load')) problems.push('client.js does not call __ModuleLoader__.load')
  if (!client.includes("id: 'dsh-bilingual-plus'")) problems.push('client.js factory id does not match the package name')
  // client.js is generated: the marker must be gone and the inlined splitter present.
  if (client.includes('__UNITS_MODULE__')) problems.push('client.js still contains the __UNITS_MODULE__ marker; run scripts/build.mjs')
  if (!client.includes('function segmentsOf')) problems.push('client.js is missing the inlined unit splitter; run scripts/build.mjs')
  if (!client.includes('BilingualAssistantNode')) problems.push('client.js is missing the assistant-step renderer')
}

if (existsSync(join(root, 'index.js'))) {
  const host = readFileSync(join(root, 'index.js'), 'utf8')
  if (!/export function apply\s*\(/.test(host)) problems.push('index.js does not export apply(ctx, config)')
}

if (problems.length === 0) {
  notes.push('manifest, locales, icon and both runtime halves look installable')
}
for (const note of notes) console.log(`ok   ${note}`)
for (const problem of problems) console.error(`fail ${problem}`)
if (problems.length > 0) process.exit(1)
