const currencyFormatters = new Map<string, Intl.NumberFormat>()

export function formatMoney(cents: number, currency = 'EUR'): string {
  let formatter = currencyFormatters.get(currency)
  if (!formatter) {
    formatter = new Intl.NumberFormat('nl-NL', { style: 'currency', currency })
    currencyFormatters.set(currency, formatter)
  }
  return formatter.format(cents / 100)
}

const dateFormatter = new Intl.DateTimeFormat('nl-NL', {
  day: '2-digit',
  month: 'short',
  year: 'numeric'
})
const dateTimeFormatter = new Intl.DateTimeFormat('nl-NL', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit'
})

export function formatDate(ms: number): string {
  return dateFormatter.format(ms)
}

export function formatDateTime(ms: number): string {
  return dateTimeFormatter.format(ms)
}

export function formatIban(iban: string | null): string {
  if (!iban) return ''
  return iban.replace(/(.{4})/g, '$1 ').trim()
}

/** Strip Electron's "Error invoking remote method 'x': Error: " prefix from IPC errors. */
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
