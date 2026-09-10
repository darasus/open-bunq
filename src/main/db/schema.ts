import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

/** Small key/value store for non-secret app settings. Secrets live in the OS keychain. */
export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
})
