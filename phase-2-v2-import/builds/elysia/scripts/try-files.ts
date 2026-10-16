// Writes the files each slice's "Try it" uses into a folder (default: ./try-files).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { everyType, messySuppliers, newProducts, priceList, suppliers, suppliersToFix, workbook, xlsx } from '../test/files'

const dir = process.argv[2] ?? 'try-files'
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'suppliers.xlsx'), xlsx(suppliers(40)))
writeFileSync(join(dir, 'every-type.xlsx'), xlsx(everyType()))
writeFileSync(join(dir, 'messy-suppliers.xlsx'), workbook(messySuppliers()))
writeFileSync(join(dir, 'suppliers-to-fix.xlsx'), xlsx(suppliersToFix()))
writeFileSync(join(dir, 'price-list.xlsx'), xlsx(priceList()))
writeFileSync(join(dir, 'new-products.xlsx'), xlsx(newProducts()))
const many = (n: number) => [['Code', 'Name', 'Qty'], ...Array.from({ length: n }, (_, i) => [`K-${i + 1}`, `Item ${i + 1}`, i % 50])]
writeFileSync(join(dir, 'ten-thousand.xlsx'), xlsx(many(10_000)))
writeFileSync(join(dir, 'fifty-thousand.xlsx'), xlsx(many(50_000)))
console.log(`Wrote ${dir}/suppliers.xlsx (slice 1), every-type.xlsx (slice 2), messy-suppliers.xlsx (slice 3), suppliers-to-fix.xlsx (slice 4), price-list.xlsx and new-products.xlsx (slice 5), ten-thousand.xlsx and fifty-thousand.xlsx (slice 7)`)
