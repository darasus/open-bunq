import { getSetting } from './settings'

/**
 * The only hosts the main process may ever contact. Enforced by wrapping the global
 * `fetch`, which is what the bunq client and the AI SDK provider both use, so a bug
 * or a dependency cannot quietly talk to anything else. The renderer is blocked from
 * the network entirely in index.ts.
 */
const BUNQ_HOSTS = new Set(['api.bunq.com', 'public-api.sandbox.bunq.com'])
const AI_HOSTS = new Set(['api.anthropic.com', 'api.openai.com'])
const UPDATE_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

export class BlockedRequestError extends Error {
  constructor(host: string, reason: string) {
    super(`Blocked request to ${host}: ${reason}`)
  }
}

export function assertAllowedUrl(url: string): void {
  const { hostname, protocol } = new URL(url)
  if (protocol !== 'https:') throw new BlockedRequestError(hostname, 'only https is allowed')
  if (BUNQ_HOSTS.has(hostname) || UPDATE_HOSTS.has(hostname)) return
  if (AI_HOSTS.has(hostname)) {
    if (getSetting('ai.localOnly') === 'true')
      throw new BlockedRequestError(hostname, 'local-only mode is on')
    return
  }
  throw new BlockedRequestError(hostname, 'host is not on the allow-list')
}

export const ALLOWED_HOSTS = [...BUNQ_HOSTS, ...AI_HOSTS, ...UPDATE_HOSTS]

/** Installs the allow-list on the global fetch. Call once at startup before anything else. */
export function lockDownMainNetwork(): void {
  const original = globalThis.fetch
  // Async so a blocked host rejects the returned promise instead of throwing synchronously,
  // which is what every caller of fetch expects.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    assertAllowedUrl(url)
    return original(input, init)
  }) as typeof fetch
}
