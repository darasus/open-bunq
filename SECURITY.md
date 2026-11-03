# Security

open-bunq holds a bunq API key, the RSA key that signs requests to bunq, and a local copy of your accounts and transactions. Its whole pitch is that none of it leaves your computer except to the services you chose. A bug that breaks that promise is a security bug.

## Reporting a vulnerability

Please report privately through [GitHub's vulnerability reporting](https://github.com/darasus/open-bunq/security/advisories/new), not in a public issue. Include what you found, how to reproduce it, and which version and platform you used.

You should hear back within a week. Once a fix is released, the advisory is published with credit to you unless you would rather stay anonymous.

## In scope

Anything that breaks a claim in the README's [trust model](README.md#trust-model), for example:

- Any way to make a payment, request money or change anything in a bunq account from the app.
- The main process reaching a host outside the allow-list, or the window reaching the network at all.
- The bunq API key, the signing key, a session token or an AI provider key being written anywhere other than the OS keychain, or sent anywhere other than its own service.
- Transaction data or chats being sent anywhere other than the AI provider you selected, or more of it than the app says it sends: categorization sends counterparty names only, and monthly briefs send period dates, merchant names, categories and calculated findings, never raw transactions, descriptions or IBANs.
- The model's SQL tool writing to the database, or reading files other than the database.
- Content in the window, such as a chat answer, running code, reaching Node, or opening a non-https link.
- Update integrity: an update served from anywhere other than this repository's GitHub Releases.

## Out of scope

- Anything your AI provider does with the data you chose to send it.
- bunq's own API, app or infrastructure. Report those to bunq.
- Attacks that need an attacker already running code as your user on your computer.
- Unsigned builds you made yourself.

## Supported versions

Only the latest release gets fixes.
