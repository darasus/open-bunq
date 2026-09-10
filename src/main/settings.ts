import { eq } from 'drizzle-orm'
import { getDb } from './db'
import { setting } from './db/schema'
import type { SettingKey } from '../shared/ipc'

export function getSetting(key: SettingKey): string | null {
  const row = getDb().select().from(setting).where(eq(setting.key, key)).get()
  return row?.value ?? null
}

export function setSetting(key: SettingKey, value: string): void {
  getDb()
    .insert(setting)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: setting.key, set: { value, updatedAt: new Date() } })
    .run()
}
