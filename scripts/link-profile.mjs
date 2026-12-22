/**
 * Local dev installer: link this checkout into one DSH profile.
 *
 * Mirrors the install contract the handoff document describes:
 *   1. `dependencies["dsh-bilingual-plus"] = "link:<this checkout>"`
 *   2. append `dsh-bilingual-plus` to `dsh.profile.bundles` (never replace a row)
 *   3. create `<profile>/node_modules/dsh-bilingual-plus` as a junction
 *
 * Usage (from the checkout root):
 *   node scripts/link-profile.mjs --profile <name> [--dry-run]
 *   node scripts/link-profile.mjs --profile <name> --unlink
 *
 * The profile must already exist. This script never installs packages and never
 * touches another plugin's `node_modules` entry.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE = 'dsh-bilingual-plus'
const here = dirname(fileURLToPath(import.meta.url))
const checkout = resolve(here, '..')

function usage(message) {
  if (message) console.error(`error: ${message}`)
  console.error('usage: node scripts/link-profile.mjs --profile <name> [--dry-run] [--unlink]')
  process.exit(2)
}

const args = process.argv.slice(2)
const flag = name => args.includes(name)
const value = name => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

const profileName = value('--profile')
if (profileName === undefined || profileName.startsWith('--')) usage('--profile <name> is required')
const dryRun = flag('--dry-run')
const unlink = flag('--unlink')

const home = process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '', '.dsh')
const profileDir = join(home, 'profiles', profileName)
if (!existsSync(join(profileDir, 'package.json'))) {
  usage(`profile ${profileName} does not exist at ${profileDir}`)
}

const manifestPath = join(profileDir, 'package.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
manifest.dependencies ??= {}
manifest.dsh ??= {}
manifest.dsh.profile ??= {}
manifest.dsh.profile.bundles ??= []

const linkTarget = join(profileDir, 'node_modules', PACKAGE)
const steps = []

if (unlink) {
  delete manifest.dependencies[PACKAGE]
  manifest.dsh.profile.bundles = manifest.dsh.profile.bundles.filter(name => name !== PACKAGE)
  if (existsSync(linkTarget)) steps.push(`remove junction ${linkTarget}`)
} else {
  manifest.dependencies[PACKAGE] = `link:${checkout.replaceAll('\\', '/')}`
  if (!manifest.dsh.profile.bundles.includes(PACKAGE)) manifest.dsh.profile.bundles.push(PACKAGE)
  mkdirSync(join(profileDir, 'node_modules'), { recursive: true })
  if (existsSync(linkTarget)) {
    steps.push(`junction already present ${linkTarget}`)
  } else {
    steps.push(`create junction ${linkTarget} -> ${checkout}`)
  }
}

steps.unshift(`write ${manifestPath} (dependencies.${PACKAGE}, bundles)`)
console.log(`profile: ${profileDir}`)
console.log(`checkout: ${checkout}`)
for (const step of steps) console.log(` - ${step}`)

if (dryRun) {
  console.log('dry run: nothing written')
  process.exit(0)
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

if (unlink) {
  if (existsSync(linkTarget)) rmSync(linkTarget, { force: true, recursive: false })
} else if (!existsSync(linkTarget)) {
  symlinkSync(checkout, linkTarget, 'junction')
}

// A junction to a directory that is already a symlink would loop; report rather than guess.
if (!dryRun && !unlink && existsSync(linkTarget)) {
  const stat = lstatSync(linkTarget)
  console.log(`junction present: ${stat.isSymbolicLink() ? 'yes' : 'no (plain directory — remove it manually if stale)'}`)
}
console.log('restart DSH completely (the running app owns the profile) before the plugin can load.')
