# BuffApe docs

BuffApe (the `@buffcore/*` packages and the `ape` CLI) is an open-source way to build a real product with AI agents: web, iOS and Android from one codebase, with sign-in, roles, an admin console, email, jobs and two languages built in, and payments one command away. Your agents plan, prototype and build; the checks say what is done.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

An agent makes one with no questions: `npm create --yes @buffcore@latest my-app -- --json` prints one JSON line with the exact next commands.

You need Node 24.16 or newer, pnpm 9, Docker and Git. The API runs on 4400, the admin console on 4401, the app on 4402, and the studio (`pnpm ape ui`) on 4410.

## Start here

- [Getting started](GETTING_STARTED.md): make a product and run it, in about ten minutes.
- [Tutorial](TUTORIAL.md): your first feature, from the brief to a deploy.
- [How a product is made](PROCESS.md): the five stages every change goes through.

## Build your product

- [Features](FEATURES.md): what you can turn on, and what each needs.
- [Modules and the manifest](MODULES.md): how a feature is put together on the server.
- [Data model](DATA_MODEL.md): the core tables, and how a product adds its own.
- [Identity and access](IDENTITY_ACCESS.md): accounts, members, roles, rights and sign-in.
- [Extensions](EXTENSIONS.md): add packages others wrote, or write and share your own.
- [Theming and UI](THEMING_AND_UI.md): tokens, themes, components and your design system.
- [Localization](LOCALIZATION.md): catalogs, `t()`, `Intl` and the translation workflow.
- [Admin console](ADMIN_SHELL.md): the console's sections, and adding your own screens.
- [Real-time](REALTIME.md): live sessions over WebSockets.
- [Content pipeline](CONTENT_PIPELINE.md): content that is drafted, checked, approved and published.
- [Events and analytics](EVENTS_ANALYTICS.md): typed events and first-party dashboards.

## Work with agents

- [Build with your agent](BUILD_WITH_YOUR_AGENT.md): the coding agents a product works with, how to install, sign in and start each.
- [AI-native tooling](AI_NATIVE.md): the CLI, the development MCP server and the skills agents read.
- [The studio](WORKBENCH.md): `pnpm ape ui`, the page that runs your product's commands and your agent's chat.
- [The prototype](PROTOTYPE.md): approved screens are the screens that ship.
- [AI gateway](AI_GATEWAY.md): AI in your product, by purpose, with limits, logs and checks.
- [Automating the business](AUTOMATION.md): the inbox, autonomy dials and playbooks.
- [Connecting apps and agents](CONNECT.md): one action through the console, the API, MCP and agents.

## Ship and run it

- [Releases and upgrades](RELEASES_AND_UPGRADES.md): how BuffApe ships, and how a product moves to a new release.
- [Privacy and security](PRIVACY_SECURITY.md): sensitive data, retention, exports and deletion.
- Deploying: `pnpm ape server setup` and `pnpm ape deploy`, in the [tutorial](TUTORIAL.md#7--deploy-it) and the `ape-deploy` skill.

## Work on BuffApe itself

- [Architecture](ARCHITECTURE.md): what belongs in BuffApe and how it fits together.
- [Monorepo](MONOREPO.md): the repository, its packages and its commands.
- [Testing](TESTING.md): fixtures, coverage and the checks.
- [Tech stack](TECH_STACK.md) and [dependencies](DEPENDENCIES.md): what BuffApe is built on, and why.
- [Contributing](../CONTRIBUTING.md) and the [agent entry point](../llms.txt).
