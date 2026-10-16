// Traceability (CONVENTIONS.md §5): every scenario has a test named after it, and every test
// names its scenario. Runs `bun test` with Bun's JUnit reporter to get the real nested names.
// A test counts as naming a scenario when its own name, or an enclosing describe, is a scenario.
// Tests marked "[technical]" are technical checks with no scenario, listed separately.
// Usage: bun run trace            (fails on tests that name no scenario)
//        bun run trace --all      (also fails on scenarios with no test yet)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SPECS = 'openspec/changes/import-excel-or-csv/specs'
type Scenario = { feature: string; requirement: string; name: string }

const scenarios: Scenario[] = []
for (const area of readdirSync(SPECS)) for (const feature of readdirSync(join(SPECS, area))) {
  let requirement = ''
  for (const line of readFileSync(join(SPECS, area, feature, 'spec.md'), 'utf8').split('\n')) {
    const r = line.match(/^### Requirement: (.+)$/)
    if (r) requirement = r[1].trim()
    const s = line.match(/^#### Scenario: (.+)$/)
    if (s) scenarios.push({ feature: `${area}/${feature}`, requirement, name: s[1].trim() })
  }
}

const out = `${Bun.env.TMPDIR ?? '/tmp'}/fb-trace-${process.pid}.xml`
const run = Bun.spawnSync(['bun', 'test', '--reporter=junit', `--reporter-outfile=${out}`], { stdout: 'ignore', stderr: 'ignore' })
const xml = readFileSync(out, 'utf8')

// Each testcase's path: the names of its enclosing testsuites (files, then describes), then itself.
type Case = { path: string[]; file: string }
const cases: Case[] = []
const stack: string[] = []
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
for (const m of xml.matchAll(/<(\/?)(testsuite|testcase)\b([^>]*?)(\/?)>/g)) {
  const [, closing, tag, attrs, selfClosing] = m
  const name = unescape(attrs.match(/\bname="([^"]*)"/)?.[1] ?? '')
  if (tag === 'testsuite') {
    if (closing) stack.pop()
    else if (!selfClosing) stack.push(name)
  } else if (!closing) {
    cases.push({ path: [...stack.slice(1), name], file: stack[1] ?? '' })
  }
}

const names = new Set(scenarios.map((s) => s.name))
const covered = new Set<string>()
const orphans: string[] = []
const technical: string[] = []
for (const c of cases) {
  const hits = c.path.filter((p) => names.has(p))
  if (hits.length) hits.forEach((h) => covered.add(h))
  else if (c.path.some((p) => p.startsWith('[technical]'))) technical.push(c.path.join(' > '))
  else orphans.push(`${c.file}: ${c.path.slice(1).join(' > ')}`)
}

// Scenarios that describe another kind of build, with the reason this one has no test for them
const NOT_APPLICABLE: Record<string, string> = {
  "An .xls file, where .xls isn't read": 'this build reads .xls with SheetJS (V9 revised); "An .xls file, where .xls is read" is tested instead',
}
const notApplicable = scenarios.filter((s) => NOT_APPLICABLE[s.name] && !covered.has(s.name))
const missing = scenarios.filter((s) => !covered.has(s.name) && !NOT_APPLICABLE[s.name])
console.log(`Scenarios: ${scenarios.length}; with a test: ${covered.size}; not applicable to this build: ${notApplicable.length}; without: ${missing.length}.`)
for (const s of notApplicable) console.log(`  not applicable: ${s.name} (${NOT_APPLICABLE[s.name]})`)
console.log(`Tests: ${cases.length} (${technical.length} technical, ${orphans.length} naming no scenario). bun test exit code ${run.exitCode}.`)
if (orphans.length) console.log(`\nTests that name no scenario:\n  ${orphans.join('\n  ')}`)
if (Bun.argv.includes('--verbose') || Bun.argv.includes('--all')) {
  let last = ''
  console.log('\nScenarios without a test:')
  for (const s of missing) {
    const head = `${s.feature} › ${s.requirement}`
    if (head !== last) console.log(`  ${head}`)
    last = head
    console.log(`    - ${s.name}`)
  }
}
const fail = orphans.length > 0 || run.exitCode !== 0 || (Bun.argv.includes('--all') && missing.length > 0)
process.exit(fail ? 1 : 0)
