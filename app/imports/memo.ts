/**
 * Memoise a computation in a per-upload map, keyed by the inputs that
 * produced it [R10].
 */
export function memo<T>(owner: { memo: Map<string, unknown> }, key: string, compute: () => T): T {
  if (owner.memo.has(key)) return owner.memo.get(key) as T
  const value = compute()
  owner.memo.set(key, value)
  return value
}
