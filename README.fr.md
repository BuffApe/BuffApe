<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>OPEN SOURCE · FULL STACK · SANS VERROUILLAGE</b></sub>

# Votre stack est-elle assez Buff ?

### Le générateur d'apps open source qui a du muscle.

Donnez à Claude Code, Codex et OpenCode une stack complète sur laquelle construire : des apps prêtes pour la production sur le web, l'iPhone et Android, avec un tableau de bord d'administration pour les piloter. Une seule base de code TypeScript. Tout est à vous.

<table>
<tr>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS et Android</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Tableau de bord d'administration</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Vos propres serveurs</b></td>
</tr>
</table>

**Vos agents. Votre code. Vos données. Vos règles.**

[Site web](https://buffape.com) · [Démarrage rapide](#démarrage-rapide) · [Documentation](docs/README.md) · [Exemple : Reach](https://github.com/buffape/reach) · [Discussions](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · Français · [Português](README.pt.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![Licence](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="Le studio construit une petite app de soutien scolaire en six étapes : le brief, le plan avec son premier changement, le style sur trois écrans à côté des concurrents étudiés, l'essai du prototype validé, la construction à partir de celui-ci, et une mise en production qui attend une personne.">
</picture>

Ce dépôt contient tout le générateur d'apps : le studio, la CLI `ape`, la console d'administration et les paquets. Votre agent part des briques dont toute app a besoin, pas d'un dossier vide.

## Ce que vous validez est ce qui est livré

- **Étudié :** votre agent analyse les apps que vos clients utilisent aujourd'hui et vous montre votre style à côté d'elles.
- **Fonctionnel :** le prototype est l'app elle-même, qui tourne sur des données d'exemple, avec le modèle de données qu'elle stockera.
- **Fidèle :** la version construite livre exactement les écrans que vous avez validés.

[Comment fonctionne le prototype →](docs/PROTOTYPE.md) (en anglais)

## Pourquoi BuffApe

- **Aucun code à écrire.** Dites ce que vous voulez avec vos mots ; vos agents le planifient, le conçoivent, le construisent et le testent.
- **Pilote automatique, ou vous aux commandes.** Laissez vos agents travailler seuls, jusqu'à un changement testé et fusionné, ou validez chaque étape vous-même. Vous validez le plan, et les mises en production et l'argent vous attendent toujours.
- **Un cycle de développement prêt pour l'entreprise, sous le capot.** Chaque changement est planifié, testé et vérifié avant d'être fusionné, avec d'abord un prototype pour tout nouvel écran, puis livré en staging et en production avec contrôles de santé, sauvegardes et retour arrière.

**L'alternative open source poids lourd à Lovable, Bolt et Replit.** Ce qu'[aucun des dix générateurs d'apps IA que nous avons comparés](https://buffape.com/compare), dont Lovable, Bolt, Replit et v0, ne vous offre :

- **Des apps web, iPhone et Android avec une console d'administration**, à partir d'une seule base de code : personnes, rôles, connexion en deux étapes, journal d'audit, boîte de support, paiements et traductions.
- **Le générateur complet, gratuit sur votre propre ordinateur.** Open source sous Apache-2.0, sans rien à louer.
- **Votre propre abonnement IA.** Claude Code, Codex ou OpenCode avec l'abonnement que vous payez déjà, pas les crédits d'un générateur. BuffApe ne vous demande jamais vos identifiants IA.

## Démarrage rapide

Il vous faut Node 24.16 ou plus récent, pnpm 9 (`npm install -g pnpm@9`), Git et Docker en marche.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Ensuite, `pnpm ape ui` ouvre le studio. Les agents utilisent `npm create --yes @buffcore@latest my-app -- --json`, qui répond par une ligne de JSON et les commandes suivantes.

**Statut :** préversion, en 0.8. Tout fonctionne de bout en bout, et cela change encore d'une version à l'autre ; les notes de mise à jour et les problèmes connus de chaque version sont dans le [journal des modifications](CHANGELOG.md).

## Ce qui est inclus

- **Les briques dont toute app a besoin.** Connexion et rôles, paiements, e-mail, stockage de fichiers, tâches de fond, une console d'administration, et l'anglais et l'espagnol.
- **N'utilisez que ce dont vous avez besoin.** Les fonctionnalités restent désactivées jusqu'à ce que votre plan les active, et ce qui est désactivé reste hors de votre build.
- **Déployez sur votre propre serveur.** `ape server setup` prépare un serveur Ubuntu vierge, et `ape deploy` y livre votre app.

## Sur quoi ça tourne

Une stack TypeScript moderne de bout en bout, faite pour grandir de votre premier utilisateur jusqu'à un vrai trafic sans tout réécrire.

| Couche | Quoi |
|---|---|
| **Langage** | TypeScript (strict) sur Node.js 24 LTS, de la base de données au téléphone |
| **API** | Fastify 5, avec des schémas Zod 4 partagés par le serveur et ses clients, et une spécification OpenAPI générée à partir d'eux |
| **Temps réel** | WebSockets sur autant d'instances de l'API que vous en lancez : Redis 8 remet chaque message à l'instance qui détient le socket, sans perte ni doublon |
| **Données** | PostgreSQL 18, avec pgvector pour les embeddings et la recherche plein texte intégrée ; migrations MikroORM 7, montantes et descendantes |
| **Tâches de fond** | Une file d'attente dans Postgres (`SKIP LOCKED`) : une tâche est validée avec l'écriture qui l'a déclenchée, et plusieurs workers se la partagent en toute sécurité |
| **Apps** | Expo et React Native avec React 19 : une seule base de code pour iOS, Android et le web. La console d'administration est en React et Vite |
| **Connexion** | Better Auth : passkeys, double authentification, Apple et Google, et OAuth 2.1 pour d'autres apps et des agents IA via MCP |
| **Fichiers** | N'importe quel stockage compatible S3 |
| **IA** | Un seul module `ai` pour chaque appel à un modèle, avec Anthropic, OpenAI et Google derrière ; changer de modèle n'est qu'un réglage |
| **En production** | Docker et Caddy, avec HTTPS, sur n'importe quel serveur Linux ; contrôles de santé, logs structurés, sauvegardes et retour arrière intégrés |

Chaque fournisseur se trouve derrière une interface, donc rien ne vous enferme, et tout tourne sur un serveur qui vous appartient.

## Lancez-le

| Adresse | Quoi |
|---|---|
| `http://127.0.0.1:4400` | L'API, et les e-mails de développement sur `/dev/emails` |
| `http://127.0.0.1:4401` | La console d'administration. Connectez-vous avec `owner@example.test` / `owner-dev-password` |
| `http://127.0.0.1:4402` | L'app web. Connectez-vous avec `member@example.test` / `member-dev-password` |
| `http://127.0.0.1:4410` | Le studio, via `pnpm ape ui` |

Ce sont des comptes d'exemple, réservés au développement. Pour construire avec un agent, connectez-le d'abord sur votre ordinateur : `claude auth login` ou `codex login`. Suivez ensuite le [guide de démarrage](docs/GETTING_STARTED.md), ou construisez une première fonctionnalité avec le [tutoriel](docs/TUTORIAL.md) (en anglais).

## Construit avec BuffApe

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="La boîte de réception partagée de BuffApe Reach, tirée de son prototype, avec des données d'exemple.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** est l'e-mail des fondateurs et des petites équipes : une boîte de réception partagée, des nouvelles pour les personnes inscrites, et une IA qui trie et rédige. Nous le construisons avec BuffApe, en public. Son prototype est la même app, avec 925 scènes, chacune vérifiée en clair et en sombre ; ses [données d'exemple](https://github.com/buffape/reach/tree/main/prototype/data) sont le modèle de données que suit sa construction.

## Où est le piège ?

Il n'y en a pas. BuffApe est gratuit et open source sous Apache-2.0. BuffApe Cloud, prévu plus tard, c'est BuffApe géré pour vous, pour ceux qui préfèrent ne pas administrer de serveurs. BuffApe reste gratuit et ouvert dans tous les cas.

## La suite

Ce que nous construisons ensuite, dans cet ordre. Les trois arrivent ici, gratuits sous Apache-2.0.

<sub><b>EN COURS</b></sub>

### Construisez avec l'agent que vous aimez déjà

Utilisez l'agent que vous aimez et que vous payez déjà, et changez-en quand un meilleur sort, sans déplacer votre code. Ou confiez chaque tâche à son propre agent : l'un planifie, un autre construit, un troisième vérifie le travail.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/agents-dark.webp">
  <img src=".github/readme/agents-light.webp" width="820" alt="Vingt agents de code. Claude Code, Codex et OpenCode fonctionnent aujourd'hui ; GitHub Copilot CLI, Cursor, Gemini CLI, Antigravity, Amp, Cline, Kilo Code, Goose, Kiro CLI, Qwen Code, Kimi Code, Auggie, Factory Droid, Qoder CLI, CodeBuddy Code, Grok Build et Muse Code arrivent.">
</picture>

Claude Code, Codex et OpenCode fonctionnent aujourd'hui. Les autres arrivent via le protocole ouvert Agent Client Protocol (ACP), et chacun indique clairement si nous l'avons testé nous-mêmes.

<sub><b>ENSUITE</b></sub>

### Votre site, votre blog et votre documentation, pilotés par votre agent

Des landing pages pour chaque campagne, un blog et une documentation, dans le style de votre app et stockés dans sa base de données. Construisez-le avec votre agent. Puis pilotez-le avec votre agent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Riverbend Dental, un produit d'exemple, dans son propre style : la landing page d'une campagne de printemps, un article de blog et sa documentation d'aide.">
</picture>

- **Fidèle à votre marque, partout.** Votre agent conçoit les blocs et les modèles une fois. Chaque page, article et document est construit avec eux.
- **Publiez sans déployer.** Rédigez, planifiez et publiez depuis votre tableau de bord d'administration, avec chaque modification dans l'historique.
- **Pilotez-le depuis n'importe quel agent.** Demandez au vôtre de rédiger un article, de corriger une page de documentation ou de lancer la page d'une campagne, via le MCP de votre propre app, avec uniquement les droits que vous lui donnez.
- **Facile à trouver.** Des pages rapides, des sitemaps, des cartes de partage et un flux RSS, et une documentation que les outils d'IA lisent en Markdown et `llms.txt`.

<sub><b>PRÉVU</b></sub>

### Workflows : automatisez le travail autour de votre app

Décrivez une tâche en une phrase : suivre la concurrence, rechercher des prospects, tester votre inscription après chaque version. Votre agent construit le workflow, le teste sur des données réelles et vous demande avant de l'activer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="Le test d'un workflow sur des données réelles, tiré de son prototype avec des données d'exemple : le graphe s'allume étape par étape, 14 éléments attendent une personne, et une étape d'IA montre ses réglages, ce qu'elle a produit, sa durée et son coût.">
</picture>

- **Les résultats arrivent dans votre app,** dans ses propres tables, graphiques et écrans, pas dans le tableau de bord d'un autre outil.
- **Manuel tant que vous n'avez pas confiance.** Chaque étape peut attendre votre accord. Quand ses exécutions l'ont prouvé, vous la laissez tourner seule.
- **Chaque exécution, en toute transparence :** ce que chaque étape a lu et produit, combien de temps elle a pris et ce qu'elle a coûté, dans les limites de dépense que vous fixez.

Mettez une étoile au dépôt pour suivre l'avancée, ou dites-nous ce que vous construiriez avec dans les [Discussions](https://github.com/buffape/buffape/discussions/categories/ideas).

## Documentation

La documentation est en anglais : [le processus](docs/PROCESS.md), [le prototype](docs/PROTOTYPE.md), [l'architecture](docs/ARCHITECTURE.md), [fonctionnalités et modules](docs/FEATURES.md), [extensions](docs/EXTENSIONS.md), [le studio](docs/WORKBENCH.md) et [versions et mises à jour](docs/RELEASES_AND_UPGRADES.md). [Toute la documentation](docs/README.md) · Pour les agents : [llms.txt](llms.txt)

## Contribuer

Nous sommes une petite équipe avec peu de temps pour relire. Les petites corrections sont les bienvenues. Pour une fonctionnalité, ouvrez d'abord une [discussion](https://github.com/buffape/buffape/discussions/categories/ideas), pour que personne ne travaille pour rien. Signez vos commits (`git commit -s`). [CONTRIBUTING.md](CONTRIBUTING.md) décrit l'installation et les règles. Les questions vont dans [Discussions](https://github.com/buffape/buffape/discussions) ou sur [Discord](https://discord.gg/5fwtff8hAX).

Besoin d'un coup de main pour démarrer ? [Réservez un appel d'installation gratuit](https://buffape.com/call) et nous l'installons avec vous.

## Sécurité

Signalez toute vulnérabilité en privé, jamais dans une issue publique : voir [SECURITY.md](SECURITY.md).

## Licence

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Marques et forks

La licence couvre le code, pas les noms. « BuffApe » et le logo du singe sont des marques de BuffApe. Forkez librement, et donnez à votre fork son propre nom : [TRADEMARK.md](TRADEMARK.md).
