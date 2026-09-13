# open-bunq

A privacy-first personal finance cockpit for [bunq](https://www.bunq.com), shipped as a desktop app for macOS and Windows.

**There is no open-bunq server.** Your bunq API key and signing key live in your operating system's keychain. Your accounts and transactions live in a SQLite file on your disk. The app talks to exactly two things: bunq, and the AI provider you configure with your own key.

## What it does

- **Overview:** balances across all accounts, personal/business labels, month-over-month comparison, six-month cashflow, spending by category, recurring payments, and rule-based insights.
- **Chat:** an AI analyst with tools that run locally over your data. Every tool call shows you exactly what the model received. Bring your own Anthropic key.
- **Categories:** keyword rules first, then an optional AI pass over counterparty _names only_, and your own edits always win.

## Trust model

| Data                                         | Where                                     | Leaves this computer?                               |
| -------------------------------------------- | ----------------------------------------- | --------------------------------------------------- |
| bunq API key, RSA signing key, session token | OS keychain via Electron `safeStorage`    | Only to bunq                                        |
| Anthropic API key                            | OS keychain                               | Only to Anthropic                                   |
| Accounts, transactions, chat history         | Local SQLite                              | Never                                               |
| Data the AI sees                             | Shown per question under "Sent to the AI" | Only that tool result, to your own provider account |

Enforced in code, not just claimed:

- `src/main/network.ts` wraps the global `fetch` in the main process with an allow-list: `api.bunq.com`, `public-api.sandbox.bunq.com`, `api.anthropic.com`, and GitHub Releases for updates. Anything else throws before a connection is made. Local-only mode blocks the Anthropic host too.
- The renderer window is sandboxed with `contextIsolation` and no Node, and its session is blocked from the network entirely. It can only call the typed IPC surface in `src/shared/ipc.ts`.
- The SQL tool the model can use runs on a separate read-only connection with `query_only` set, SELECT-only checks and a row cap.
- "Wipe everything" deletes the database, every secret and all chats, then restarts the app.

Honest limits: bunq requires wildcard IP permissions for a laptop that roams, so the API key works from any IP. Sync only happens while the app is open. The AI categorisation pass sends counterparty names to the model unless local-only mode is on.

## Getting started

1. Download the latest release for your platform from [Releases](https://github.com/darasus/open-bunq/releases/latest). Unsigned builds need right-click, Open on macOS.
2. In the bunq app: Profile, Security & Preferences, Developers, API keys. Create a key.
3. In open-bunq: Settings, Connect bunq, paste the key. The first sync backfills your full history at about two requests per second.
4. Optional: add an Anthropic API key under AI chat to enable the chat and AI categorisation.

Try it without your real account: pick Sandbox in Settings, click Create sandbox key, then Add €500 test money.

## Development

```bash
pnpm install
pnpm dev
```

```bash
pnpm typecheck
pnpm test             # vitest over the main-process logic, with a throwaway SQLite file
pnpm db:generate      # after editing src/main/db/schema.ts
pnpm build:mac        # unsigned local build into release/
```

In development only, the main process falls back to `ANTHROPIC_API_KEY` from the shell if no key is stored, so the chat can be exercised without pasting one. Packaged builds never read the environment.

## Layout

- `src/main` runs in Node: bunq client, keychain, SQLite, sync, analysis, AI tools and chat streaming.
- `src/preload` exposes the typed bridge as `window.openbunq`.
- `src/renderer` is React, shadcn/ui and AI Elements. No Node, no network.
- `src/shared` holds the IPC contract and the category taxonomy.
- `site/` is the landing page, deployed to Vercel.

## Releasing

Bump `version` in `package.json`, commit, tag `vX.Y.Z` and push the tag. The release workflow builds macOS (arm64 and x64) and Windows installers and publishes them to GitHub Releases. Add `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` as repository secrets to sign and notarize the macOS build; without them the build is unsigned.

## License

MIT
