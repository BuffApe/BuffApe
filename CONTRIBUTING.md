# Contributing to BuffApe

Thank you for helping. BuffApe is small on purpose: before adding anything, read the simplicity test in [AGENTS.md](AGENTS.md#1-keep-it-simple).

## How we work

We're a small team with limited time to review, so:

- **Small fixes are welcome** as pull requests: a bug, a typo, a missing test, a clearer error.
- **For a feature, start a [discussion](https://github.com/buffape/buffape/discussions/categories/ideas) first** and wait for an answer before writing code. Most ideas belong in a product or an extension rather than in BuffApe, and it's better to learn that before the work is done.
- **Questions** go to [Discussions](https://github.com/buffape/buffape/discussions) or [Discord](https://discord.gg/5fwtff8hAX), not issues.
- **Bugs** go in an [issue](https://github.com/buffape/buffape/issues/new/choose), with the shortest steps that show it.

## Sign-off

Sign off every commit (`git commit -s`). It certifies the [Developer Certificate of Origin](https://developercertificate.org/): that you wrote the change or have the right to submit it. Contributions are licensed under Apache-2.0, like the rest of BuffApe.

## Set up

You need Node 24.16 or newer, pnpm 9, Docker and Git.

```sh
cp apps/playground/.env.example apps/playground/.env
pnpm bootstrap # install, start Postgres, Redis and storage, migrate, seed
pnpm dev       # the playground
```

[docs/MONOREPO.md](docs/MONOREPO.md) shows the layout.

## The rules

They live in [AGENTS.md](AGENTS.md), for people and AI agents alike. The main ones: keep it simple, general services only (a feature for one product lives in that product), every user-facing string through `t()`, and small files with one job each.

## Before a pull request

- `pnpm verify` passes (types, lint and file sizes, tests with coverage floors). New behavior comes with tests.
- Every user-visible change has a line in [CHANGELOG.md](CHANGELOG.md). Anything that breaks a product also gets upgrade notes there.
- A change to screens or looks comes with its prototype snapshot ([docs/PROTOTYPE.md](docs/PROTOTYPE.md)).
- No secrets, `.env` files or database dumps are included.

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) says.
