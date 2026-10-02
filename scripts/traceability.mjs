/**
 * Traceability, both directions (CONVENTIONS.md §5): every scenario in the
 * change's specs, whether a test is named after it, and every test title
 * that names no scenario. Usage: npm run trace
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else out.push(path)
  }
  return out
}

const scenarios = []
for (const file of walk(join(root, 'openspec/changes/import-excel-or-csv/specs'))) {
  if (!file.endsWith('spec.md')) continue
  let requirement = ''
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const req = line.match(/^### Requirement: (.+)$/)
    if (req) requirement = req[1].trim()
    const sc = line.match(/^#### Scenario: (.+)$/)
    if (sc)
      scenarios.push({
        feature: relative(join(root, 'openspec/changes/import-excel-or-csv/specs'), file).replace(
          '/spec.md',
          ''
        ),
        requirement,
        name: sc[1].trim(),
      })
  }
}

const tests = []
for (const file of walk(join(root, 'tests'))) {
  if (!file.endsWith('.spec.ts')) continue
  const text = readFileSync(file, 'utf8')
  for (const m of text.matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)) {
    tests.push({ file: relative(root, file), name: m[2].replace(/\\(['"`])/g, '$1') })
  }
}

const names = new Set(tests.map((t) => t.name))
const scenarioNames = new Set(scenarios.map((s) => s.name))
const covered = scenarios.filter((s) => names.has(s.name))
const missing = scenarios.filter((s) => !names.has(s.name))
const extra = tests.filter((t) => !scenarioNames.has(t.name))

console.log(`Scenarios with a test: ${covered.length} of ${scenarios.length}`)
for (const s of covered) {
  const files = [...new Set(tests.filter((t) => t.name === s.name).map((t) => t.file))]
  console.log(`  ✔ ${s.feature} › ${s.requirement} › ${s.name}  (${files.join(', ')})`)
}
console.log(`\nScenarios without a test yet: ${missing.length}`)
for (const s of missing) console.log(`  · ${s.feature} › ${s.requirement} › ${s.name}`)
console.log(`\nTests that name no scenario: ${extra.length}`)
for (const t of extra) console.log(`  ? ${t.name}  (${t.file})`)
