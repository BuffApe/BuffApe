# Bien démarrer

> Traduit de [docs/GETTING_STARTED.md](GETTING_STARTED.md), dans sa version de hachage 293b8f28.

[English](GETTING_STARTED.md) · [简体中文](GETTING_STARTED.zh-CN.md) · [日本語](GETTING_STARTED.ja.md) · [한국어](GETTING_STARTED.ko.md) · **Français** · [Português (Brasil)](GETTING_STARTED.pt-BR.md) · [Türkçe](GETTING_STARTED.tr.md) · [Русский](GETTING_STARTED.ru.md)

Créez un produit avec BuffApe et faites-le tourner sur votre ordinateur en une dizaine de minutes. Une fois qu'il tourne, le [tutoriel](TUTORIAL.md) y construit une première fonctionnalité.

## Ce qu'il vous faut

- **Node 24.16 ou plus récent** et **pnpm 9** (`corepack enable` vous donne pnpm).
- **Docker**, lancé. Il héberge le Postgres, le Redis et le stockage de fichiers du produit pendant le développement.
- **Git.**
- **Un agent de code, connecté sur votre propre ordinateur** (facultatif pour commencer, nécessaire pour construire avec des agents) : Claude Code (`claude auth login`) ou Codex (`codex login`). BuffApe ne vous demande jamais les identifiants de votre agent : l'agent les garde sur votre machine.

## Créer un produit

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create` crée un nouveau dossier, `my-app`, avec le produit dedans et son premier commit.
- `pnpm bootstrap` installe les dépendances, démarre Postgres, Redis et le stockage dans Docker, applique les migrations et charge les données de départ.
- `pnpm dev` lance l'API, la console d'administration et l'application web avec rechargement à chaud. Arrêtez-les avec `pnpm stop`.

Ajoutez `-- --example` à la première commande pour obtenir une petite fonctionnalité de référence (tasks) déjà branchée sur l'API, la console et l'application : `npm create @buffcore@latest my-app -- --example`.

## L'ouvrir

| Quoi | Adresse | Se connecter avec |
|---|---|---|
| L'application web | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| La console d'administration | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| L'API | http://127.0.0.1:4400 | — |
| Les e-mails que le produit a « envoyés » | http://127.0.0.1:4400/dev/emails | — |
| Le studio (`pnpm ape ui`) | http://127.0.0.1:4410 | — |

Ces deux personnes sont fictives et identiques dans chaque produit. À la première visite, la console demande au propriétaire de configurer la connexion en deux étapes avec une application d'authentification.

Les ports viennent d'un bloc de 100 (`44` par défaut, donc 4400–4499). La création saute un bloc qu'un autre produit de cet ordinateur occupe déjà, si bien qu'un deuxième produit obtient le sien ; pour le choisir vous-même : `npm create @buffcore@latest other-app -- --block 45`.

## Le studio

```sh
pnpm ape ui
```

Le studio est une seule page qui lance les commandes `ape` de votre produit et montre comment chacune s'est passée : la pile, le plan, la vérification du design, les captures du prototype, les builds et les déploiements. Il accueille aussi une conversation avec votre agent de code, qui travaille dans votre dépôt. [Le studio](WORKBENCH.md) donne les détails.

## Ce que contient le dossier

```
my-app/
├─ apps/
│  ├─ api/        le serveur : vos modules, à côté de ceux de BuffApe
│  ├─ admin/      la console d'administration (React)
│  └─ app/        l'application : web, iOS et Android (Expo)
├─ plan/          le brief, les parcours, la structure et les changements que vous prévoyez
├─ design/        le design system : DESIGN.md, le thème, vos composants
├─ prototype/     le prototype qui fonctionne : données d'exemple, parcours, scènes
├─ infra/         Docker pour le développement et pour le serveur
├─ buffcore.config.ts   les réglages du produit : fonctionnalités, rôles, agents
└─ AGENTS.md      les règles que chaque agent de code lit en premier
```

Votre code vous appartient. BuffApe arrive sous forme de paquets `@buffcore/*`, que `pnpm ape upgrade` fait passer à une nouvelle version.

## Les commandes de tous les jours

| Commande | Ce qu'elle fait |
|---|---|
| `pnpm dev` / `pnpm stop` | Lance ou arrête l'API, la console et l'application |
| `pnpm verify` | Vérification des types, lint et tests : le contrôle avant chaque commit |
| `pnpm ape ui` | Ouvre le studio |
| `pnpm ape change` | Liste les changements du plan ; `pnpm ape change <id> --check` lance les vérifications de l'un d'eux |
| `pnpm ape prototype snapshot` | Capture chaque scène du prototype en clair et en sombre, et les vérifie |
| `pnpm ape enable <feature>` | Active une fonctionnalité (voir [Fonctionnalités](FEATURES.md)) |
| `pnpm ape add <extension>` | Ajoute une extension (voir [Extensions](EXTENSIONS.md)) |
| `pnpm ape manifest` | Liste ce que contient le produit : modules, routes, rôles, écrans |
| `pnpm ape deploy <server>` | Met en production sur un serveur préparé par `pnpm ape server setup` |

## Si quelque chose échoue

- **`pnpm bootstrap` n'arrive pas à joindre Postgres ou Redis :** vérifiez que Docker tourne, puis relancez. `pnpm ape dev` nomme le service qui ne répond pas.
- **Un port est déjà pris :** un autre produit ou programme utilise le bloc. Recréez le produit avec `--block`, ou arrêtez l'autre.
- **Windows :** utilisez un Docker Desktop récent avec WSL 2.

## Et ensuite

- [Le tutoriel](TUTORIAL.md) : construire une première fonctionnalité, du plan au déploiement.
- [Comment un produit est fait](PROCESS.md) : les cinq étapes par lesquelles passe chaque changement.
- [Fonctionnalités](FEATURES.md) : ce que vous pouvez activer.
