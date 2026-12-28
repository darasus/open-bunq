# open-bunq

A privacy-first personal finance cockpit for [bunq](https://www.bunq.com), shipped as a desktop app for macOS and Windows.

**There is no open-bunq server.** Your bunq API key and signing key live in your operating system's keychain. Your accounts and transactions live in a SQLite file on your disk. The app talks to exactly two things: bunq, and the AI provider you configure with your own key.

## What it does

- **Overview:** a Summary tab with balances, history and month-over-month figures, plus Transactions, Spending (six-month cash flow and where this month went), Recurring payments and rule-based Insights. Personal/business labels and per-account views from the sidebar.
- **Transactions:** select a monthly total, cash-flow bar, category or merchant in Summary to inspect the payments behind it. Press `/` or `Cmd/Ctrl+F` to search. Filter by month, payment type and category, then use `J` / `K` to inspect rows and `Esc` to close details. Totals cover all matching pages and exclude transfers between your own accounts. Switch currencies in Overview to see each separately.
- **Chat:** an AI analyst with tools that run locally over your data. Every tool call shows you exactly what the model received. Bring your own key for OpenAI, Anthropic, Google or OpenRouter, or run a model locally with Ollama. A reply keeps streaming in the background if you leave the page.
- **Upcoming bills:** local 30/60/90-day forecasts per account and currency, based on regular payments in up to 36 months of available history. Inspect supporting payments, exclude individual patterns, or turn off expected income to explore scenarios. Flags possible shortfalls and shows bills before same-day income; everyday spending and unrecognized bills are not projected. Scenario switches reset when leaving the page and do not change bank payments.
- **Monthly briefs:** generate a saved financial review with the Chat & analysis model (Luna by default for new setups). Local calculations compare matching periods, separate currencies, explain spending drivers, and detect possible recurring changes. Every finding links to saved transaction evidence; regenerate a new revision after syncing or correcting categories. Brief generation sends period dates, merchant names, categories and calculated findings, never raw transaction records, descriptions or IBANs. Reading saved briefs works offline.
- **Categories:** review AI assignments and uncategorized merchants in the Categories inbox, confirm or correct merchants in bulk, and preview reusable name rules. Saved rules apply to existing and future merchants; manual corrections always win. AI categorization sends counterparty _names only_.

## Trust model

| Data                                         | Where                                     | Leaves this computer?                                                                                             |
| -------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| bunq API key, RSA signing key, session token | OS keychain via Electron `safeStorage`    | Only to bunq                                                                                                      |
| AI provider keys                             | OS keychain                               | Only to that provider                                                                                             |
| Accounts, transactions, chat history         | Local SQLite                              | Selected context is sent when using AI, as described below                                                        |
| Data the AI sees                             | Tool results shown under "Sent to the AI" | Chat messages, account context and tool results go to the selected chat provider; categorization sends names only |

Enforced in code, not just claimed:

- `src/main/network.ts` wraps the global `fetch` in the main process, which the bunq client and every AI provider use, with an allow-list: `api.bunq.com`, `public-api.sandbox.bunq.com`, the host of the one AI provider you selected, and this repository's GitHub Releases for updates. Anything else fetched, including the other AI providers, throws before a connection is made. Local-only mode blocks cloud AI providers; Ollama keeps working because its URL must be on this computer (localhost).
- Electron's own network stack is filtered per session. The updater's session can only reach this repository's releases; the default session, which the window and Electron's `net` module use, can only load the app's own files.
- Links open in your browser only over https. A link in a chat answer shows you the full URL and asks first.
- The renderer window is sandboxed with `contextIsolation` and no Node, and its session is blocked from the network entirely. It can only call the typed IPC surface in `src/shared/ipc.ts`.
- The SQL tool the model can use runs on a separate read-only connection with `query_only` set, SELECT-only checks and a row cap.
- "Wipe everything" deletes the database, every secret and all chats, then restarts the app.

Honest limits: the allow-list covers `fetch` and Electron sessions, not raw sockets, so a dependency that connected through Node's `http`, `https` or `net` modules directly would not be stopped. bunq requires wildcard IP permissions for a laptop that roams, so the API key works from any IP. Sync only happens while the app is open. The AI categorisation pass sends counterparty names to the model unless local-only mode is on or you use Ollama.

## Install

Download the installer for your system from [Releases](https://github.com/darasus/open-bunq/releases): a `.dmg` for macOS (Apple silicon or Intel) or a `-setup.exe` for Windows.

- **macOS:** releases built with the signing secrets below are signed and notarized, so they open like any other app and update themselves. Releases built without them are signed ad hoc: open them once via right-click, Open, or approve the app under System Settings, Privacy & Security.
- **Windows:** releases built without the Azure signing secrets are not code-signed. If SmartScreen warns you, choose More info, then Run anyway.

The app checks [Releases](https://github.com/darasus/open-bunq/releases) for a newer version when it starts and every six hours, downloads it in the background, and installs it the next time you quit, or right away from the Restart button that appears in the sidebar. Turn the scheduled checks off in Settings → App; a manual check stays available there.

Or build it yourself; see [Development](#development).

## Getting started

1. In the bunq app: Profile, Security & Preferences, Developers, API keys. Create a key.
2. In open-bunq: Settings, bunq, paste the key. The first sync backfills your full history at about two requests per second.
3. Optional: under Settings, AI, pick a provider (OpenAI, Anthropic, Google, OpenRouter or Ollama), add its key, and choose a model for chat and one for categorization. Model lists load live from the provider, and any model id can be typed in. New setups start on OpenAI with GPT-5.6 Luna for both; existing Anthropic setups keep their Claude defaults.

Try it without your real account: pick Sandbox in Settings, click Create sandbox key, then Add €500 test money.

## Out of scope

- Payments, transfers or requests of any kind. The app only reads and stays that way.
- bunq OAuth. The app uses an API key you create yourself.
- Hosted sync or scheduled reports. Nothing runs when the app is closed.
- Linux and mobile builds.

## Development

```bash
pnpm install
pnpm dev
```

```bash
pnpm typecheck
pnpm lint
pnpm format           # prettier; CI runs format:check
pnpm test             # vitest over the main-process logic and the chat round trip, with a throwaway SQLite file
pnpm db:generate      # after editing src/main/db/schema.ts
pnpm build:mac        # unsigned local build into release/
```

In development only, the main process falls back to `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` or `OPENROUTER_API_KEY` from the shell if no key is stored for that provider, so the chat can be exercised without pasting one. Packaged builds never read the environment.

## Layout

- `src/main` runs in Node: bunq client, keychain, SQLite, sync, analysis, AI tools and chat streaming.
- `src/preload` exposes the typed bridge as `window.openbunq`.
- `src/renderer` is React, shadcn/ui and AI Elements. No Node, no network.
- `src/shared` holds the IPC contract and the category taxonomy.
- `site/` is the landing page, deployed to Vercel.

## Releasing

Every merge to `main` that touches the app ships a release: the release workflow runs the CI checks, picks the next patch version after the newest tag (`v0.1.0`, then `v0.1.1`, …), builds macOS (arm64 and x64) and Windows installers, and publishes them to GitHub Releases with notes generated from the merged pull requests. Installed copies update themselves from there. Changes that only touch Markdown, `docs/`, `site/`, `scripts/` or issue templates do not release. To start a new minor or major version, bump `version` in `package.json`; the next merge releases exactly that version. Tagging a commit `vX.Y.Z` that matches `package.json` by hand still works too. Add `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` as repository secrets to sign and notarize the macOS build; without them it is signed ad hoc. `scripts/setup-mac-signing.sh` sets all five: it exports a Developer ID Application certificate from your keychain (or walks you through creating one on developer.apple.com, or takes an existing `.p12` as its argument), checks the notarization credentials with Apple and can start a signed release. Keep signing with the same certificate: a copy signed by another identity cannot update itself and has to be reinstalled by hand.

The Windows build is signed with [Azure Artifact Signing](https://learn.microsoft.com/azure/artifact-signing/quickstart) when these are set: the secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` for a service principal with the Artifact Signing Certificate Profile Signer role, and the repository variables `AZURE_SIGNING_ENDPOINT` (such as `https://weu.codesigning.azure.net`), `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` and `AZURE_SIGNING_PUBLISHER` (the certificate's subject name, exactly). Without them the build is unsigned. Once a signed Windows release is out, keep signing with the same publisher: installed copies refuse updates signed by anyone else.

## License

MIT
