/** bunq sends amounts as decimal strings like "-12.30". Store integer cents; never floats. */
export function toCents(value: string): number {
  const negative = value.trim().startsWith('-')
  const [whole, fraction = ''] = value.replace('-', '').trim().split('.')
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  if (!Number.isFinite(cents)) throw new Error(`Cannot parse amount "${value}"`)
  return negative ? -cents : cents
}

/** bunq timestamps look like "2025-07-21 09:16:50.008916" and are UTC. */
export function parseBunqTimestamp(value: string): number {
  const ms = Date.parse(value.replace(' ', 'T') + 'Z')
  if (Number.isNaN(ms)) throw new Error(`Cannot parse timestamp "${value}"`)
  return ms
}
