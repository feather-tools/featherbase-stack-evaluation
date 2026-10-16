/**
 * The new table's name, from the file: without its extension, dashes and
 * underscores as spaces, trailing years and numbers dropped, a capital first
 * letter ("suppliers-2026.xlsx" is "Suppliers").
 */
export function tableNameFromFile(fileName: string): string {
  let name = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
  name = name
    .replace(/(\s+\d+)+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!name) name = 'Imported table'
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Column names match ignoring letter case and spaces ("supplier name" is "Supplier Name"). */
export const columnKey = (name: string) => name.toLowerCase().replace(/\s+/g, '')
