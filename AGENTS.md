# open-bunq — notes for agents

- Electron + electron-vite. `src/main` (Node: bunq client, keychain, SQLite), `src/preload` (typed bridge), `src/renderer` (React, no Node), `src/shared` (IPC contract).
- The renderer must never gain network or Node access. Add capabilities by extending `src/shared/ipc.ts`, the preload bridge, and a handler in `src/main/ipc.ts`.
- Secrets go through Electron `safeStorage`, never into SQLite or settings.
- Schema changes: edit `src/main/db/schema.ts`, run `pnpm db:generate`, commit the `drizzle/` output.
- UI: shadcn/ui components in `src/renderer/src/components/ui`, AI Elements for chat.
- pnpm only. `pnpm typecheck`, `pnpm lint`, `pnpm format` and `pnpm test` before committing.
- Tests are vitest, colocated as `*.test.ts` under `src/main`. They run under plain Node with `electron` aliased to `src/main/__tests__/mocks`, against a real migrated SQLite file in a temp dir. Mock `fetch` for the bunq client and the AI providers; cover pure logic and SQL there, not the UI.
- The chat round trip (renderer `useChat` + IPC transport + main `ai/chat.ts`) has an integration test in `src/renderer/src/__tests__/chat-roundtrip.test.tsx`, run under happy-dom and StrictMode with a scripted model. Keep it passing when touching chat streaming: StrictMode double-runs effects, which is how the resume bug showed up.
- AI providers live in `src/main/ai/providers.ts` (factory, key, hosts, live model list, defaults per task). Only the selected provider's host is on the allow-list; Ollama must be loopback. Add a provider there, then its hosts are allowed automatically. `resolveModel(task)` is the one place that decides whether chat, briefs or categorization may run.
- Chat threads use `useThreadChat` (`src/renderer/src/hooks/use-thread-chat.ts`), which owns the `Chat` instance: useChat stops chats it creates on unmount, which would abort the reply in main. Main saves chats; the renderer never writes them.
- Links: `src/main/links.ts`. Clicked links open only over https; the app's own buttons open only the hosts listed there.
