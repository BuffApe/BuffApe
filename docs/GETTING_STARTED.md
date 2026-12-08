# Getting started

**English** · [简体中文](GETTING_STARTED.zh-CN.md) · [日本語](GETTING_STARTED.ja.md) · [한국어](GETTING_STARTED.ko.md) · [Français](GETTING_STARTED.fr.md) · [Português (Brasil)](GETTING_STARTED.pt-BR.md) · [Türkçe](GETTING_STARTED.tr.md) · [Русский](GETTING_STARTED.ru.md)

Make a product with BuffApe and run it on your computer in about ten minutes. When it runs, the [tutorial](TUTORIAL.md) builds a first feature in it.

## What you need

- **Node 24.16 or newer** and **pnpm 9** (`corepack enable` gives you pnpm).
- **Docker**, running. It holds the product's Postgres, Redis and file storage during development.
- **Git.**
- **A coding agent, signed in on your own computer** (optional to start, needed to build with agents): Claude Code (`claude auth login`) or Codex (`codex login`). BuffApe never asks for your agent's login: the agent keeps it on your machine.

## Make a product

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create` makes a new folder, `my-app`, with the product inside and its first commit.
- `pnpm bootstrap` installs the dependencies, starts Postgres, Redis and storage in Docker, applies the migrations and loads the seed data.
- `pnpm dev` runs the API, the admin console and the web app with hot reload. Stop them with `pnpm stop`.

Add `-- --example` to the first command to get a small reference feature (tasks) already wired into the API, the console and the app: `npm create @buffcore@latest my-app -- --example`.

## Open it

| What | Address | Sign in with |
|---|---|---|
| The web app | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| The admin console | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| The API | http://127.0.0.1:4400 | — |
| Emails the product "sent" | http://127.0.0.1:4400/dev/emails | — |
| The studio (`pnpm ape ui`) | http://127.0.0.1:4410 | — |

The two people are synthetic and the same in every product. The console asks the Owner to set up two-step sign-in with an authenticator app on the first visit.

The ports come from a block of 100 (`44` by default, so 4400–4499). Create skips a block another product on this computer already claims, so a second product gets its own; to choose one yourself: `npm create @buffcore@latest other-app -- --block 45`.

## The studio

```sh
pnpm ape ui
```

The studio is one page that runs your product's `ape` commands and shows how each went: the stack, the plan, the design check, the prototype's snapshots, builds and deploys. It also hosts a chat with your coding agent, working in your repository. [The studio](WORKBENCH.md) has the details.

## What is in the folder

```
my-app/
├─ apps/
│  ├─ api/        the server: your modules, beside BuffApe's
│  ├─ admin/      the admin console (React)
│  └─ app/        the app: web, iOS and Android (Expo)
├─ plan/          the brief, journeys, structure and the changes you plan
├─ design/        the design system: DESIGN.md, the theme, your components
├─ prototype/     the working prototype: sample data, journeys, scenes
├─ infra/         Docker for development and for the server
├─ buffcore.config.ts   the product's settings: features, roles, agents
└─ AGENTS.md      the rules every coding agent reads first
```

Your code is your own. BuffApe comes in as `@buffcore/*` packages, which `pnpm ape upgrade` moves to a new release.

## Everyday commands

| Command | Does |
|---|---|
| `pnpm dev` / `pnpm stop` | Run or stop the API, console and app |
| `pnpm verify` | Typecheck, lint and test, the check before every commit |
| `pnpm ape ui` | Open the studio |
| `pnpm ape change` | List the plan's changes; `pnpm ape change <id> --check` runs one's checks |
| `pnpm ape prototype snapshot` | Screenshot every prototype scene in light and dark, and check them |
| `pnpm ape enable <feature>` | Turn a feature on (see [Features](FEATURES.md)) |
| `pnpm ape add <extension>` | Add an extension (see [Extensions](EXTENSIONS.md)) |
| `pnpm ape manifest` | List what the product holds: modules, routes, roles, screens |
| `pnpm ape deploy <server>` | Ship to a server that `pnpm ape server setup` prepared |

## If something fails

- **`pnpm bootstrap` cannot reach Postgres or Redis:** check that Docker is running, then run it again. `pnpm ape dev` names the service that does not answer.
- **A port is taken:** another product or program uses the block. Make the product again with `--block`, or stop the other one.
- **Windows:** use a recent Docker Desktop with WSL 2.

## Next

- [The tutorial](TUTORIAL.md): build a first feature, from the plan to a deploy.
- [How a product is made](PROCESS.md): the five stages every change goes through.
- [Features](FEATURES.md): what you can turn on.
