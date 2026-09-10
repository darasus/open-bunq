import type { OpenBunqApi } from '../shared/ipc'

declare global {
  interface Window {
    openbunq: OpenBunqApi
  }
}

export {}
