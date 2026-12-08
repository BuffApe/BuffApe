# Tutorial: sua primeira funcionalidade

> Tradução de [docs/TUTORIAL.md](TUTORIAL.md), na versão com hash 6d15f9cf.

[English](TUTORIAL.md) · [简体中文](TUTORIAL.zh-CN.md) · [日本語](TUTORIAL.ja.md) · [한국어](TUTORIAL.ko.md) · [Français](TUTORIAL.fr.md) · **Português (Brasil)** · [Türkçe](TUTORIAL.tr.md) · [Русский](TUTORIAL.ru.md)

Você vai criar um pequeno app de aulas particulares e dar a ele uma funcionalidade: **membros agendam uma aula**. No caminho, você vai usar todas as etapas por que passa uma mudança no BuffApe: o briefing, uma mudança planejada, um protótipo que você aprova, o build, as verificações e uma implantação.

Cada passo mostra dois jeitos: **com um agente** (Claude Code ou Codex, no chat do estúdio ou no seu terminal) e **à mão**. O agente segue as mesmas skills que você pode ler, então dá para misturar os dois.

Antes de começar, siga [Primeiros passos](GETTING_STARTED.md) uma vez até o fim, para que Node, pnpm e Docker estejam prontos.

## 1 · Crie o produto

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example` adiciona a funcionalidade de referência, `tasks`. É uma tabela, rotas para membros e operadores, uma tela de console e uma tela de app, em inglês e espanhol, com testes. Você vai construir `lessons` do mesmo jeito, então mantenha-a aberta como modelo: `apps/api/src/modules/tasks/`.

Abra o app em http://127.0.0.1:4402 (`member@example.test` / `member-dev-password`) e o console em http://127.0.0.1:4401 (`owner@example.test` / `owner-dev-password`). Em outro terminal, abra o estúdio:

```sh
pnpm ape ui
```

## 2 · Escreva o briefing

O briefing é uma página contra a qual toda decisão posterior é testada. Abra `plan/brief.md` e troque as perguntas por respostas. Para este tutorial:

```markdown
## The idea
Um pequeno serviço de aulas particulares em que famílias agendam aulas individuais com um professor.

## Who it is for
Pais que agendam aulas para os filhos. Eles não vão tolerar agendamentos duplicados
nem um agendamento que não seja confirmado.

## The jobs
1. Ver os horários de aula livres.
2. Agendar um e vê-lo nos meus agendamentos.
3. (Professor) Publicar os horários em que posso dar aula.
```

**Com um agente:** no chat do estúdio, peça "Me ajude a escrever o briefing de um pequeno serviço de aulas particulares". O agente faz perguntas e escreve `plan/brief.md` com você.

Escreva também o que o produto não vai fazer em `plan/not-this.md` (por exemplo: "Sem pagamentos no primeiro marco"). Um agente confere cada mudança planejada com esses dois arquivos.

## 3 · Planeje a mudança

Uma mudança é um arquivo em `plan/changes/`. Adicione um marco a `plan/roadmap.md`:

```markdown
## Families can book a lesson
Um pai ou uma mãe vê os horários livres e agenda um.

- C-001 Lesson booking
```

Depois crie `plan/changes/C-001-lesson-booking.md`:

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
Um membro vê os horários de aula livres e agenda um; um operador publica horários.

## Scope (what it uses, what it builds)
Usa login e papéis. Constrói o módulo `lessons`, uma tela de app e uma tela de console.

## Screens
A tela Lessons do app: horários livres, um botão Agendar, meus agendamentos. A tela Lessons do console.

## What the person using it will ask
"Minha aula está confirmada?" "Consigo ver o que agendei?"

## Data
Uma aula: um horário de início, uma duração e o membro que a agendou (vazio enquanto está livre).
```

Verifique:

```sh
pnpm ape change           # todas as mudanças, com qualquer problema de cabeçalho apontado
pnpm ape change C-001     # esta mudança, o branch dela e o que ela toca (novo ou existente)
```

**Com um agente:** "Planeje o primeiro marco a partir do briefing." Ele escreve o roadmap e os arquivos de mudança com a skill `ape-plan-change` e roda as mesmas verificações.

## 4 · Faça o protótipo das telas

No BuffApe, uma tela é aprovada como protótipo antes de ser construída. O protótipo renderiza as **views reais** do produto com dados de exemplo, então as telas que você aprova são as que vão para produção. O protótipo fica em `prototype/`: os registros de exemplo em `store.ts`, os estados nomeados em `seeds.ts`, as jornadas em `journeys.ts`.

**Com um agente:** "Desenhe as telas de C-001 no protótipo." Ele segue a skill `ape-prototype`: uma view por tela em `apps/app/src/screens/` e `apps/admin/src/`, aulas de exemplo no store e uma cena para cada estado (horários livres, um agendado, nenhum sobrando).

**À mão:** copie as views de tasks (`apps/app/src/screens/TasksView.tsx`, `apps/admin/src/TasksScreen.tsx`) como `LessonsView.tsx` e `LessonsScreen.tsx`, adicione uma lista `lessons` a `prototype/store.ts` e adicione as cenas ao lado das de tasks.

Depois tire os snapshots (com o `pnpm dev` rodando):

```sh
pnpm ape prototype snapshot --scene lessons
```

Ele captura cada cena no tema claro e no escuro e roda as verificações do protótipo ([O protótipo](PROTOTYPE.md) as lista). Veja as imagens na página Prototype do estúdio. Quando estiverem certas, registre uma versão e aprove-a:

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

A aprovação é de uma pessoa: `approve` só roda no seu próprio terminal, nunca no de um agente.

## 5 · Construa

Agora ligue as views aprovadas a dados reais. Os passos, cada um seguindo um arquivo de `tasks` como modelo:

1. **Entidade:** `apps/api/src/modules/lessons/entity.ts`, a tabela `lesson` (`apps/api/src/modules/tasks/entity.ts`).
2. **Manifesto:** `apps/api/src/modules/lessons/manifest.ts`, depois adicione o módulo a `apps/api/src/app.ts`.
3. **Migração:** `pnpm ape migrate create lessons init`, leia o `up` e o `down` dela, depois `pnpm ape migrate`.
4. **Contrato:** `contract.ts`, a aula como um objeto Zod e uma rota por ação (listar, agendar, publicar).
5. **Rotas e papéis:** `routes.ts`. Um membro só pode agendar uma aula livre, e só para si mesmo; publicar exige um papel de operador.
6. **Tela do console:** alimente `LessonsScreen` a partir da rota e registre-a em `apps/admin/src/main.tsx`.
7. **Tela do app:** a rota `apps/app/src/app/lessons.tsx` alimenta `LessonsView`; a Home leva até ela.
8. **Textos:** toda string passa por `t()`, em inglês (`en.ts`) e espanhol (`es.json`).
9. **Testes:** quem pode chamar cada rota, um agendamento recusado (horário já ocupado) e as views.

**Com um agente:** "Construa C-001." Ele segue a skill `ape-add-feature`, os mesmos dez passos, e roda as verificações abaixo.

## 6 · Verifique

```sh
pnpm ape change C-001 --check   # roda os comandos doneWhen da mudança
pnpm ape manifest               # o módulo lessons, suas rotas, papéis e telas
pnpm verify                     # checagem de tipos, lint, testes
```

O que o estúdio mostra como pronto vem dessas verificações, não da palavra do agente. Faça o commit com o id da mudança num trailer, para que o estúdio ligue o trabalho à mudança:

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

Agende uma aula no app em http://127.0.0.1:4402 para vê-lo funcionar.

## 7 · Coloque em produção

Você precisa de um servidor Ubuntu limpo (24.04 ou mais recente) que você alcance por SSH, e de um domínio apontando para ele. Aqui o servidor é `deploy@203.0.113.10`.

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker, HTTPS, um firewall, Postgres, Redis, backups
pnpm ape deploy deploy@203.0.113.10         # build a partir do commit, backup, migração, reinício, verificação de integridade
```

Se a versão nova falhar na verificação de integridade, o `ape deploy` coloca a anterior de volta. Depois da primeira implantação, crie o primeiro proprietário e ligue um serviço de e-mail, como descreve o próprio `README.md` do produto ("On a server").

Deixe a implantação a cargo de uma pessoa: deixe os agentes construírem e verificarem, e rode `ape deploy` você mesmo.

## Para onde ir agora

- [Como um produto é feito](PROCESS.md): as cinco etapas por completo.
- [Funcionalidades](FEATURES.md): pagamentos, IA, push, analytics e mais, cada uma com um `pnpm ape enable`.
- [Extensões](EXTENSIONS.md): adicione pacotes que outros escreveram, ou escreva os seus.
- [O protótipo](PROTOTYPE.md) e [o estúdio](WORKBENCH.md).
- [Identidade e acesso](IDENTITY_ACCESS.md): contas, papéis e direitos.
