// Writes the files each slice's "Try it" uses into a folder (default: ./try-files).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { suppliers, xlsx } from '../test/files'

const dir = process.argv[2] ?? 'try-files'
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'suppliers.xlsx'), xlsx(suppliers(40)))
console.log(`Wrote ${dir}/suppliers.xlsx (40 suppliers: Name, Code, Rating, Active, Since)`)
