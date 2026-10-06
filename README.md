# open-bunq

A privacy-first personal finance cockpit for [bunq](https://www.bunq.com), shipped as a desktop app for macOS and Windows.

**There is no open-bunq server.** Your bunq API key and signing key live in your operating system's keychain. Your accounts and transactions live in a SQLite file on your disk. The app talks to exactly two things: bunq, and the one AI provider you pick, with your own key. Pick Ollama and even AI stays on your computer.

## What it does

- **Overview:** total balance with its history, then tabs for Transactions, Spending (six-month cash flow and where this month went), Recurring payments and rule-based Insights. Personal/business labels and per-account views from the sidebar.
- **Chat:** an AI analyst with tools that run locally over your data. Every tool call shows you exactly what the model received. Use Anthropic, OpenAI, Google, OpenRouter or a local Ollama model. Replies keep going if you leave the page.
- **Upcoming bills:** local 30/60/90-day forecasts per account and currency, based on regular payments in up to 36 months of available history. Inspect supporting payments, exclude individual patterns, or turn off expected income to explore scenarios. Flags possible shortfalls and shows bills before same-day income; everyday spending and unrecognized bills are not projected. Scenario switches reset when leaving the page and do not change bank payments.
- **Monthly briefs:** generate a saved financial review with the Chat & analysis model. Local calculations compare matching periods, separate currencies, explain spending drivers, and detect possible recurring changes. Every finding links to saved transaction evidence; regenerate a new revision after syncing or correcting categories. Brief generation sends period dates, merchant names, categories and calculated findings, never raw transaction records, descriptions or IBANs. Reading saved briefs works offline.
- **Categories:** review AI assignments and uncategorized merchants in the Categories inbox, confirm or correct merchants in bulk, and preview reusable name rules. Saved rules apply to existing and future merchants; manual corrections always win. AI categorization sends counterparty _names only_.

## Trust model

| Data                                         | Where                                     | Leaves this computer?                                                                                             |
| -------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| bunq API key, RSA signing key, session token | OS keychain via Electron `safeStorage`    | Only to bunq                                                                                                      |
| AI provider API keys                         | OS keychain                               | Only to the respective provider                                                                                   |
| Accounts, transactions, chat history         | Local SQLite                              | Selected context is sent when using AI, as described below                                                        |
| Data the AI sees                             | Tool results shown under "Sent to the AI" | Chat messages, account context and tool results go to the selected chat provider; categorization sends names only |

Enforced in code, not just claimed:

- `src/main/network.ts` wraps the global `fetch` in the main process with an allow-list: `api.bunq.com`, `public-api.sandbox.bunq.com`, the selected AI provider only, and this repository's GitHub Releases for updates. Anything else throws before a connection is made. Local-only mode blocks cloud AI providers; a local Ollama must be on a loopback address. The updater's own network session is limited to the same releases.
- The renderer window is sandboxed with `contextIsolation` and no Node, and its session is blocked from the network entirely. It can only call the typed IPC surface in `src/shared/ipc.ts`.
- The SQL tool the model can use runs on a separate read-only connection with `query_only` set, SELECT-only checks and a row cap.
- Only https links leave the window, and the app's own buttons open only the sites it links to.
- "Wipe everything" deletes the database, every secret and all chats, then restarts the app.

Honest limits: bunq requires wildcard IP permissions for a laptop that roams, so the API key works from any IP. Sync only happens while the app is open. The AI categorisation pass sends counterparty names to a cloud model unless local-only mode is on or you use Ollama.

## Install

Download the installer for your system from [Releases](https://github.com/darasus/open-bunq/releases/latest): a `.dmg` for macOS (Apple silicon or Intel) or a `-setup.exe` for Windows.

- **macOS:** builds from 0.2.0 on are signed with a Developer ID and notarized by Apple, so they open like any other app and update themselves. 0.1.0 was unsigned and can't update itself: download the latest version from Releases once.
- **Windows:** signed when the release workflow has Azure Artifact Signing configured; otherwise SmartScreen may warn you. Choose More info, then Run anyway.

Or build it yourself; see [Development](#development).

## Getting started

1. In the bunq app: Profile, Security & Preferences, Developers, API keys. Create a key.
2. In open-bunq: Settings, bunq, paste the key. The first sync backfills your full history at about two requests per second.
3. Optional: under Settings, AI, pick a provider (Anthropic, OpenAI, Google, OpenRouter or Ollama), add its key, and choose a model for chat and briefs and one for categorization. Model lists load live from the provider, and any model id can be typed in. New setups start on OpenAI with GPT-5.6 Luna; existing Claude setups keep Anthropic.

Try it without your real account: pick Sandbox in Settings, click Create sandbox key, then Add €500.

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

In development only, the main process falls back to `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` or `OPENROUTER_API_KEY` from the shell if no key is stored, so the chat can be exercised without pasting one. Packaged builds never read the environment.

## Layout

- `src/main` runs in Node: bunq client, keychain, SQLite, sync, analysis, AI tools and chat streaming.
- `src/preload` exposes the typed bridge as `window.openbunq`.
- `src/renderer` is React, shadcn/ui and AI Elements. No Node, no network.
- `src/shared` holds the IPC contract and the category taxonomy.
- `site/` is the landing page, deployed to Vercel.

## Releasing

Bump `version` in `package.json`, commit, tag `vX.Y.Z` and push the tag. The release workflow builds macOS (arm64 and x64) and Windows installers and publishes them to GitHub Releases. Add `MAC_CSC_LINK` (a base64 Developer ID Application `.p12`), `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` as repository secrets to sign and notarize the macOS build; without them it is signed ad hoc.

The Windows build is signed with [Azure Artifact Signing](https://learn.microsoft.com/azure/artifact-signing/quickstart) when these are set: the secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` for a service principal with the Artifact Signing Certificate Profile Signer role, and the repository variables `AZURE_SIGNING_ENDPOINT` (such as `https://weu.codesigning.azure.net`), `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` and `AZURE_SIGNING_PUBLISHER` (the certificate's subject name, exactly). Without them the build is unsigned. Once a signed Windows release is out, keep signing with the same publisher: installed copies refuse updates signed by anyone else.

## License

MIT
