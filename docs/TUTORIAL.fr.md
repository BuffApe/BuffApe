# Tutoriel : votre première fonctionnalité

> Traduit de [docs/TUTORIAL.md](TUTORIAL.md), dans sa version de hachage 6d15f9cf.

[English](TUTORIAL.md) · [简体中文](TUTORIAL.zh-CN.md) · [日本語](TUTORIAL.ja.md) · [한국어](TUTORIAL.ko.md) · **Français** · [Português (Brasil)](TUTORIAL.pt-BR.md) · [Türkçe](TUTORIAL.tr.md) · [Русский](TUTORIAL.ru.md)

Vous allez créer une petite application de cours particuliers et lui donner une fonctionnalité : **les membres réservent un cours**. En chemin, vous passerez par toutes les étapes d'un changement BuffApe : le brief, un changement planifié, un prototype que vous approuvez, le build, les vérifications et un déploiement.

Chaque étape se fait de deux façons : **avec un agent** (Claude Code ou Codex, dans la conversation du studio ou dans votre terminal) et **à la main**. L'agent suit les mêmes skills que vous pouvez lire, vous pouvez donc mélanger les deux.

Avant de commencer, suivez une fois [Bien démarrer](GETTING_STARTED.md) jusqu'au bout, pour que Node, pnpm et Docker soient prêts.

## 1 · Créer le produit

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example` ajoute la fonctionnalité de référence, `tasks`. C'est une table, des routes pour les membres et les opérateurs, un écran de console et un écran d'application, en anglais et en espagnol, avec des tests. Vous construirez `lessons` de la même façon, alors gardez-la ouverte comme modèle : `apps/api/src/modules/tasks/`.

Ouvrez l'application sur http://127.0.0.1:4402 (`member@example.test` / `member-dev-password`) et la console sur http://127.0.0.1:4401 (`owner@example.test` / `owner-dev-password`). Dans un autre terminal, ouvrez le studio :

```sh
pnpm ape ui
```

## 2 · Écrire le brief

Le brief est une page à laquelle chaque décision ultérieure est confrontée. Ouvrez `plan/brief.md` et remplacez les questions par vos réponses. Pour ce tutoriel :

```markdown
## The idea
Un petit service de cours particuliers où les familles réservent des cours individuels avec un tuteur.

## Who it is for
Des parents qui réservent des cours pour leurs enfants. Ils ne toléreront ni double réservation
ni réservation non confirmée.

## The jobs
1. Voir les créneaux de cours libres.
2. En réserver un, et le voir dans mes réservations.
3. (Tuteur) Publier les créneaux où je peux enseigner.
```

**Avec un agent :** dans la conversation du studio, demandez « Aide-moi à écrire le brief d'un petit service de cours particuliers ». L'agent pose des questions et écrit `plan/brief.md` avec vous.

Écrivez aussi ce que le produit ne fera pas dans `plan/not-this.md` (par exemple : « Pas de paiements dans le premier jalon »). Un agent vérifie chaque changement planifié par rapport à ces deux fichiers.

## 3 · Planifier le changement

Un changement, c'est un fichier dans `plan/changes/`. Ajoutez un jalon à `plan/roadmap.md` :

```markdown
## Families can book a lesson
Un parent voit les créneaux libres et en réserve un.

- C-001 Lesson booking
```

Puis créez `plan/changes/C-001-lesson-booking.md` :

```markdown
---
id: C-001
title: Lesson booking
milestone: Families can book a lesson
type: feature
dependsOn: []
touches:
  modules: [lessons]
  screens: ['/lessons', Lessons]
  tables: [lesson]
  services: []
doneWhen:
  - pnpm verify
  - pnpm ape prototype snapshot --scene lessons
---

## Goal
Un membre voit les créneaux de cours libres et en réserve un ; un opérateur publie des créneaux.

## Scope (what it uses, what it builds)
Utilise la connexion et les rôles. Construit le module `lessons`, un écran d'application et un écran de console.

## Screens
L'écran Lessons de l'application : les créneaux libres, un bouton Réserver, mes réservations. L'écran Lessons de la console.

## What the person using it will ask
« Mon cours est-il confirmé ? » « Puis-je voir ce que j'ai réservé ? »

## Data
Un cours : une heure de début, une durée, et le membre qui l'a réservé (vide tant qu'il est libre).
```

Vérifiez-le :

```sh
pnpm ape change           # chaque changement, avec tout problème d'en-tête nommé
pnpm ape change C-001     # ce changement, sa branche, et ce qu'il touche (nouveau ou existant)
```

**Avec un agent :** « Planifie le premier jalon à partir du brief. » Il écrit la feuille de route et les fichiers de changement avec le skill `ape-plan-change`, et lance les mêmes vérifications.

## 4 · Prototyper les écrans

Dans BuffApe, un écran est approuvé sous forme de prototype avant d'être construit. Le prototype affiche les **vraies vues** du produit avec des données d'exemple : les écrans que vous approuvez sont donc ceux qui seront mis en production. Le prototype vit dans `prototype/` : les enregistrements d'exemple dans `store.ts`, les états nommés dans `seeds.ts`, les parcours dans `journeys.ts`.

**Avec un agent :** « Dessine les écrans de C-001 dans le prototype. » Il suit le skill `ape-prototype` : une vue par écran dans `apps/app/src/screens/` et `apps/admin/src/`, des cours d'exemple dans le store, et une scène pour chaque état (créneaux libres, un réservé, plus aucun).

**À la main :** copiez les vues de tasks (`apps/app/src/screens/TasksView.tsx`, `apps/admin/src/TasksScreen.tsx`) sous les noms `LessonsView.tsx` et `LessonsScreen.tsx`, ajoutez une liste `lessons` à `prototype/store.ts`, et ajoutez les scènes à côté de celles de tasks.

Prenez ensuite les captures (avec `pnpm dev` lancé) :

```sh
pnpm ape prototype snapshot --scene lessons
```

Il capture chaque scène en clair et en sombre et lance les vérifications du prototype ([Le prototype](PROTOTYPE.md) les énumère). Regardez les images dans la page Prototype du studio. Quand elles sont bonnes, enregistrez une version et approuvez-la :

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

L'approbation revient à une personne : `approve` ne s'exécute que dans votre propre terminal, jamais dans celui d'un agent.

## 5 · Le construire

Branchez maintenant les vues approuvées sur de vraies données. Les étapes, chacune calquée sur un fichier de `tasks` :

1. **Entité :** `apps/api/src/modules/lessons/entity.ts`, la table `lesson` (`apps/api/src/modules/tasks/entity.ts`).
2. **Manifeste :** `apps/api/src/modules/lessons/manifest.ts`, puis ajoutez le module à `apps/api/src/app.ts`.
3. **Migration :** `pnpm ape migrate create lessons init`, lisez son `up` et son `down`, puis `pnpm ape migrate`.
4. **Contrat :** `contract.ts`, le cours comme objet Zod et une route par action (lister, réserver, publier).
5. **Routes et rôles :** `routes.ts`. Un membre ne peut réserver qu'un cours libre, et seulement pour lui-même ; publier exige un rôle d'opérateur.
6. **Écran de console :** alimentez `LessonsScreen` depuis la route et enregistrez-le dans `apps/admin/src/main.tsx`.
7. **Écran d'application :** la route `apps/app/src/app/lessons.tsx` alimente `LessonsView` ; Home y renvoie.
8. **Les mots :** chaque texte passe par `t()`, en anglais (`en.ts`) et en espagnol (`es.json`).
9. **Tests :** qui peut appeler chaque route, une réservation refusée (déjà prise), et les vues.

**Avec un agent :** « Construis C-001. » Il suit le skill `ape-add-feature`, les mêmes dix étapes, et lance les vérifications ci-dessous.

## 6 · Le vérifier

```sh
pnpm ape change C-001 --check   # lance les commandes doneWhen du changement
pnpm ape manifest               # le module lessons, ses routes, rôles et écrans
pnpm verify                     # types, lint, tests
```

Ce que le studio affiche comme terminé vient de ces vérifications, pas de la parole de l'agent. Faites le commit avec l'id du changement dans un trailer, pour que le studio relie le travail au changement :

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

Réservez un cours dans l'application sur http://127.0.0.1:4402 pour le voir fonctionner.

## 7 · Le déployer

Il vous faut un serveur Ubuntu nu (24.04 ou plus récent) joignable en SSH, et un nom de domaine qui pointe vers lui. Ici, le serveur est `deploy@203.0.113.10`.

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker, HTTPS, un pare-feu, Postgres, Redis, sauvegardes
pnpm ape deploy deploy@203.0.113.10         # build depuis le commit, sauvegarde, migration, redémarrage, contrôle de santé
```

Si la nouvelle version échoue à son contrôle de santé, `ape deploy` remet la précédente en place. Après le premier déploiement, créez le premier propriétaire et activez un service d'e-mail, comme le décrit le `README.md` du produit (« On a server »).

Gardez le déploiement comme une étape humaine : laissez les agents construire et vérifier, et lancez `ape deploy` vous-même.

## Pour aller plus loin

- [Comment un produit est fait](PROCESS.md) : les cinq étapes en entier.
- [Fonctionnalités](FEATURES.md) : paiements, IA, notifications push, analytique et plus encore, chacune avec un `pnpm ape enable`.
- [Extensions](EXTENSIONS.md) : ajouter des paquets écrits par d'autres, ou écrire les vôtres.
- [Le prototype](PROTOTYPE.md) et [le studio](WORKBENCH.md).
- [Identité et accès](IDENTITY_ACCESS.md) : comptes, rôles et droits.
