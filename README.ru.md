<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>ОТКРЫТЫЙ КОД · FULL STACK · БЕЗ ПРИВЯЗКИ</b></sub>

# Насколько Buff ваш стек?

### Конструктор приложений с открытым исходным кодом и мускулами.

Дайте Claude Code, Codex и OpenCode полный стек, на котором можно строить: готовые к продакшену приложения для веба, iPhone и Android с админ-панелью для управления ими. Одна кодовая база на TypeScript. Всё ваше.

<table>
<tr>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Веб</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS и Android</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Админ-панель</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Ваши собственные серверы</b></td>
</tr>
</table>

**Ваши агенты. Ваш код. Ваши данные. Ваши правила.**

[Сайт](https://buffape.com) · [Быстрый старт](#быстрый-старт) · [Документация](docs/README.md) · [Пример: Reach](https://github.com/buffape/reach) · [Обсуждения](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Türkçe](README.tr.md) · Русский

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![Лицензия](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="Студия строит небольшое приложение для репетиторов за шесть шагов: бриф, план с первым изменением, стиль на трёх экранах рядом с изученными конкурентами, проверка одобренного прототипа, сборка по нему и релиз, который ждёт решения человека.">
</picture>

Этот репозиторий — весь конструктор приложений целиком: студия, CLI `ape`, админ-консоль и пакеты. Ваш агент начинает с частей, нужных любому приложению, а не с пустой папки.

## Что вы одобрили, то и выходит в релиз

- **Изучено:** ваш агент изучает приложения, которыми ваши клиенты пользуются сегодня, и показывает ваш стиль рядом с ними.
- **Работает:** прототип — это само приложение, на тестовых данных и с той моделью данных, которую оно будет хранить.
- **Сохранено:** сборка выпускает ровно те экраны, которые вы одобрили.

[Как устроен прототип →](docs/PROTOTYPE.md) (на английском)

## Почему BuffApe

- **Без написания кода.** Скажите своими словами, что вам нужно; ваши агенты спланируют, спроектируют, соберут и протестируют.
- **Автопилот или ручное управление.** Пусть агенты работают сами, вплоть до протестированного и влитого изменения, или одобряйте каждый шаг сами. План одобряете вы, а релизы и деньги всегда ждут вас.
- **Процесс разработки уровня enterprise под капотом.** Каждое изменение планируется, тестируется и проверяется до слияния, для любого нового экрана сначала делается прототип, а затем изменение выходит на staging и в продакшен с проверками работоспособности, резервными копиями и откатом.

**Тяжеловесная альтернатива Lovable, Bolt и Replit с открытым исходным кодом.** То, чего не даёт [ни один из десяти сравнённых нами ИИ-конструкторов приложений](https://buffape.com/compare), включая Lovable, Bolt, Replit и v0:

- **Приложения для веба, iPhone и Android с админ-консолью** из одной кодовой базы: люди, роли, двухэтапный вход, журнал аудита, входящие обращения поддержки, платежи и переводы.
- **Весь конструктор бесплатно на вашем компьютере.** Открытый исходный код под Apache-2.0, ничего не нужно арендовать.
- **Ваша собственная ИИ-подписка.** Claude Code, Codex или OpenCode по подписке, за которую вы уже платите, а не кредиты конструктора. BuffApe никогда не запрашивает ваши данные для входа в ИИ-сервис.

## Быстрый старт

Нужны Node 24.16 или новее, pnpm 9 (`npm install -g pnpm@9`), Git и запущенный Docker.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Затем `pnpm ape ui` открывает студию. Агенты используют `npm create --yes @buffcore@latest my-app -- --json`, который отвечает одной строкой JSON и следующими командами.

**Статус:** предварительная версия, 0.8. Работает от начала до конца, но ещё меняется от версии к версии; заметки об обновлении и известные проблемы каждой версии — в [журнале изменений](CHANGELOG.md).

## Что вы получаете

- **Части, нужные любому приложению.** Вход и роли, платежи, почта, хранение файлов, фоновые задачи, админ-консоль, английский и испанский.
- **Только то, что нужно.** Функции выключены, пока ваш план их не включит, а выключенное не попадает в сборку.
- **Деплой на свой сервер.** `ape server setup` готовит чистый сервер Ubuntu, а `ape deploy` выкатывает на него.

## На чём работает

Современный стек на TypeScript от начала до конца, рассчитанный на рост от первого пользователя до реального трафика без переписывания.

| Слой | Что |
|---|---|
| **Язык** | TypeScript (strict) на Node.js 24 LTS, от базы данных до телефона |
| **API** | Fastify 5, со схемами Zod 4, общими для сервера и его клиентов, и спецификацией OpenAPI, построенной по ним |
| **Реальное время** | WebSockets на любом числе экземпляров API: Redis 8 передаёт каждое сообщение экземпляру, который держит сокет, ничего не теряя и не дублируя |
| **Данные** | PostgreSQL 18, с pgvector для эмбеддингов и встроенным полнотекстовым поиском; миграции MikroORM 7, вверх и вниз |
| **Фоновые задачи** | Очередь в Postgres (`SKIP LOCKED`): задача фиксируется вместе с записью, которая её вызвала, и несколько воркеров безопасно делят её между собой |
| **Приложения** | Expo и React Native с React 19: одна кодовая база для iOS, Android и веба. Админ-консоль — на React и Vite |
| **Вход** | Better Auth: passkeys, двухфакторная аутентификация, Apple и Google, а также OAuth 2.1 для других приложений и ИИ-агентов через MCP |
| **Файлы** | Любое S3-совместимое хранилище |
| **ИИ** | Один модуль `ai` для каждого вызова модели, за ним Anthropic, OpenAI и Google; смена модели — это настройка |
| **В продакшене** | Docker и Caddy, с HTTPS, на любом Linux-сервере; проверки работоспособности, структурированные логи, резервные копии и откат встроены |

Каждый провайдер скрыт за интерфейсом, так что ничто вас не привязывает, и всё работает на сервере, который принадлежит вам.

## Запуск

| Адрес | Что это |
|---|---|
| `http://127.0.0.1:4400` | API и письма для разработки на `/dev/emails` |
| `http://127.0.0.1:4401` | Админ-консоль. Войдите как `owner@example.test` / `owner-dev-password` |
| `http://127.0.0.1:4402` | Веб-приложение. Войдите как `member@example.test` / `member-dev-password` |
| `http://127.0.0.1:4410` | Студия, через `pnpm ape ui` |

Это тестовые аккаунты только для разработки. Чтобы строить с агентом, сначала войдите в него на своём компьютере: `claude auth login` или `codex login`. Затем следуйте [руководству по началу работы](docs/GETTING_STARTED.md) или соберите первую функцию по [туториалу](docs/TUTORIAL.md) (на английском).

## Сделано на BuffApe

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="Общий почтовый ящик BuffApe Reach из его прототипа, с тестовыми данными.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** — почта для основателей и небольших команд: общий ящик, новости для тех, кто подписался, и ИИ, который сортирует письма и пишет черновики. Мы строим его на BuffApe, открыто. Его прототип — это то же приложение, с 925 сценами, каждая проверена в светлой и тёмной теме; его [тестовые записи](https://github.com/buffape/reach/tree/main/prototype/data) — это модель данных, по которой идёт сборка.

## В чём подвох?

Его нет. BuffApe — бесплатное ПО с открытым исходным кодом под Apache-2.0. BuffApe Cloud, который появится позже, — это BuffApe, которым управляем мы, для тех, кто не хочет администрировать серверы. BuffApe в любом случае остаётся бесплатным и открытым.

## Документация

Документация на английском: [процесс](docs/PROCESS.md), [прототип](docs/PROTOTYPE.md), [архитектура](docs/ARCHITECTURE.md), [функции и модули](docs/FEATURES.md), [расширения](docs/EXTENSIONS.md), [студия](docs/WORKBENCH.md) и [релизы и обновления](docs/RELEASES_AND_UPGRADES.md). [Вся документация](docs/README.md) · Для агентов: [llms.txt](llms.txt)

## Участие в разработке

Мы небольшая команда, и времени на ревью у нас немного. Небольшие исправления приветствуются. Для новой функции сначала откройте [обсуждение](https://github.com/buffape/buffape/discussions/categories/ideas), чтобы ничья работа не пропала зря. Подписывайте коммиты (`git commit -s`). В [CONTRIBUTING.md](CONTRIBUTING.md) — настройка и правила. Вопросы — в [Обсуждения](https://github.com/buffape/buffape/discussions) или в [Discord](https://discord.gg/5fwtff8hAX).

Нужна помощь со стартом? [Запишитесь на бесплатный созвон](https://buffape.com/call), и мы всё настроим вместе с вами.

## Безопасность

Сообщайте об уязвимостях приватно, никогда в публичном issue: см. [SECURITY.md](SECURITY.md).

## Лицензия

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Товарные знаки и форки

Лицензия распространяется на код, а не на названия. «BuffApe» и логотип с обезьяной — товарные знаки BuffApe. Форкайте свободно, но дайте своему форку собственное название: [TRADEMARK.md](TRADEMARK.md).
