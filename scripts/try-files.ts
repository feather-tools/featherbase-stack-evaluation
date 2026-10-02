// Writes the files each slice's "Try it" uses into a folder (default: ./try-files).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { everyType, suppliers, xlsx } from '../test/files'

const dir = process.argv[2] ?? 'try-files'
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'suppliers.xlsx'), xlsx(suppliers(40)))
writeFileSync(join(dir, 'every-type.xlsx'), xlsx(everyType()))
console.log(`Wrote ${dir}/suppliers.xlsx (slice 1) and ${dir}/every-type.xlsx (slice 2)`)
