/**
 * Helpers for driving the import wizard in a browser test.
 */
import type { Page } from 'playwright'

export async function uploadFile(page: Page, fileName: string, contents: Buffer) {
  await page.getByLabel('Choose a file').setInputFiles({
    name: fileName,
    mimeType: 'application/octet-stream',
    buffer: contents,
  })
}

/** 40 suppliers: Supplier name, Code, City, Rating, Active, Since, all clean. */
export function supplierRows(count = 40) {
  const cities = ['Chennai', 'Mumbai', 'Pune', 'Delhi', 'Kochi', 'Madurai']
  return Array.from({ length: count }, (_, i) => ({
    name: `Supplier ${String(i + 1).padStart(2, '0')}`,
    code: `SUP-${String(i + 1).padStart(3, '0')}`,
    city: cities[i % cities.length],
    rating: (i % 5) + 1,
    active: i % 3 === 0 ? 'No' : 'Yes',
    since: { year: 2018 + (i % 7), month: (i % 12) + 1, day: (i % 27) + 1 },
  }))
}
