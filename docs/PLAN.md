# open-bunq — Implementation Plan (v3, Electron)

A privacy-first personal finance cockpit for bunq, shipped as a desktop app. Two sections: **Overview** (balances, transactions, smart analysis across all accounts) and **Chat** (an AI analyst whose tools run locally over your data). There is no open-bunq server. Keys live in the OS keychain, data lives in a local SQLite file.

The promise the app shows on screen:

> Your bunq keys and your transaction history never leave this computer. open-bunq has no server. The only things it talks to are bunq and the AI provider you choose.

---

## 1. Why desktop (decided)

- bunq blocks browser calls (CORS preflight returns 405), so a web app needs a relay that sees every response. Electron's main process calls `api.bunq.com` directly. No relay exists.
- `safeStorage` encrypts secrets with the macOS Keychain / Windows DPAPI. Signing happens in the main process with Node crypto; the renderer never sees a key.
- Local SQLite with Drizzle turns every "smart analysis" into plain SQL.
- Background sync while the app is open.
- The renderer holds no secrets, so an XSS bug cannot leak keys as long as `contextIsolation` stays on and the preload exposes only narrow IPC.
- You already ship an Electron app with electron-builder + electron-updater and a GitHub Actions pipeline (`sourcegeek-desktop`). Reuse it.

Not Tauri: smaller binary, but a Rust backend for bunq signing, SQLite and sync. Everything here is TypeScript.

---

## 2. Stack

| Layer    | Choice                                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell    | Electron 44, electron-vite 5, electron-builder, electron-updater (GitHub releases)                                                                                        |
| Renderer | React 19, Vite, Tailwind 4, shadcn/ui, AI Elements, shadcn charts (Recharts), TanStack Query + Router                                                                     |
| Main     | bunq client (Node `crypto` RSA-SHA256 PKCS#1 v1.5), `safeStorage`, better-sqlite3 + Drizzle, sync scheduler                                                               |
| IPC      | `contextBridge` preload exposing a typed `window.openbunq` API. Renderer never imports Node                                                                               |
| AI       | AI SDK 7 `useChat` in the renderer + AI Elements. Tools run in the renderer via IPC → SQLite. Bring-your-own key (Anthropic or Vercel AI Gateway) stored in `safeStorage` |
| Vercel   | Marketing/download site only (later). Optional stateless `/api/chat` for users without a key (later)                                                                      |
| Repo     | `~/projects/open-bunq` → `github.com/darasus/open-bunq`. pnpm.                                                                                                            |

Where the chat request goes: with BYOK the renderer's `useChat` transport calls the provider directly from the main process (so the key never enters the renderer). A `chat:stream` IPC channel streams UI-message chunks back. No open-bunq server involved.

---

## 3. Trust boundaries (copy for the in-app Privacy page)

| Data                   | Where                                                                  | Leaves the machine?                                                   |
| ---------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| bunq API key           | OS keychain via `safeStorage`                                          | Only inside signed bodies to bunq (`device-server`, `session-server`) |
| RSA signing key        | OS keychain via `safeStorage`                                          | Never                                                                 |
| bunq session token     | Memory + keychain                                                      | Only to bunq                                                          |
| Accounts, transactions | `~/Library/Application Support/open-bunq/openbunq.db` (SQLite)         | Never                                                                 |
| Chat history           | Same SQLite file                                                       | Never                                                                 |
| Data the AI sees       | Only the tool results for one question, shown in the UI as "data sent" | Transient, to the provider you configured with your own key           |
| AI provider key        | OS keychain                                                            | Only to that provider                                                 |
| open-bunq server       | Does not exist                                                         |                                                                       |

Enforced in the app, not just claimed:

- **"Data sent to AI" disclosure** on every tool call in the chat.
- **Local-only mode**: disables all AI calls. Dashboard works fully offline after sync.
- **Wipe everything**: deletes the SQLite file and keychain entries, ends the bunq session.
- **Network allow-list in main**: outbound requests only to `api.bunq.com`, `public-api.sandbox.bunq.com`, the configured AI provider host, and GitHub releases for updates. Everything else blocked via `session.webRequest`.
- **Renderer sandbox**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, no remote content.
- **Open source**: audit the bunq client and the IPC surface. Watch outbound traffic with Little Snitch or `lsof`.

Disclosed limits: bunq forces `permitted_ips: ["*"]` for a roaming laptop, so your API key works from any IP. Sync only happens while the app is open. Categorization sends counterparty _names_ (never amounts or IBANs) to the AI unless local-only mode is on.

---

## 4. Architecture

```
Electron main process (Node)
 ├─ keychain.ts      safeStorage: api key, RSA private key, session token, AI key
 ├─ bunq/client.ts   installation → device-server → session-server, signed requests, 429 backoff
 ├─ bunq/sync.ts     accounts + payments pagination (newer_id / older_id), scheduler
 ├─ db/              better-sqlite3 + Drizzle: accounts, transactions, counterparties, insights, chats
 ├─ analysis/        categories, recurring, comparisons, anomalies (SQL)
 ├─ ai/              streamText with provider key, tools defined here, executed via db/analysis
 └─ ipc.ts           typed handlers: bunq:*, accounts:*, transactions:*, analysis:*, chat:*, settings:*
        ▲ contextBridge (preload)
Renderer (React, no Node)
 ├─ Overview: balances, month compare, categories, recurring, insights, transactions table
 ├─ Chat: AI Elements + useChat over a custom IPC transport
 └─ Settings / Privacy / Connect bunq
```

Tools execute in main, which is still "local". The renderer shows the tool input/output as the disclosure.

---

## 5. Data model (Drizzle, SQLite)

- `bunq_context` — installation token, device id, user ids, session expiry. Secrets are in the keychain, not here.
- `account` — bunq id, owner user id, type (bank / savings / joint), name, IBAN, currency, status, balance, last synced payment id, oldest synced payment id.
- `transaction` — payment id, account id, amount, balance_after, description, type, sub_type, counterparty name / IBAN, merchant_reference, created. Indexes on (account, created), counterparty, created.
- `counterparty` — normalized name → category, is_internal (own IBANs), user override.
- `insight` — dated rule-based and AI-narrated insights.
- `sync_run` — audit.
- `chat`, `chat_message` — local chat threads as AI SDK `UIMessage` JSON.
- `setting` — key/value (sandbox flag, model id, local-only mode).

---

## 6. Section A: Overview

- **Connect flow:** paste API key → sandbox or production → main generates keypair, runs installation / device-server / session-server → first sync with progress bar.
- **Top strip:** total across accounts, per-account cards, 30/90-day balance sparklines from `balance_after_mutation`.
- **This month vs last month:** income, spending, net, deltas. Own-IBAN transfers excluded.
- **Spending by category:** donut + table → filtered transactions.
- **Recurring & subscriptions:** cadence + stable-amount detection, next expected date, monthly total.
- **Insights:** rule-based, computed locally on every sync. "Explain" button asks the AI, with disclosure.
- **Transactions table:** all accounts, filters, virtualized, "Sync now", sync status in the title bar.
- Persistent "Local only · no server" badge → Privacy page.

---

## 7. Section B: Chat

`useChat` with a custom transport that calls `chat:stream` over IPC. Main runs `streamText` with the user's key and these tools (all local SQL):

| Tool                 | Purpose                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `list_accounts`      | Accounts, balances, types                                        |
| `query_transactions` | Filters, paginated, row cap                                      |
| `spending_summary`   | Group by category / counterparty / month / account               |
| `compare_periods`    | Two ranges, deltas                                               |
| `find_recurring`     | Subscriptions, regular payments                                  |
| `balance_history`    | Daily series per account                                         |
| `run_readonly_sql`   | SELECT-only over a read-only SQLite connection, row cap, timeout |

System prompt: personal finance analyst, EUR, cites accounts and ranges used, never invents numbers. UI: AI Elements `Conversation`, `Message`, `Reasoning`, `Tool` (with "data sent"), `PromptInput`, `Suggestion` chips seeded from the dashboard. Threads persist in SQLite.

---

## 8. Milestones

**M0 — Scaffold. Done 2026-09-10.** electron-vite (React + TS), Tailwind 4, shadcn, AI Elements, TanStack Router, electron-builder config, GitHub repo, first `pnpm dev` window with the Privacy page and empty shell.

**M1 — bunq in main. Done 2026-09-10, verified against sandbox.** keychain, RSA signing, installation/device/session flow with persistence, accounts + payments sync with pagination and backoff, sandbox mode, IPC surface, Connect flow UI. Verify outbound hosts.

**M2 — Overview. Done 2026-09-10.** Balances, month compare, transactions table, sparklines, sync UX.

**M3 — Chat. Done 2026-09-10 (model call untested without a key).** Provider key settings, IPC streaming transport, tools, AI Elements UI, disclosure panel, local threads, local-only mode.

**M4 — Smart analysis. Done 2026-09-10.** Categorization (batched names), recurring detection, insights, anomalies, read-only SQL tool.

**M5 — Ship. Done 2026-09-10; v0.1.0 released unsigned 2026-09-13. Still open: Apple signing secrets in CI, Vercel deploy of site/, flipping the repo public.** Network allow-list, CSP, wipe-data, auto-update, macOS signing + notarization, Windows build, CI from `sourcegeek-desktop`, README with the trust model, Vercel landing page.

---

**M6 — Hardening. Started 2026-09-13.** vitest suite over the main process (bunq signing, sync, analysis, SQL guard, allow-list) in CI. Next: end-to-end pass with production bunq and Anthropic keys, signed macOS build, public repo, site deploy.

## 9. Out of scope for v1

Payments or transfers of any kind. Hosted sync or scheduled reports. bunq OAuth. Linux packaging (safeStorage is weak there). Local LLM mode (v2). Mobile.

---

## 10. Open questions

1. Backfill horizon on first sync: all history, or last 24 months? (Default: all, resumable.)
2. Default model when the user enters an Anthropic key: `claude-sonnet-5`. OK?
3. Repo starts private; flip to public when M1 works. OK?
