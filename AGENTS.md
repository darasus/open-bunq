# open-bunq — notes for agents

- Electron + electron-vite. `src/main` (Node: bunq client, keychain, SQLite), `src/preload` (typed bridge), `src/renderer` (React, no Node), `src/shared` (IPC contract).
- The renderer must never gain network or Node access. Add capabilities by extending `src/shared/ipc.ts`, the preload bridge, and a handler in `src/main/ipc.ts`.
- Secrets go through Electron `safeStorage`, never into SQLite or settings.
- Schema changes: edit `src/main/db/schema.ts`, run `pnpm db:generate`, commit the `drizzle/` output.
- UI: shadcn/ui components in `src/renderer/src/components/ui`, AI Elements for chat.
- pnpm only. `pnpm typecheck` before committing.
