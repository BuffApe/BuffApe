# {{name}}

A BuffCore product. Its rules and plan are in [AGENTS.md](AGENTS.md), and the skill for each kind of job is in `.claude/skills/` (start with `ape-plan-change`).

Before the first plan, if idea or journey notes are in one sibling folder, replace `../<folder>` in `{"permissions":{"additionalDirectories":["../<folder>"]}}` with that folder and merge it into the git-ignored `.claude/settings.local.json` yourself, keeping existing settings. This lets Claude Code read and change files in that folder. Or wait: after a refused read, the agent panel offers Allow this folder.

## Run it

```
pnpm bootstrap # install, start Postgres and Redis, migrate, seed
pnpm dev       # API on http://127.0.0.1:{{block}}00, admin console on {{block}}01, web app on {{block}}02
pnpm ape ui    # {{studioAddress}}
pnpm stop      # stop them
pnpm check     # typecheck and tests of what changed, lint (while working, before a merge)
pnpm verify    # everything, forced (before a ship; ape deploy runs it)
```

Optional features stay off until the plan turns them on. The console's in-app assistant is one: `pnpm ape enable assistant` (it brings `ai` and `automation`; asks need an AI key).

`pnpm ape ui` opens the studio: one page that runs the product's `ape` commands (the stack, the plan and design checks, the prototype's snapshot, builds, deploy) and shows how each went.

## Sign in (development)

`pnpm bootstrap` seeds two synthetic people, the same in every BuffCore product:

- **The Owner,** `owner@example.test` / `owner-dev-password`, in the admin console (`http://127.0.0.1:{{block}}01`). The first visit sets up two-step sign-in with an authenticator app.
- **A member,** `member@example.test` / `member-dev-password`, in the web app (`http://127.0.0.1:{{block}}02`).

Emails the product "sends" in development (sign-up and sign-in codes) are at `http://127.0.0.1:{{block}}00/dev/emails`. A server has no such page: it needs an email service on (below).

## On a server

`pnpm ape server setup <server>` and `pnpm ape deploy <server>` put the product on one (the `ape-deploy` skill has the steps). The settings file's `APE_ENV` says what the server is: `staging` (`--env .env.staging`) for a server you try the product on, a lab or a test server; no `APE_ENV` (production) for the one real people sign up on.

After the first deploy, once:

1. **The first Owner:** `ssh -t <server> sudo docker compose -f /srv/{{name}}/compose.yml run --rm ape owner add <your email>` asks for your password (never type it on a command line). Then sign in to the console at the server's address and set up two-step sign-in with an authenticator app.
2. **An email service:** sign-up, sign-in and reset codes go by email. In the console, Admin › Services, turn on Resend (its API key and the from address); until then nobody can finish signing up.
