// Spike: does SheetJS give us each cell's held value, number format and shown text,
// for .xlsx and .xls written in code, plus hidden sheets, formulas, errors and CSV text?
import * as XLSX from 'xlsx'

const ws: XLSX.WorkSheet = {}
const put = (ref: string, cell: XLSX.CellObject) => (ws[ref] = cell)
put('A1', { t: 's', v: 'label' })
put('B1', { t: 's', v: 'cell' })
const cases: [string, XLSX.CellObject][] = [
  ['percent 12.5%', { t: 'n', v: 0.125, z: '0.0%' }],
  ['percent 12.50%', { t: 'n', v: 0.125, z: '0.00%' }],
  ['percent 13%', { t: 'n', v: 0.125, z: '0%' }],
  ['rupee', { t: 'n', v: 1234.5, z: '"₹"#,##0.00' }],
  ['rupee locale code', { t: 'n', v: 1234.5, z: '[$₹-4009]#,##0.00' }],
  ['dollar', { t: 'n', v: 50, z: '"$"#,##0.00' }],
  ['number 2dp', { t: 'n', v: 12.345, z: '0.00' }],
  ['zero padded', { t: 'n', v: 42, z: '00000' }],
  ['float noise', { t: 'n', v: 0.1 + 0.2, f: '0.1+0.2' }],
  ['tiny', { t: 'n', v: 1.23e-16 }],
  ['formula with value', { t: 'n', v: 240, f: 'B2*2' }],
  ['formula no value', { t: 'n', f: 'B2*2' } as XLSX.CellObject],
  ['error #N/A', { t: 'e', v: 0x2a }],
  ['bool true', { t: 'b', v: true }],
  // 14 June 2024 09:45:07.250 as an Excel serial
  ['datetime ms', { t: 'n', v: 45457 + (9 * 3600 + 45 * 60 + 7.25) / 86400, z: 'dd/mm/yyyy hh:mm' }],
  ['datetime 9999', { t: 'n', v: 46082 + (9 * 3600 + 14 * 60 + 59.9999) / 86400, z: 'dd/mm/yyyy hh:mm' }],
  ['date', { t: 'n', v: 45457, z: 'dd/mm/yyyy' }],
  ['text 00042', { t: 's', v: '00042' }],
  ['multiline', { t: 's', v: 'Main road\nChennai' }],
]
cases.forEach(([label, cell], i) => {
  put(`A${i + 2}`, { t: 's', v: label })
  put(`B${i + 2}`, cell)
})
ws['!ref'] = `A1:B${cases.length + 1}`

const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['note'], ['note 2']]), 'Read me')
XLSX.utils.book_append_sheet(wb, ws, 'Suppliers')
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 2]]), 'Archive')
wb.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 0 }, { Hidden: 1 }] }

for (const bookType of ['xlsx', 'xls'] as const) {
  const bytes = XLSX.write(wb, { type: 'buffer', bookType, cellStyles: true })
  const back = XLSX.read(bytes, { type: 'buffer', cellNF: true, cellText: true, cellFormula: true, cellDates: false })
  console.log(`\n=== ${bookType} (${bytes.length} bytes) sheets:`, back.SheetNames, 'hidden:', back.Workbook?.Sheets?.map(s => s.Hidden), 'date1904:', back.Workbook?.WBProps?.date1904)
  const s = back.Sheets['Suppliers']
  cases.forEach(([label], i) => {
    const c = s[`B${i + 2}`]
    console.log(label.padEnd(20), JSON.stringify({ t: c?.t, v: c?.v, z: c?.z, w: c?.w, f: c?.f }))
  })
}

// CSV: every value must stay text
const csv = 'Name,Code\nAcme,00042\nB,12.5%\r\nC,"two\nlines"\n'
const cwb = XLSX.read(csv, { type: 'string', raw: true, cellText: false })
const cs = cwb.Sheets[cwb.SheetNames[0]]
console.log('\n=== csv', JSON.stringify(XLSX.utils.sheet_to_json(cs, { header: 1, raw: true })), 'B2 type', cs.B2.t, cs.B2.v)

// Not a spreadsheet: JPEG magic bytes. Does SheetJS refuse, or read it as text?
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 1, 0, 72])
try {
  const j = XLSX.read(jpg, { type: 'array' })
  console.log('\n=== jpg read without error, sheets:', j.SheetNames, 'ref', j.Sheets[j.SheetNames[0]]['!ref'])
} catch (e) {
  console.log('\n=== jpg threw:', (e as Error).message)
}

// Password-protected: encrypt a real xlsx with officecrypto-tool, then read it.
const officeCrypto = (await import('officecrypto-tool')).default
const plain = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
const enc: Buffer = await officeCrypto.encrypt(plain, { password: 'secret' })
console.log('\n=== encrypted xlsx', enc.length, 'bytes, magic', enc.subarray(0, 4).toString('hex'), 'isEncrypted:', officeCrypto.isEncrypted(enc))
try {
  XLSX.read(enc, { type: 'buffer' })
  console.log('encrypted read without error?!')
} catch (e) {
  console.log('encrypted threw:', (e as Error).message)
}
