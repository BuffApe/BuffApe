# Primeiros passos

> Tradução de [docs/GETTING_STARTED.md](GETTING_STARTED.md), na versão com hash 293b8f28.

[English](GETTING_STARTED.md) · [简体中文](GETTING_STARTED.zh-CN.md) · [日本語](GETTING_STARTED.ja.md) · [한국어](GETTING_STARTED.ko.md) · [Français](GETTING_STARTED.fr.md) · **Português (Brasil)** · [Türkçe](GETTING_STARTED.tr.md) · [Русский](GETTING_STARTED.ru.md)

Crie um produto com o BuffApe e rode-o no seu computador em cerca de dez minutos. Quando ele estiver rodando, o [tutorial](TUTORIAL.md) constrói nele uma primeira funcionalidade.

## Do que você precisa

- **Node 24.16 ou mais recente** e **pnpm 9** (`corepack enable` instala o pnpm para você).
- **Docker**, em execução. Ele guarda o Postgres, o Redis e o armazenamento de arquivos do produto durante o desenvolvimento.
- **Git.**
- **Um agente de código, com login feito no seu próprio computador** (opcional para começar, necessário para construir com agentes): Claude Code (`claude auth login`) ou Codex (`codex login`). O BuffApe nunca pede o login do seu agente: o agente o guarda na sua máquina.

## Crie um produto

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create` cria uma pasta nova, `my-app`, com o produto dentro e o primeiro commit dele.
- `pnpm bootstrap` instala as dependências, inicia o Postgres, o Redis e o armazenamento no Docker, aplica as migrações e carrega os dados iniciais.
- `pnpm dev` roda a API, o console de administração e o app web com recarga automática. Pare tudo com `pnpm stop`.

Acrescente `-- --example` ao primeiro comando para ganhar uma pequena funcionalidade de referência (tasks) já ligada à API, ao console e ao app: `npm create @buffcore@latest my-app -- --example`.

## Abra

| O quê | Endereço | Entre com |
|---|---|---|
| O app web | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| O console de administração | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| A API | http://127.0.0.1:4400 | — |
| E-mails que o produto "enviou" | http://127.0.0.1:4400/dev/emails | — |
| O estúdio (`pnpm ape ui`) | http://127.0.0.1:4410 | — |

As duas pessoas são fictícias e são as mesmas em todo produto. Na primeira visita, o console pede ao proprietário que configure a verificação em duas etapas com um app autenticador.

As portas vêm de um bloco de 100 (`44` por padrão, ou seja, 4400–4499). A criação pula um bloco que outro produto deste computador já ocupa, então um segundo produto ganha o seu próprio; para escolher você mesmo: `npm create @buffcore@latest other-app -- --block 45`.

## O estúdio

```sh
pnpm ape ui
```

O estúdio é uma única página que roda os comandos `ape` do seu produto e mostra como cada um foi: a stack, o plano, a verificação de design, os snapshots do protótipo, os builds e as implantações. Ele também abriga um chat com o seu agente de código, trabalhando no seu repositório. [O estúdio](WORKBENCH.md) tem os detalhes.

## O que tem na pasta

```
my-app/
├─ apps/
│  ├─ api/        o servidor: seus módulos, ao lado dos do BuffApe
│  ├─ admin/      o console de administração (React)
│  └─ app/        o app: web, iOS e Android (Expo)
├─ plan/          o briefing, as jornadas, a estrutura e as mudanças que você planeja
├─ design/        o design system: DESIGN.md, o tema, seus componentes
├─ prototype/     o protótipo funcional: dados de exemplo, jornadas, cenas
├─ infra/         Docker para o desenvolvimento e para o servidor
├─ buffcore.config.ts   as configurações do produto: funcionalidades, papéis, agentes
└─ AGENTS.md      as regras que todo agente de código lê primeiro
```

O código é seu. O BuffApe entra como pacotes `@buffcore/*`, que o `pnpm ape upgrade` leva para uma versão nova.

## Comandos do dia a dia

| Comando | O que faz |
|---|---|
| `pnpm dev` / `pnpm stop` | Roda ou para a API, o console e o app |
| `pnpm verify` | Checagem de tipos, lint e testes: a verificação antes de cada commit |
| `pnpm ape ui` | Abre o estúdio |
| `pnpm ape change` | Lista as mudanças do plano; `pnpm ape change <id> --check` roda as verificações de uma delas |
| `pnpm ape prototype snapshot` | Captura cada cena do protótipo no tema claro e no escuro, e as verifica |
| `pnpm ape enable <feature>` | Liga uma funcionalidade (veja [Funcionalidades](FEATURES.md)) |
| `pnpm ape add <extension>` | Adiciona uma extensão (veja [Extensões](EXTENSIONS.md)) |
| `pnpm ape manifest` | Lista o que o produto contém: módulos, rotas, papéis, telas |
| `pnpm ape deploy <server>` | Coloca em produção num servidor preparado por `pnpm ape server setup` |

## Se algo falhar

- **`pnpm bootstrap` não alcança o Postgres ou o Redis:** confira se o Docker está rodando e execute de novo. `pnpm ape dev` diz qual serviço não responde.
- **Uma porta está ocupada:** outro produto ou programa usa o bloco. Crie o produto de novo com `--block`, ou pare o outro.
- **Windows:** use um Docker Desktop recente com WSL 2.

## Próximos passos

- [O tutorial](TUTORIAL.md): construa uma primeira funcionalidade, do plano à produção.
- [Como um produto é feito](PROCESS.md): as cinco etapas por que passa cada mudança.
- [Funcionalidades](FEATURES.md): o que você pode ligar.
