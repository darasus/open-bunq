# open-bunq

A privacy-first personal finance cockpit for [bunq](https://www.bunq.com), shipped as a desktop app.

**There is no open-bunq server.** Your bunq API key and signing key live in your operating system's keychain. Your accounts and transactions live in a SQLite file on your disk. The app talks to exactly two things: bunq, and the AI provider you configure with your own key.

## What it does

- **Overview:** balances across all accounts, transactions, month-over-month comparison, spending by category, recurring payments, local insights.
- **Chat:** an AI analyst with tools that run locally over your data. Every tool call shows you exactly what the model received.

## Trust model

| Data                                         | Where                                  | Leaves this computer?                                               |
| -------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------- |
| bunq API key, RSA signing key, session token | OS keychain via Electron `safeStorage` | Only to bunq, never elsewhere                                       |
| Accounts, transactions, chat history         | Local SQLite                           | Never                                                               |
| Data the AI sees                             | Shown per question                     | Only the tool result for that question, to your configured provider |

The renderer window is sandboxed and blocked from the network. All bunq and AI traffic originates in the main process from code you can read in `src/main`. See `docs/PLAN.md` for the full design.

## Development

```bash
pnpm install
pnpm dev
```

```bash
pnpm db:generate   # after editing src/main/db/schema.ts
pnpm typecheck
pnpm build:mac
```

## Status

Early. See `docs/PLAN.md` for milestones.
