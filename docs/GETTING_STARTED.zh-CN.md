# 快速上手

> 本文翻译自 [docs/GETTING_STARTED.md](GETTING_STARTED.md)，所据英文文件的哈希为 293b8f28。

[English](GETTING_STARTED.md) · **简体中文** · [日本語](GETTING_STARTED.ja.md) · [한국어](GETTING_STARTED.ko.md) · [Français](GETTING_STARTED.fr.md) · [Português (Brasil)](GETTING_STARTED.pt-BR.md) · [Türkçe](GETTING_STARTED.tr.md) · [Русский](GETTING_STARTED.ru.md)

用 BuffApe 做一个产品，并在大约十分钟内让它在你的电脑上跑起来。跑起来之后，[教程](TUTORIAL.md)会带你在里面做出第一个功能。

## 你需要什么

- **Node 24.16 或更新版本**，以及 **pnpm 9**（`corepack enable` 会帮你装好 pnpm）。
- **Docker**，并保持运行。开发期间，产品的 Postgres、Redis 和文件存储都放在里面。
- **Git。**
- **一个在你自己电脑上登录好的编码智能体**（起步时可以没有，用智能体开发时需要）：Claude Code（`claude auth login`）或 Codex（`codex login`）。BuffApe 从不索要你的智能体登录信息：它只保存在你的电脑上。

## 做一个产品

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create` 会新建一个文件夹 `my-app`，里面是产品和它的第一个提交。
- `pnpm bootstrap` 安装依赖，在 Docker 中启动 Postgres、Redis 和存储，执行迁移并载入种子数据。
- `pnpm dev` 以热重载方式运行 API、管理控制台和 Web 应用。用 `pnpm stop` 停止它们。

在第一条命令后加上 `-- --example`，就会得到一个小小的参考功能（tasks），已经接入 API、控制台和应用：`npm create @buffcore@latest my-app -- --example`。

## 打开它

| 内容 | 地址 | 登录账号 |
|---|---|---|
| Web 应用 | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| 管理控制台 | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| API | http://127.0.0.1:4400 | — |
| 产品“发出”的邮件 | http://127.0.0.1:4400/dev/emails | — |
| 工作台（`pnpm ape ui`） | http://127.0.0.1:4410 | — |

这两个人是虚构的，在每个产品中都一样。第一次访问时，控制台会请所有者用身份验证器应用设置两步登录。

端口来自一个 100 个号的区段（默认是 `44`，即 4400–4499）。如果这台电脑上的另一个产品已经占用了某个区段，创建时会跳过它，所以第二个产品会有自己的区段；想自己选：`npm create @buffcore@latest other-app -- --block 45`。

## 工作台

```sh
pnpm ape ui
```

工作台是一个页面，它运行你产品的 `ape` 命令，并显示每一步的结果：技术栈、计划、设计检查、原型的快照、构建和部署。它还提供与你的编码智能体的对话，智能体就在你的仓库里工作。详情见[工作台](WORKBENCH.md)。

## 文件夹里有什么

```
my-app/
├─ apps/
│  ├─ api/        服务器：你的模块，与 BuffApe 的模块并列
│  ├─ admin/      管理控制台（React）
│  └─ app/        应用：Web、iOS 和 Android（Expo）
├─ plan/          产品简介、用户旅程、结构，以及你计划的变更
├─ design/        设计系统：DESIGN.md、主题、你的组件
├─ prototype/     可运行的原型：示例数据、用户旅程、场景
├─ infra/         开发和服务器用的 Docker
├─ buffcore.config.ts   产品的设置：功能、角色、智能体
└─ AGENTS.md      每个编码智能体首先阅读的规则
```

代码属于你自己。BuffApe 以 `@buffcore/*` 包的形式引入，`pnpm ape upgrade` 会把它们升级到新版本。

## 日常命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` / `pnpm stop` | 运行或停止 API、控制台和应用 |
| `pnpm verify` | 类型检查、lint 和测试，每次提交前的检查 |
| `pnpm ape ui` | 打开工作台 |
| `pnpm ape change` | 列出计划中的变更；`pnpm ape change <id> --check` 运行某个变更的检查 |
| `pnpm ape prototype snapshot` | 以浅色和深色截取每个原型场景，并检查它们 |
| `pnpm ape enable <feature>` | 打开一个功能（见[功能](FEATURES.md)） |
| `pnpm ape add <extension>` | 添加一个扩展（见[扩展](EXTENSIONS.md)） |
| `pnpm ape manifest` | 列出产品包含的内容：模块、路由、角色、页面 |
| `pnpm ape deploy <server>` | 上线到一台由 `pnpm ape server setup` 准备好的服务器 |

## 如果出了问题

- **`pnpm bootstrap` 连不上 Postgres 或 Redis：** 确认 Docker 正在运行，然后再运行一次。`pnpm ape dev` 会指出哪个服务没有响应。
- **端口被占用：** 另一个产品或程序在用这个区段。用 `--block` 重新创建产品，或者停掉另一个。
- **Windows：** 使用较新的 Docker Desktop 和 WSL 2。

## 下一步

- [教程](TUTORIAL.md)：做出第一个功能，从计划到部署。
- [产品是怎样做出来的](PROCESS.md)：每个变更都要经过的五个阶段。
- [功能](FEATURES.md)：你可以打开哪些功能。
