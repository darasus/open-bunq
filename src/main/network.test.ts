import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  allowedHosts,
  assertAllowedUrl,
  BlockedRequestError,
  isUpdateUrl,
  lockDownMainNetwork
} from './network'
import { setSetting } from './settings'
import { resetDb, teardownDb } from './__tests__/helpers'

beforeEach(() => resetDb())
afterAll(() => teardownDb())

describe('assertAllowedUrl', () => {
  it('allows bunq, the selected AI provider and GitHub releases over https', () => {
    for (const url of [
      'https://api.bunq.com/v1/user',
      'https://public-api.sandbox.bunq.com/v1/installation',
      'https://api.openai.com/v1/responses',
      'https://github.com/darasus/open-bunq/releases/latest',
      'https://api.github.com/repos/darasus/open-bunq/releases',
      'https://objects.githubusercontent.com/x',
      'https://release-assets.githubusercontent.com/x'
    ]) {
      expect(() => assertAllowedUrl(url)).not.toThrow()
    }
  })

  it('blocks every other host', () => {
    expect(() => assertAllowedUrl('https://example.com/')).toThrow(BlockedRequestError)
    expect(() => assertAllowedUrl('https://evil.api.bunq.com.attacker.net/')).toThrow(
      /not on the allow-list/
    )
    expect(() => assertAllowedUrl('https://api.openai.com.attacker.net/v1/responses')).toThrow(
      BlockedRequestError
    )
  })

  it('reaches only the selected AI provider', () => {
    expect(() => assertAllowedUrl('https://api.anthropic.com/v1/messages')).toThrow(
      /not the selected AI provider/
    )
    setSetting('ai.provider', 'anthropic')
    expect(() => assertAllowedUrl('https://api.anthropic.com/v1/messages')).not.toThrow()
    expect(() => assertAllowedUrl('https://api.openai.com/v1/responses')).toThrow(
      /not the selected AI provider/
    )
  })

  it('allows only this repository on GitHub, not the rest of it', () => {
    for (const url of [
      'https://github.com/someone/else/releases/latest',
      'https://github.com/darasus/open-bunq-evil/releases',
      'https://gist.github.com/x',
      'https://api.github.com/gists',
      'https://api.github.com/repos/someone/else/releases'
    ]) {
      expect(() => assertAllowedUrl(url)).toThrow(/not on the allow-list/)
    }
  })

  it('blocks plain http even for allowed hosts', () => {
    expect(() => assertAllowedUrl('http://api.bunq.com/v1/user')).toThrow(/only https/)
  })

  it('blocks the AI host in local-only mode but keeps bunq reachable', () => {
    setSetting('ai.localOnly', 'true')
    expect(() => assertAllowedUrl('https://api.openai.com/v1/responses')).toThrow(/local-only mode/)
    expect(() => assertAllowedUrl('https://api.bunq.com/v1/user')).not.toThrow()
  })

  it('reaches a loopback Ollama only while it is selected, also in local-only mode', () => {
    expect(() => assertAllowedUrl('http://localhost:11434/api/tags')).toThrow(BlockedRequestError)
    setSetting('ai.provider', 'ollama')
    setSetting('ai.localOnly', 'true')
    expect(() => assertAllowedUrl('http://localhost:11434/api/tags')).not.toThrow()
    expect(() => assertAllowedUrl('http://localhost:8080/')).toThrow(BlockedRequestError)
    expect(allowedHosts()).toContain('http://localhost:11434')
  })
})

describe('isUpdateUrl', () => {
  it('matches release URLs only, and never bunq or AI hosts', () => {
    expect(isUpdateUrl('https://github.com/darasus/open-bunq/releases/latest')).toBe(true)
    expect(isUpdateUrl('https://release-assets.githubusercontent.com/x')).toBe(true)
    expect(isUpdateUrl('http://github.com/darasus/open-bunq/releases/latest')).toBe(false)
    expect(isUpdateUrl('https://api.bunq.com/v1/user')).toBe(false)
    expect(isUpdateUrl('https://api.openai.com/v1/responses')).toBe(false)
  })
})

describe('lockDownMainNetwork', () => {
  it('wraps global fetch so blocked hosts never reach the network', async () => {
    const original = globalThis.fetch
    const spy = vi.fn(async () => new Response('ok'))
    globalThis.fetch = spy as unknown as typeof fetch
    try {
      lockDownMainNetwork()
      await expect(fetch('https://example.com/')).rejects.toThrow(BlockedRequestError)
      await expect(fetch(new URL('https://example.com/'))).rejects.toThrow(BlockedRequestError)
      await expect(fetch(new Request('https://example.com/'))).rejects.toThrow(BlockedRequestError)
      expect(spy).not.toHaveBeenCalled()

      await fetch('https://api.bunq.com/v1/user')
      expect(spy).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = original
    }
  })
})
