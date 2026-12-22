/**
 * 把纯函数模块内联进浏览器 bundle。
 *
 * 浏览器半必须是一个自包含的 `__ModuleLoader__` 模块（模块表不提供包内子路径 import），
 * 而切分/选择逻辑又需要能在 Node 里单测——所以源码分成 `src/units.mjs`、`src/plan.mjs`（可测）
 * + `src/client.src.js`（模板），这里做一次纯文本内联，产物是 `client.js`。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const marker = '/* __UNITS_MODULE__ */'

function stripExports(source) {
  return source
    .replace(/^export (?=(?:function|const|let|class)\b)/gm, '')
    .replace(/^import\s+[^\n]+\n/gm, '')
    .trim()
    .replace(/^/gm, '    ')
}

const unitsSource = readFileSync(join(root, 'src/units.mjs'), 'utf8')
const planSource = readFileSync(join(root, 'src/plan.mjs'), 'utf8')
const template = readFileSync(join(root, 'src/client.src.js'), 'utf8')

if (!template.includes(marker)) {
  console.error(`build: template is missing the ${marker} marker`)
  process.exit(1)
}

const inlined = stripExports(unitsSource) + '\n\n' + stripExports(planSource)
const output = template.replace(marker, () => inlined)
writeFileSync(join(root, 'client.js'), output, 'utf8')
console.log(`build: client.js written (${output.length} chars, inlined units ${unitsSource.length} + plan ${planSource.length})`)
