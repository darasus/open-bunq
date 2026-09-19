# open-bunq

A privacy-first personal finance cockpit for [bunq](https://www.bunq.com), shipped as a desktop app for macOS and Windows.

**There is no open-bunq server.** Your bunq API key and signing key live in your operating system's keychain. Your accounts and transactions live in a SQLite file on your disk. The app talks to exactly two things: bunq, and the AI provider you configure with your own key.

## What it does

- **Overview:** balances across all accounts, personal/business labels, month-over-month comparison, six-month cashflow, spending by category, recurring payments, and rule-based insights.
- **Chat:** an AI analyst with tools that run locally over your data. Every tool call shows you exactly what the model received. Choose GPT-5.6 Luna or Claude with your own OpenAI or Anthropic key.
- **Budgets:** category limits for each month, account/personal/business scope and currency. Track usage, near-limit and over-budget categories, inspect contributing payments, and copy missing limits from the previous month without overwriting existing ones. Incoming refunds do not reduce gross outgoing spending; internal transfers are excluded. Limits are saved locally and work offline.
- **Upcoming bills:** local 30/60/90-day forecasts per account and currency, based on regular payments in up to 36 months of available history. Inspect supporting payments, exclude individual patterns, or turn off expected income to explore scenarios. Flags possible shortfalls and shows bills before same-day income; everyday spending and unrecognized bills are not projected. Scenario switches reset when leaving the page and do not change bank payments.
- **Monthly briefs:** generate a saved financial review with the Chat & analysis model (Luna by default for new setups). Local calculations compare matching periods, separate currencies, explain spending drivers, and detect possible recurring changes. Every finding links to saved transaction evidence; regenerate a new revision after syncing or correcting categories. Brief generation sends period dates, merchant names, categories and calculated findings, never raw transaction records, descriptions or IBANs. Reading saved briefs works offline.
- **Categories:** review AI assignments and uncategorized merchants in the Categories inbox, confirm or correct merchants in bulk, and preview reusable name rules. Saved rules apply to existing and future merchants; manual corrections always win. AI categorization sends counterparty _names only_.

## Trust model

| Data                                         | Where                                     | Leaves this computer?                                                                                             |
| -------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| bunq API key, RSA signing key, session token | OS keychain via Electron `safeStorage`    | Only to bunq                                                                                                      |
| OpenAI / Anthropic API keys                  | OS keychain                               | Only to the respective provider                                                                                   |
| Accounts, transactions, chat history         | Local SQLite                              | Selected context is sent when using AI, as described below                                                        |
| Data the AI sees                             | Tool results shown under "Sent to the AI" | Chat messages, account context and tool results go to the selected chat provider; categorization sends names only |

Enforced in code, not just claimed:

- `src/main/network.ts` wraps the global `fetch` in the main process with an allow-list: `api.bunq.com`, `public-api.sandbox.bunq.com`, `api.anthropic.com`, `api.openai.com`, and GitHub Releases for updates. Anything else throws before a connection is made. Local-only mode blocks both AI provider hosts too.
- The renderer window is sandboxed with `contextIsolation` and no Node, and its session is blocked from the network entirely. It can only call the typed IPC surface in `src/shared/ipc.ts`.
- The SQL tool the model can use runs on a separate read-only connection with `query_only` set, SELECT-only checks and a row cap.
- "Wipe everything" deletes the database, every secret and all chats, then restarts the app.

Honest limits: bunq requires wildcard IP permissions for a laptop that roams, so the API key works from any IP. Sync only happens while the app is open. The AI categorisation pass sends counterparty names to the model unless local-only mode is on.

## Getting started

1. Download the latest release for your platform from [Releases](https://github.com/darasus/open-bunq/releases/latest). Unsigned builds need right-click, Open on macOS.
2. In the bunq app: Profile, Security & Preferences, Developers, API keys. Create a key.
3. In open-bunq: Settings, Connect bunq, paste the key. The first sync backfills your full history at about two requests per second.
4. Optional: add an OpenAI or Anthropic API key in Settings, then choose models independently for chat and categorization. New setups default to GPT-5.6 Luna; existing Anthropic setups keep their Claude defaults.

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

In development only, the main process falls back to `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` from the shell if no key is stored, so the chat can be exercised without pasting one. Packaged builds never read the environment.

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
