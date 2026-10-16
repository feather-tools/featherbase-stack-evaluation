// [technical] Plan speed on 50,000 x 20 cells (design.md §4). Opt-in: FB_MEASURE=1 bun test test/technical/plan-speed.test.ts
import { test } from 'bun:test'
import { harness, moduleNamed, person, waitForImport } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'

test.if(Bun.env.FB_MEASURE === '1')('[technical] plan speed on 50,000 x 20 cells', async () => {
  const siraj = await person('Siraj')
  const m = await moduleNamed('Purchasing', [siraj])
  const header = ['Code', 'Name', 'City', 'Email', 'Phone', 'Price', 'Qty', 'Joined', 'Active', 'Rating', 'Notes', 'GST', 'Pin', 'Region', 'Contact', 'Discount', 'Weight', 'Colour', 'Size', 'Website']
  const rows = [header, ...Array.from({ length: 50_000 }, (_, i) => [`C-${i + 1}`, `Item ${i + 1}`, ['Chennai', 'Madurai', 'Coimbatore'][i % 3], `p${i}@x.in`, `+91 98${String(40000000 + i).slice(0, 8)}`, 100 + (i % 500), i % 70, 45000 + (i % 900), i % 2 === 0 ? 'Yes' : 'No', (i % 5) + 1, `note ${i}`, `33AAAAA${String(i).padStart(4, '0')}A1Z5`, 600000 + (i % 999), ['North', 'South'][i % 2], `Person ${i % 300}`, `${i % 30}%`, (i % 100) / 10, ['Red', 'Blue', 'Green'][i % 3], ['S', 'M', 'L'][i % 3], `https://x${i}.in`])]
  const choices = { startedFromModuleId: m.id, destination: { kind: 'new' as const, name: 'Big' } }
  let t = performance.now()
  const { fileId } = await planFor(siraj, 'big.xlsx', xlsx(rows), choices)
  console.log('upload+first plan', Math.round(performance.now() - t))
  for (const [label, extra] of [['warm', {}], ['warm2', {}], ['rename', { columns: { '2': { name: 'Title' } } }], ['type', { columns: { '7': { type: 'text' } } }]] as const) {
    t = performance.now()
    const { error } = await siraj.api.api.imports.plan.post({ fileId, ...choices, ...extra } as never)
    if (error) throw new Error(JSON.stringify(error.value))
    console.log(label, Math.round(performance.now() - t))
  }
  // the import itself: the first batch is written inside the locked transaction (phase B)
  const s = await harness()
  let firstBatch = 0
  s.faults.afterBatch = async () => { firstBatch ||= performance.now() }
  try {
    const { data: plan } = await siraj.api.api.imports.plan.post({ fileId, ...choices })
    t = performance.now()
    const { data } = await siraj.api.api.imports.post({ choices: { fileId, ...choices }, previewed: plan!.stamp })
    const line = await waitForImport(siraj, data!.importId, 240_000)
    const end = performance.now()
    console.log('import', line.summary, 'total', Math.round(end - t), 'from first batch to done', Math.round(end - firstBatch))
  } finally {
    s.faults.afterBatch = undefined
  }
}, 600_000)
