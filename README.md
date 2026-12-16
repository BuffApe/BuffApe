<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>BUFFAPE · FULL STACK · NO LOCK-IN</b></sub>

# The open-source alternative to Lovable, Bolt and Replit.

### Build beautiful production-grade apps in weeks, not months.

Give Claude Code, Codex or any of 18 more coding agents a full stack to build on: apps for web, iPhone and Android, your site, docs and blog, and an admin dashboard to run them all. One TypeScript codebase. All yours.

<table>
<tr>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS &amp; Android</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/content-dark.svg"><img src=".github/readme/icons/content-light.svg" width="36" height="36" alt=""></picture><br><b>Site, docs &amp; blog</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Admin dashboard</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Your own servers</b></td>
</tr>
</table>

**Your agents. Your code. Your data. Your rules.**

[Website](https://buffape.com) · [Quickstart](#quickstart) · [Docs](docs/README.md) · [Example: Reach](https://github.com/buffape/reach) · [Discussions](https://github.com/buffape/buffape/discussions)

English · [中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="The studio building a small tutoring app in six steps: the brief, the plan with its first change, the look on three screens beside the competitors it studied, trying the approved prototype, building from it, and a release that waits for a person.">
</picture>

This repository is the whole app builder: the studio, the `ape` CLI, the admin console and the packages. Your agent starts from the parts every app needs, not an empty folder.

## What you approve is what ships

- **Researched:** your agent studies the apps your customers use today and shows your look beside them.
- **Working:** the prototype is the app itself, running on sample data, with the data model it will store.
- **Kept:** the build ships the exact screens you approved.

[How the prototype works →](docs/PROTOTYPE.md)

## Why BuffApe

- **No code to write.** Say what you want in plain words; your agents plan, design, build and test it.
- **Autopilot, or you drive.** Let your agents work on their own, all the way to a tested, merged change, or approve every step yourself. You approve the plan, and releases and money always wait for you.
- **An enterprise-ready development lifecycle under the hood.** Every change is planned, tested and checked before it merges, with a prototype first for any new screen, then shipped to staging and production with health checks, backups and rollback.

What [none of the ten AI app builders we compared](https://buffape.com/compare), Lovable, Bolt, Replit and v0 among them, gives you:

- **Web, iPhone and Android apps with an admin console**, from one codebase: people, roles, two-step sign-in, an audit log, a support inbox, payments and translations.
- **The whole builder, free on your own computer.** Open source under Apache-2.0, with nothing to rent.
- **Your own AI plan.** Claude Code, Codex, GitHub Copilot or any of twenty coding agents, on the plan you already pay for, not a builder's credits. BuffApe never asks for your AI sign-in.

## Quickstart

You need Node 24.16 or newer, pnpm 9 (`npm install -g pnpm@9`), Git, and Docker running.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Then `pnpm ape ui` opens the studio. Agents use `npm create --yes @buffcore@latest my-app -- --json`, which answers with one line of JSON and the next commands.

**Status:** pre-release, at 0.8. It works end to end, and it still changes between versions; each release's upgrade notes and known issues are in the [changelog](CHANGELOG.md).

## What you get

- **The parts every app needs.** Sign-in and roles, payments, email, file storage, background jobs and an admin console, with sign-in, account screens and emails in nine languages.
- **Use only what you need.** Features stay off until your plan turns them on, and what's off stays out of your build.
- **Deploy to your own server.** `ape server setup` prepares a plain Ubuntu server, and `ape deploy` ships to it.

### Build with the agent you already love

Use the agent you like and already pay for, and switch when a better one ships, without moving your code. Or give each job its own agent: one plans, another builds, a third checks the work.

<p>
  <a href="https://code.claude.com/docs"><kbd><img src=".github/readme/agents/claude.png" width="16" height="16" valign="middle" alt=""> Claude Code</kbd></a> &nbsp;
  <a href="https://developers.openai.com/codex/cli"><kbd><img src=".github/readme/agents/codex.png" width="16" height="16" valign="middle" alt=""> Codex</kbd></a> &nbsp;
  <a href="https://opencode.ai/docs"><kbd><img src=".github/readme/agents/opencode.png" width="16" height="16" valign="middle" alt=""> OpenCode</kbd></a> &nbsp;
  <a href="https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server"><kbd><img src=".github/readme/agents/copilot.png" width="16" height="16" valign="middle" alt=""> GitHub Copilot CLI</kbd></a> &nbsp;
  <a href="https://antigravity.google/docs/cli/acp/"><kbd><img src=".github/readme/agents/antigravity.png" width="16" height="16" valign="middle" alt=""> Antigravity</kbd></a> &nbsp;
  <a href="https://geminicli.com/docs/get-started/authentication/"><kbd><img src=".github/readme/agents/gemini.png" width="16" height="16" valign="middle" alt=""> Gemini CLI</kbd></a> &nbsp;
  <a href="https://docs.grok.com/build/cli/headless-scripting#acp"><kbd><img src=".github/readme/agents/grok.png" width="16" height="16" valign="middle" alt=""> Grok Build</kbd></a> &nbsp;
  <a href="https://github.com/tao12345666333/amp-acp"><kbd><img src=".github/readme/agents/amp.png" width="16" height="16" valign="middle" alt=""> Amp</kbd></a> &nbsp;
  <a href="https://cline.bot/cli"><kbd><img src=".github/readme/agents/cline.png" width="16" height="16" valign="middle" alt=""> Cline</kbd></a> &nbsp;
  <a href="https://kilo.ai/docs/cli"><kbd><img src=".github/readme/agents/kilo.png" width="16" height="16" valign="middle" alt=""> Kilo Code</kbd></a> &nbsp;
  <a href="https://block.github.io/goose/"><kbd><img src=".github/readme/agents/goose.png" width="16" height="16" valign="middle" alt=""> Goose</kbd></a> &nbsp;
  <a href="https://kiro.dev/docs/cli/acp/"><kbd><img src=".github/readme/agents/kiro.png" width="16" height="16" valign="middle" alt=""> Kiro CLI</kbd></a> &nbsp;
  <a href="https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed/"><kbd><img src=".github/readme/agents/qwen.png" width="16" height="16" valign="middle" alt=""> Qwen Code</kbd></a> &nbsp;
  <a href="https://moonshotai.github.io/kimi-code/en/reference/kimi-acp.html"><kbd><img src=".github/readme/agents/kimi.png" width="16" height="16" valign="middle" alt=""> Kimi Code</kbd></a> &nbsp;
  <a href="https://docs.augmentcode.com/cli/acp"><kbd><img src=".github/readme/agents/auggie.png" width="16" height="16" valign="middle" alt=""> Auggie</kbd></a> &nbsp;
  <a href="https://docs.factory.com/droid-cli/quickstart"><kbd><img src=".github/readme/agents/droid.png" width="16" height="16" valign="middle" alt=""> Factory Droid</kbd></a> &nbsp;
  <a href="https://docs.qoder.com/cli/acp"><kbd><img src=".github/readme/agents/qoder.png" width="16" height="16" valign="middle" alt=""> Qoder CLI</kbd></a> &nbsp;
  <a href="https://www.codebuddy.cn/cli/"><kbd><img src=".github/readme/agents/codebuddy.png" width="16" height="16" valign="middle" alt=""> CodeBuddy Code</kbd></a> &nbsp;
  <a href="https://dev.meta.ai/docs/muse-code"><kbd><img src=".github/readme/agents/muse.png" width="16" height="16" valign="middle" alt=""> Muse Code</kbd></a> &nbsp;
  <a href="https://docs.mistral.ai/vibe/code/use-vibe-in-other-ides"><kbd><img src=".github/readme/agents/vibe.png" width="16" height="16" valign="middle" alt=""> Mistral Vibe</kbd></a>
</p>

Claude Code, Codex and OpenCode run directly; the other seventeen run through the open Agent Client Protocol (ACP). We've tested Claude Code, Codex and Antigravity ourselves, and the studio says plainly which of the others we haven't. Autopilot runs on Claude Code, Codex or OpenCode for now. [Set up your agent →](docs/BUILD_WITH_YOUR_AGENT.md)

### Your site, blog and docs, run by your agent

Add landing pages, a blog and docs in your app's own look, kept in its database: `ape add @buffcore/site`, `@buffcore/blog` or `@buffcore/docs`. Build it with your agent. Then run it with your agent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Riverbend Dental, a sample product, in its own look: a spring campaign's landing page, a journal post and its help docs.">
</picture>

- **On brand, every page.** Your agent designs the blocks and templates once. Every page, post and doc is built from them.
- **Publish without a deploy.** Write, schedule and publish from your admin console, with an editor's approval when you want one and every version in the history.
- **Run it from any agent.** Ask yours to draft a post, fix a doc or launch a campaign page, over your app's own MCP, with only the rights you give it.
- **Easy to find.** Fast pages drawn on the server, in every language your app speaks, with sitemaps, share cards and RSS, and docs that AI tools read as Markdown and `llms.txt`.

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

These are sample accounts for development only. To build with an agent, sign it in on your computer first: `claude auth login`, `codex login`, or [any of the twenty](docs/BUILD_WITH_YOUR_AGENT.md). Then follow the [getting started guide](docs/GETTING_STARTED.md), or build a first feature with the [tutorial](docs/TUTORIAL.md).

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

**[BuffApe Reach](https://github.com/buffape/reach)** is email for founders and small teams: a shared inbox, updates to the people who signed up, and an AI that sorts and drafts. We're building it with BuffApe, in the open. Its prototype is the same app, with 925 scenes, each checked in light and dark; its [sample records](https://github.com/buffape/reach/tree/main/prototype/data) are the data model its build follows.

## What's the catch?

There isn't one. BuffApe is free and open source under Apache-2.0. BuffApe Cloud, coming later, is BuffApe run for you, for people who would rather not run servers. BuffApe stays free and open either way.

## What's next

What we're building next, in this order. All of it lands here, free under Apache-2.0.

<sub><b>UP NEXT</b></sub>

### Design your site the way you design your app

Your agent studies the sites your customers visit, drafts your landing pages, blog and docs in your app's own look beside them, and you approve them in the studio before anything goes live.

<sub><b>THEN</b></sub>

### More for your site and docs

- **Forms** with spam protection, sent to your email.
- **Imports:** posts from WordPress, Ghost and Substack, docs from Mintlify, Docusaurus and GitBook.
- **An interactive API reference,** made from your app's own routes.
- **Docs versions,** one for each release.

<sub><b>PLANNED</b></sub>

### Workflows: automate the work around your app

Describe a job in a sentence: track competitors, research leads, test your sign-up after every release. Your agent builds the workflow, tests it on real data and asks before turning it on.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="A workflow's test run on real data, from its prototype with sample data: the graph lights up step by step, 14 items wait for a person, and one AI step shows its settings, what it made, how long it took and what it cost.">
</picture>

- **Results land in your app,** in its own tables, charts and screens, not in another tool's dashboard.
- **Manual until you trust it.** Any step can wait for your yes. Once its runs prove it, you let it run by itself.
- **Every run in plain sight:** what each step read and made, how long it took and what it cost, within the spending limits you set.

Star the repository to follow along, or tell us what you'd build next in [Discussions](https://github.com/buffape/buffape/discussions/categories/ideas).

## Docs

- [The process](docs/PROCESS.md): brief, plan, prototype, build, release.
- [The prototype](docs/PROTOTYPE.md): the app you approve, its data model, and how it becomes the product.
- [Architecture](docs/ARCHITECTURE.md): how the server, the apps and the modules fit.
- [Features and modules](docs/FEATURES.md): what's built in, and how to turn it on.
- [Extensions](docs/EXTENSIONS.md): packages any product can add.
- [The studio](docs/WORKBENCH.md): `ape ui`, step by step.
- [Build with your agent](docs/BUILD_WITH_YOUR_AGENT.md): the twenty agents, how to install and sign in to each.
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
| `@buffcore/analytics` | Usage events: one checked list of events, a collector on SQLite or Postgres, metrics and SVG charts |
| `@buffcore/config` | TypeScript, Biome and Vitest presets, and `defineProduct` |
| `@buffcore/build-agent` | Builds an iOS app on your own Mac, one job at a time |
| `@buffcore/payments` | Extension: plans and one-off payments through Stripe Checkout |
| `@buffcore/feedback` | Extension: members send feedback, the Owner reads it in the console |
| `@buffcore/waitlist` | Extension: a launch page with a waitlist and referral links |
| `@buffcore/affiliates` | Extension: affiliate links and a commission ledger |
| `@buffcore/publish` | Extension: the base of published content: drafts, scheduling, an editor's approval, history, media, menus and sitemaps |
| `@buffcore/site` | Extension: the product's own pages, with home, landing, about and pricing templates |
| `@buffcore/docs` | Extension: documentation with search, `llms.txt` and docs tools over MCP |
| `@buffcore/blog` | Extension: posts, topics, authors, scheduling and an RSS feed |

</details>

## Contributing

We're a small team with limited time to review. Small fixes are welcome. For a feature, start a [discussion](https://github.com/buffape/buffape/discussions/categories/ideas) first, so nobody's work is wasted. Sign off your commits (`git commit -s`). [CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the rules. Questions go to [Discussions](https://github.com/buffape/buffape/discussions) or [Discord](https://discord.gg/5fwtff8hAX).

Want a hand getting started? [Book a free setup call](https://buffape.com/call) and we'll set it up with you.

## Security

Please report a vulnerability privately, never in a public issue: see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Trademarks and forks

The license covers the code, not the names. "BuffApe" and the ape mark are BuffApe's trademarks. Fork freely, and give your fork its own name: [TRADEMARK.md](TRADEMARK.md).
