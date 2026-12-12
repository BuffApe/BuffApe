<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>BUFFAPE · FULL STACK · SANS VERROUILLAGE</b></sub>

# L'alternative open source à Lovable, Bolt et Replit.

### Créez de belles apps prêtes pour la production en quelques semaines, pas en quelques mois.

Donnez à Claude Code, Codex ou n'importe lequel des 18 autres agents de code une stack complète sur laquelle construire : des apps pour le web, l'iPhone et Android, votre site, votre documentation et votre blog, et un tableau de bord d'administration pour piloter le tout. Une seule base de code TypeScript. Tout est à vous.

<table>
<tr>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS et Android</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/content-dark.svg"><img src=".github/readme/icons/content-light.svg" width="36" height="36" alt=""></picture><br><b>Site, doc et blog</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Tableau de bord d'administration</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Vos propres serveurs</b></td>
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

Ce qu'[aucun des dix générateurs d'apps IA que nous avons comparés](https://buffape.com/compare), dont Lovable, Bolt, Replit et v0, ne vous offre :

- **Des apps web, iPhone et Android avec une console d'administration**, à partir d'une seule base de code : personnes, rôles, connexion en deux étapes, journal d'audit, boîte de support, paiements et traductions.
- **Le générateur complet, gratuit sur votre propre ordinateur.** Open source sous Apache-2.0, sans rien à louer.
- **Votre propre abonnement IA.** Claude Code, Codex, GitHub Copilot ou n'importe lequel des vingt agents de code, avec l'abonnement que vous payez déjà, pas les crédits d'un générateur. BuffApe ne vous demande jamais vos identifiants IA.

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

- **Les briques dont toute app a besoin.** Connexion et rôles, paiements, e-mail, stockage de fichiers, tâches de fond et une console d'administration, avec la connexion, les écrans de compte et les e-mails en neuf langues.
- **N'utilisez que ce dont vous avez besoin.** Les fonctionnalités restent désactivées jusqu'à ce que votre plan les active, et ce qui est désactivé reste hors de votre build.
- **Déployez sur votre propre serveur.** `ape server setup` prépare un serveur Ubuntu vierge, et `ape deploy` y livre votre app.

### Construisez avec l'agent que vous aimez déjà

Utilisez l'agent que vous aimez et que vous payez déjà, et changez-en quand un meilleur sort, sans déplacer votre code. Ou confiez chaque tâche à son propre agent : l'un planifie, un autre construit, un troisième vérifie le travail.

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

Claude Code, Codex et OpenCode fonctionnent directement ; les dix-sept autres passent par le protocole ouvert Agent Client Protocol (ACP). Nous avons testé nous-mêmes Claude Code, Codex et Antigravity, et le studio indique clairement lesquels des autres nous n'avons pas testés. Le pilote automatique fonctionne pour l'instant avec Claude Code, Codex ou OpenCode. [Configurez votre agent →](docs/BUILD_WITH_YOUR_AGENT.md) (en anglais)

### Votre site, votre blog et votre documentation, pilotés par votre agent

Ajoutez des landing pages, un blog et une documentation dans le style de votre app, stockés dans sa base de données : `ape add @buffcore/site`, `@buffcore/blog` ou `@buffcore/docs`. Construisez-le avec votre agent. Puis pilotez-le avec votre agent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Riverbend Dental, un produit d'exemple, dans son propre style : la landing page d'une campagne de printemps, un article de blog et sa documentation d'aide.">
</picture>

- **Fidèle à votre marque, partout.** Votre agent conçoit les blocs et les modèles une fois. Chaque page, article et document est construit avec eux.
- **Publiez sans déployer.** Rédigez, planifiez et publiez depuis votre tableau de bord d'administration, avec la validation d'un éditeur si vous le souhaitez et chaque version dans l'historique.
- **Pilotez-le depuis n'importe quel agent.** Demandez au vôtre de rédiger un article, de corriger une page de documentation ou de lancer la page d'une campagne, via le MCP de votre propre app, avec uniquement les droits que vous lui donnez.
- **Facile à trouver.** Des pages rapides rendues côté serveur, dans toutes les langues que parle votre app, avec des sitemaps, des cartes de partage et un flux RSS, et une documentation que les outils d'IA lisent en Markdown et `llms.txt`.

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

Ce sont des comptes d'exemple, réservés au développement. Pour construire avec un agent, connectez-le d'abord sur votre ordinateur : `claude auth login`, `codex login`, ou [n'importe lequel des vingt](docs/BUILD_WITH_YOUR_AGENT.md). Suivez ensuite le [guide de démarrage](docs/GETTING_STARTED.md), ou construisez une première fonctionnalité avec le [tutoriel](docs/TUTORIAL.md) (en anglais).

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

Ce que nous construisons ensuite, dans cet ordre. Tout arrive ici, gratuit sous Apache-2.0.

<sub><b>PROCHAINE ÉTAPE</b></sub>

### Concevez votre site comme vous concevez votre app

Votre agent étudie les sites que vos clients visitent, prépare vos landing pages, votre blog et votre documentation dans le style de votre app à côté d'eux, et vous les validez dans le studio avant toute mise en ligne.

<sub><b>ENSUITE</b></sub>

### Plus pour votre site et votre documentation

- **Des formulaires** avec protection anti-spam, envoyés à votre adresse e-mail.
- **Imports :** des articles depuis WordPress, Ghost et Substack, de la documentation depuis Mintlify, Docusaurus et GitBook.
- **Une référence d'API interactive,** générée à partir des routes de votre app.
- **Des versions de la documentation,** une pour chaque version de votre app.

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

Mettez une étoile au dépôt pour suivre l'avancée, ou dites-nous ce que vous construiriez ensuite dans les [Discussions](https://github.com/buffape/buffape/discussions/categories/ideas).

## Documentation

La documentation est en anglais : [le processus](docs/PROCESS.md), [le prototype](docs/PROTOTYPE.md), [l'architecture](docs/ARCHITECTURE.md), [fonctionnalités et modules](docs/FEATURES.md), [extensions](docs/EXTENSIONS.md), [le studio](docs/WORKBENCH.md), [construire avec votre agent](docs/BUILD_WITH_YOUR_AGENT.md) et [versions et mises à jour](docs/RELEASES_AND_UPGRADES.md). [Toute la documentation](docs/README.md) · Pour les agents : [llms.txt](llms.txt)

## Contribuer

Nous sommes une petite équipe avec peu de temps pour relire. Les petites corrections sont les bienvenues. Pour une fonctionnalité, ouvrez d'abord une [discussion](https://github.com/buffape/buffape/discussions/categories/ideas), pour que personne ne travaille pour rien. Signez vos commits (`git commit -s`). [CONTRIBUTING.md](CONTRIBUTING.md) décrit l'installation et les règles. Les questions vont dans [Discussions](https://github.com/buffape/buffape/discussions) ou sur [Discord](https://discord.gg/5fwtff8hAX).

Besoin d'un coup de main pour démarrer ? [Réservez un appel d'installation gratuit](https://buffape.com/call) et nous l'installons avec vous.

## Sécurité

Signalez toute vulnérabilité en privé, jamais dans une issue publique : voir [SECURITY.md](SECURITY.md).

## Licence

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Marques et forks

La licence couvre le code, pas les noms. « BuffApe » et le logo du singe sont des marques de BuffApe. Forkez librement, et donnez à votre fork son propre nom : [TRADEMARK.md](TRADEMARK.md).
