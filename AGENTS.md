# open-bunq — notes for agents

- Electron + electron-vite. `src/main` (Node: bunq client, keychain, SQLite), `src/preload` (typed bridge), `src/renderer` (React, no Node), `src/shared` (IPC contract).
- The renderer must never gain network or Node access. Add capabilities by extending `src/shared/ipc.ts`, the preload bridge, and a handler in `src/main/ipc.ts`.
- Secrets go through Electron `safeStorage`, never into SQLite or settings.
- Schema changes: edit `src/main/db/schema.ts`, run `pnpm db:generate`, commit the `drizzle/` output.
- UI: shadcn/ui components in `src/renderer/src/components/ui`, AI Elements for chat.
- pnpm only. `pnpm typecheck`, `pnpm lint` and `pnpm test` before committing.
- Tests are vitest, colocated as `*.test.ts` under `src/main`. They run under plain Node with `electron` aliased to `src/main/__tests__/mocks`, against a real migrated SQLite file in a temp dir. Cover pure logic and SQL there, not the UI.
- AI providers live in `src/main/ai/providers.ts` (factory, key, hosts, live model list, chat and categorization model per provider). Only the selected provider's host is on the allow-list; Ollama must be loopback. Add a provider there, then its hosts are allowed automatically. Chat, briefs and categorization all go through `resolveModel(task)`.
- Chat replies are owned by main (`src/main/ai/chat.ts`): it saves the thread before and after streaming and lets a reopened page re-attach. Chat threads use `useThreadChat` (`src/renderer/src/hooks/use-thread-chat.ts`), which owns the `Chat` instance: useChat stops chats it creates on unmount, which would abort the reply in main.
- Settings screens are built from `src/renderer/src/components/settings.tsx` (header, cards, rows). Tabs on the overview and in Settings live in the URL.
- Releases: tag `vX.Y.Z`. macOS is signed with a Developer ID and notarized when the Apple secrets are set (see README, Releasing), ad hoc otherwise.
