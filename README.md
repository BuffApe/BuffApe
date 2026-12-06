<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

# BuffApe

**Build a real product with your AI agents: web, iOS and Android, and the admin dashboard to run it all from plan to production.**

[Website](https://buffape.com) · [Quickstart](#quickstart) · [Docs](docs/README.md) · [Example: Reach](https://github.com/buffape/reach) · [Discussions](https://github.com/buffape/buffape/discussions) · [Español](README.es.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

## Quickstart

You need Node 24.16 or newer, pnpm 9 (`npm install -g pnpm@9`), Git, and Docker running.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Then `pnpm ape ui` opens the studio. Agents use `npm create --yes @buffcore@latest my-app -- --json`, which answers with one line of JSON and the next commands.

**Status:** pre-release, at 0.8. It works end to end, and it still changes between versions ([changelog](CHANGELOG.md)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="The studio building a small tutoring app in six steps: the brief, the plan with its first change, picking a look, trying and approving the prototype, building from it, and a release that waits for a person.">
</picture>

BuffApe is a framework and a studio for building a product with AI coding agents. This repository is the whole app builder: the packages, the `ape` CLI, the studio, the admin console and the templates. It works with Claude Code, Codex and OpenCode, signed in on your own computer with your own plan. It gives your product the parts every app needs, and a process that keeps the agents honest. Your agent could build all of this from an empty folder. With BuffApe, it doesn't start from one.

## What you get

- **Your agents, your subscriptions.** Claude Code, Codex or OpenCode do the work on your computer. BuffApe never asks for their logins.
- **Plan, prototype, build.** Each change starts as a plan, gets a clickable prototype you approve, then is built. The screens you approved are the ones that ship.
- **One codebase for web, iOS and Android.** Expo and React Native, with an admin console on the web.
- **The parts every app needs.** Sign-in and roles, payments, email, file storage, background jobs, an admin console, and English and Spanish.
- **Use only what you need.** Features stay off until your plan turns them on, and what's off stays out of your build.
- **Automatic checks on every change.** `ape change --check` runs a change's tests and checks. Every prototype screen is screenshotted in light and dark, and checked for cut-off text, small touch targets and low contrast.
- **Deploy to your own server.** `ape server setup` prepares a plain Ubuntu server, and `ape deploy` ships to it.
- **Apache-2.0.** Free to use, change and sell.

## What it runs on

A modern TypeScript stack from end to end, made to grow from your first user to real traffic without a rewrite.

| Layer | What |
|---|---|
| **Language** | TypeScript (strict) on Node.js 24 LTS, from the database to the phone |
| **API** | Fastify 5, with Zod 4 schemas shared by the server and its clients, and an OpenAPI spec made from them |
| **Real time** | WebSockets across as many API instances as you run: Redis 8 hands each message to the instance holding the socket, with nothing lost or doubled |
| **Data** | PostgreSQL 18, with pgvector for embeddings and built-in full-text search; MikroORM 7 migrations, up and down |
| **Background jobs** | A queue in Postgres (`SKIP LOCKED`): a job commits with the write that caused it, and several workers share it safely |
| **Apps** | Expo and React Native with React 19: one codebase for iOS, Android and the web. The admin console is React and Vite |
| **Sign-in** | Better Auth: passkeys, two-factor, Apple and Google, and OAuth 2.1 for other apps and AI agents over MCP |
| **Files** | Any S3-compatible storage |
| **AI** | One `ai` module for every model call, with Anthropic, OpenAI and Google behind it; changing models is a setting |
| **Running it** | Docker and Caddy, with HTTPS, on any Linux server; health checks, structured logs, backups and rollback built in |

Every provider sits behind an interface, so nothing locks you in, and it all runs on a server you own.

## Run it

| Address | What |
|---|---|
| `http://127.0.0.1:4400` | The API, and development emails at `/dev/emails` |
| `http://127.0.0.1:4401` | The admin console. Sign in as `owner@example.test` / `owner-dev-password` |
| `http://127.0.0.1:4402` | The web app. Sign in as `member@example.test` / `member-dev-password` |
| `http://127.0.0.1:4410` | The studio, from `pnpm ape ui` |

These are sample accounts for development only. To build with an agent, sign it in on your computer first: `claude auth login` or `codex login`. Then follow the [getting started guide](docs/GETTING_STARTED.md), or build a first feature with the [tutorial](docs/TUTORIAL.md).

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/brief-dark.webp">
        <img src=".github/readme/brief-light.webp" alt="The studio's first step: describe the product in your own words, and your agent writes the brief.">
      </picture>
      <p><b>Start from a sentence.</b> Tell it what you're building. Your agent writes the brief and asks what it still needs. <a href="docs/PROCESS.md">Docs →</a></p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/release-dark.webp">
        <img src=".github/readme/release-light.webp" alt="The studio's release step: where it goes, and the checks that must pass before a person releases.">
      </picture>
      <p><b>Only a person releases.</b> Agents build and check. Shipping waits for you, with every prerequisite shown. <a href="docs/WORKBENCH.md">Docs →</a></p>
    </td>
  </tr>
</table>

## Built with BuffApe

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="BuffApe Reach's shared inbox, from its prototype, with sample data.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** is email for founders and small teams: a shared inbox, updates to the people who signed up, and an AI that sorts and drafts. We're building it with BuffApe, in the open.

## What's the catch?

There isn't one. BuffApe is free and open source under Apache-2.0. BuffApe Cloud, coming later, is BuffApe run for you, for people who would rather not run servers. BuffApe stays free and open either way.

## Docs

- [The process](docs/PROCESS.md): brief, plan, prototype, build, release.
- [Architecture](docs/ARCHITECTURE.md): how the server, the apps and the modules fit.
- [Features and modules](docs/FEATURES.md): what's built in, and how to turn it on.
- [Extensions](docs/EXTENSIONS.md): packages any product can add.
- [The studio](docs/WORKBENCH.md): `ape ui`, step by step.
- [Releases and upgrades](docs/RELEASES_AND_UPGRADES.md): staying current with BuffApe.

[All docs](docs/README.md) · For agents: [llms.txt](llms.txt)

<details>
<summary><b>The packages</b></summary>

They are published on npm under `@buffcore`.

| Package | What it is |
|---|---|
| `@buffcore/cli` | The `ape` command: create, dev, migrate, seed, prototype, deploy, and an MCP server for coding agents |
| `@buffcore/create`, `create-buffcore` | `npm create @buffcore` and `npm create buffcore` |
| `@buffcore/server` | The server: `createApp`, manifests, Fastify plugins, the OpenAPI document, jobs and the worker |
| `@buffcore/modules` | The modules: identity, audit, events, AI gateway, content and more |
| `@buffcore/db` | MikroORM entities, up and down migrations, seeds, encrypted fields and search |
| `@buffcore/contracts` | Zod helpers for routes and WebSocket messages, and the shared schemas |
| `@buffcore/sdk` | A typed client from the route schemas, with sign-in, events, React hooks and live sessions |
| `@buffcore/app-shell` | The Expo app shell: sign-in, settings, themes, live sessions and push |
| `@buffcore/admin-shell` | The admin console, with its prototype viewer and the studio |
| `@buffcore/ui` | React Native components on semantic tokens |
| `@buffcore/tokens` | Design tokens, the token pipeline and two starter themes |
| `@buffcore/i18n` | `t()` with ICU messages, catalogs, `Intl` formats and locale fallback |
| `@buffcore/emails` | The email layout and core templates (React Email) |
| `@buffcore/storage` | Private object storage over the S3 API |
| `@buffcore/config` | TypeScript, Biome and Vitest presets, and `defineProduct` |
| `@buffcore/build-agent` | Builds an iOS app on your own Mac, one job at a time |
| `@buffcore/payments` | Extension: plans and one-off payments through Stripe Checkout |
| `@buffcore/feedback` | Extension: members send feedback, the Owner reads it in the console |
| `@buffcore/waitlist` | Extension: a launch page with a waitlist and referral links |
| `@buffcore/affiliates` | Extension: affiliate links and a commission ledger |

</details>

## Status

Pre-release, at 0.8. It works end to end today, and it still changes between versions; each release's upgrade notes are in the [changelog](CHANGELOG.md), with its known issues.

## Contributing

We're a small team with limited time to review. Small fixes are welcome. For a feature, start a [discussion](https://github.com/buffape/buffape/discussions/categories/ideas) first, so nobody's work is wasted. Sign off your commits (`git commit -s`). [CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the rules. Questions go to [Discussions](https://github.com/buffape/buffape/discussions) or [Discord](https://discord.gg/5fwtff8hAX).

Want a hand getting started? [Book a free setup call](https://buffape.com/call) and we'll set it up with you.

## Security

Please report a vulnerability privately, never in a public issue: see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Trademarks and forks

The license covers the code, not the names. "BuffApe" and the ape mark are BuffApe's trademarks. Fork freely, and give your fork its own name: [TRADEMARK.md](TRADEMARK.md).
