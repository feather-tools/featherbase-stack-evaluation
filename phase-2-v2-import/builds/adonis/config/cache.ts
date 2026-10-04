import { defineConfig, store, drivers } from '@adonisjs/cache'

/**
 * One memory-only store for parsed uploads and their column analysis.
 * Entries are live objects (serialize: false), capped by count; each entry
 * is set with a 15-minute TTL by the importer. A miss only means re-parsing.
 */
const cacheConfig = defineConfig({
  default: 'parsedUploads',
  stores: {
    parsedUploads: store().useL1Layer(drivers.memory({ maxItems: 3, serialize: false })),
  },
})

export default cacheConfig

declare module '@adonisjs/cache/types' {
  interface CacheStores extends InferStores<typeof cacheConfig> {}
}
