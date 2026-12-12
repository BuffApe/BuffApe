<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>BUFFAPE · FULL STACK · БЕЗ ПРИВЯЗКИ</b></sub>

# Альтернатива Lovable, Bolt и Replit с открытым исходным кодом.

### Создавайте красивые приложения, готовые к продакшену, за недели, а не за месяцы.

Дайте Claude Code, Codex или любому из ещё 18 агентов для программирования полный стек, на котором можно строить: приложения для веба, iPhone и Android, ваш сайт, документацию и блог, а также админ-панель, чтобы управлять всем этим. Одна кодовая база на TypeScript. Всё ваше.

<table>
<tr>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Веб</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS и Android</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/content-dark.svg"><img src=".github/readme/icons/content-light.svg" width="36" height="36" alt=""></picture><br><b>Сайт, документация и блог</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Админ-панель</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Ваши собственные серверы</b></td>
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

То, чего не даёт [ни один из десяти сравнённых нами ИИ-конструкторов приложений](https://buffape.com/compare), включая Lovable, Bolt, Replit и v0:

- **Приложения для веба, iPhone и Android с админ-консолью** из одной кодовой базы: люди, роли, двухэтапный вход, журнал аудита, входящие обращения поддержки, платежи и переводы.
- **Весь конструктор бесплатно на вашем компьютере.** Открытый исходный код под Apache-2.0, ничего не нужно арендовать.
- **Ваша собственная ИИ-подписка.** Claude Code, Codex, GitHub Copilot или любой из двадцати агентов для программирования по тарифу, за который вы уже платите, а не кредиты конструктора. BuffApe никогда не запрашивает ваши данные для входа в ИИ-сервис.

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

- **Части, нужные любому приложению.** Вход и роли, платежи, почта, хранение файлов, фоновые задачи и админ-консоль, а вход, экраны аккаунта и письма — на девяти языках.
- **Только то, что нужно.** Функции выключены, пока ваш план их не включит, а выключенное не попадает в сборку.
- **Деплой на свой сервер.** `ape server setup` готовит чистый сервер Ubuntu, а `ape deploy` выкатывает на него.

### Работайте с агентом, который вам уже нравится

Используйте агента, который вам нравится и за которого вы уже платите, а когда выйдет лучше, переходите на него, не перенося код. Или дайте каждой задаче своего агента: один планирует, другой пишет код, третий проверяет работу.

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

Claude Code, Codex и OpenCode работают напрямую, остальные семнадцать — через открытый протокол Agent Client Protocol (ACP). Мы сами проверили Claude Code, Codex и Antigravity, а студия прямо говорит, какие из остальных мы ещё не проверяли. Автопилот пока работает на Claude Code, Codex или OpenCode. [Настройте своего агента →](docs/BUILD_WITH_YOUR_AGENT.md) (на английском)

### Ваш сайт, блог и документация под управлением вашего агента

Добавьте лендинги, блог и документацию в стиле вашего приложения, которые хранятся в его собственной базе данных: `ape add @buffcore/site`, `@buffcore/blog` или `@buffcore/docs`. Создайте всё с агентом. А потом управляйте с агентом.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Riverbend Dental, пример продукта, в собственном стиле: лендинг весенней кампании, статья в блоге и справочная документация.">
</picture>

- **Каждая страница в вашем стиле.** Агент один раз проектирует блоки и шаблоны. Из них собирается каждая страница, статья и документ.
- **Публикация без деплоя.** Пишите, планируйте и публикуйте из админ-панели, при желании с одобрением редактора; каждая версия сохраняется в истории.
- **Управляйте из любого агента.** Попросите своего агента написать черновик статьи, поправить документ или запустить страницу кампании через MCP вашего же приложения и только с теми правами, которые вы ему дали.
- **Легко найти.** Быстрые страницы, которые рендерятся на сервере, на всех языках вашего приложения, с картами сайта, карточками для соцсетей и RSS, а документацию ИИ-инструменты читают как Markdown и `llms.txt`.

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

Это тестовые аккаунты только для разработки. Чтобы строить с агентом, сначала войдите в него на своём компьютере: `claude auth login`, `codex login` или [любой из двадцати](docs/BUILD_WITH_YOUR_AGENT.md). Затем следуйте [руководству по началу работы](docs/GETTING_STARTED.md) или соберите первую функцию по [туториалу](docs/TUTORIAL.md) (на английском).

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

## Что дальше

Что мы строим дальше, в таком порядке. Всё это появится здесь, бесплатно, под Apache-2.0.

<sub><b>СЛЕДУЮЩЕЕ</b></sub>

### Проектируйте сайт так же, как проектируете приложение

Ваш агент изучает сайты, которые посещают ваши клиенты, готовит рядом с ними черновики ваших лендингов, блога и документации в стиле вашего приложения, а вы одобряете их в студии, прежде чем что-либо будет опубликовано.

<sub><b>ЗАТЕМ</b></sub>

### Больше для сайта и документации

- **Формы** с защитой от спама, которые приходят вам на почту.
- **Импорт:** статьи из WordPress, Ghost и Substack, документация из Mintlify, Docusaurus и GitBook.
- **Интерактивный справочник по API,** построенный по маршрутам вашего приложения.
- **Версии документации,** по одной на каждый релиз.

<sub><b>В ПЛАНАХ</b></sub>

### Рабочие процессы: автоматизируйте работу вокруг приложения

Опишите задачу одним предложением: следить за конкурентами, искать потенциальных клиентов, проверять регистрацию после каждого релиза. Агент соберёт рабочий процесс, проверит его на реальных данных и спросит вас, прежде чем включить.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="Тестовый запуск рабочего процесса на реальных данных, из прототипа с примерами данных: граф загорается шаг за шагом, 14 элементов ждут человека, а шаг ИИ показывает свои настройки, что он сделал, сколько времени это заняло и сколько стоило.">
</picture>

- **Результаты попадают в ваше приложение:** в его собственные таблицы, графики и экраны, а не в панель другого сервиса.
- **Вручную, пока вы не доверяете.** Любой шаг может ждать вашего «да». Когда запуски это подтвердят, вы разрешаете ему работать самостоятельно.
- **Каждый запуск на виду:** что каждый шаг прочитал и сделал, сколько времени это заняло и сколько стоило, в пределах лимитов расходов, которые задаёте вы.

Поставьте звезду репозиторию, чтобы следить за новостями, или расскажите, что бы вы построили дальше, в [Обсуждениях](https://github.com/buffape/buffape/discussions/categories/ideas).

## Документация

Документация на английском: [процесс](docs/PROCESS.md), [прототип](docs/PROTOTYPE.md), [архитектура](docs/ARCHITECTURE.md), [функции и модули](docs/FEATURES.md), [расширения](docs/EXTENSIONS.md), [студия](docs/WORKBENCH.md), [работа с вашим агентом](docs/BUILD_WITH_YOUR_AGENT.md) и [релизы и обновления](docs/RELEASES_AND_UPGRADES.md). [Вся документация](docs/README.md) · Для агентов: [llms.txt](llms.txt)

## Участие в разработке

Мы небольшая команда, и времени на ревью у нас немного. Небольшие исправления приветствуются. Для новой функции сначала откройте [обсуждение](https://github.com/buffape/buffape/discussions/categories/ideas), чтобы ничья работа не пропала зря. Подписывайте коммиты (`git commit -s`). В [CONTRIBUTING.md](CONTRIBUTING.md) — настройка и правила. Вопросы — в [Обсуждения](https://github.com/buffape/buffape/discussions) или в [Discord](https://discord.gg/5fwtff8hAX).

Нужна помощь со стартом? [Запишитесь на бесплатный созвон](https://buffape.com/call), и мы всё настроим вместе с вами.

## Безопасность

Сообщайте об уязвимостях приватно, никогда в публичном issue: см. [SECURITY.md](SECURITY.md).

## Лицензия

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Товарные знаки и форки

Лицензия распространяется на код, а не на названия. «BuffApe» и логотип с обезьяной — товарные знаки BuffApe. Форкайте свободно, но дайте своему форку собственное название: [TRADEMARK.md](TRADEMARK.md).
