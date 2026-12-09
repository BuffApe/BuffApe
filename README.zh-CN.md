<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>开源 · 全栈 · 不被锁定</b></sub>

# 你的技术栈够 Buff 吗？

### 有肌肉的开源应用构建器。

给 Claude Code、Codex 和 OpenCode 一套完整的全栈底座：构建达到生产级的 Web、iPhone 和 Android 应用，并自带运营它们的管理后台。一套 TypeScript 代码库，全部归你所有。

<table>
<tr>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS 和 Android</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>管理后台</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>你自己的服务器</b></td>
</tr>
</table>

**你的智能体。你的代码。你的数据。你的规则。**

[官网](https://buffape.com) · [快速开始](#快速开始) · [文档](docs/README.md) · [示例：Reach](https://github.com/buffape/reach) · [讨论区](https://github.com/buffape/buffape/discussions)

[English](README.md) · 中文 · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![许可证](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="工作室用六步构建一个小型家教应用：需求简报、计划及其第一个改动、三个界面的外观与它研究过的竞品并排展示、试用已批准的原型、按原型构建，以及一次等待人来确认的发布。">
</picture>

这个仓库就是完整的应用构建器：工作室、`ape` CLI、管理后台和各个包。你的智能体从每个应用都需要的基础部件起步，而不是一个空文件夹。

## 你批准什么，就上线什么

- **有调研**：你的智能体会研究你的客户现在用的应用，并把你的设计和它们并排展示。
- **能运行**：原型就是应用本身，用示例数据运行，并带有它将存储的数据模型。
- **不走样**：构建出来的就是你批准的那些界面，一模一样。

[原型如何运作 →](docs/PROTOTYPE.md)（英文）

## 为什么选 BuffApe

- **无需写代码**。用大白话说出你想要什么，你的智能体负责规划、设计、构建和测试。
- **自动驾驶，或由你掌舵**。让智能体自主工作，一直做到一个经过测试、已合并的改动；或者每一步都由你亲自批准。计划由你批准，发布和花钱永远等你点头。
- **底层是企业级的开发生命周期**。每个改动在合并前都经过规划、测试和检查，新界面先做原型；之后发布到 staging 和生产环境，自带健康检查、备份和回滚。

**Lovable、Bolt 和 Replit 的重量级开源替代品。** 在[我们对比过的十款 AI 应用构建器](https://buffape.com/compare)中（包括 Lovable、Bolt、Replit 和 v0），没有一款能给你这些：

- **Web、iPhone 和 Android 应用，外加管理后台**，出自同一套代码：成员、角色、两步验证登录、审计日志、客服收件箱、支付和多语言翻译。
- **完整的构建器，在你自己的电脑上免费使用**。基于 Apache-2.0 开源，无需租用任何东西。
- **用你自己的 AI 套餐**。Claude Code、Codex 或 OpenCode，用你已经付费的订阅，而不是构建器的点数。BuffApe 从不索要你的 AI 登录信息。

## 快速开始

你需要 Node 24.16 或更高版本、pnpm 9（`npm install -g pnpm@9`）、Git，以及正在运行的 Docker。

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

然后运行 `pnpm ape ui` 打开工作室。智能体使用 `npm create --yes @buffcore@latest my-app -- --json`，它会返回一行 JSON 和接下来要运行的命令。

**状态**：预发布，目前为 0.8。它已能端到端跑通，但版本之间仍会变化；每个版本的升级说明和已知问题都在[更新日志](CHANGELOG.md)里。

## 你能得到什么

- **每个应用都需要的部件**。登录和角色、支付、邮件、文件存储、后台任务、管理后台，以及英文和西班牙文。
- **只用你需要的**。功能默认关闭，直到你的计划将其开启；关闭的功能不会进入你的构建产物。
- **部署到你自己的服务器**。`ape server setup` 会配置一台全新的 Ubuntu 服务器，`ape deploy` 负责把应用发布上去。

## 技术栈

一套从头到尾的现代 TypeScript 技术栈，可以从第一个用户一路支撑到真实流量，无需重写。

| 层 | 内容 |
|---|---|
| **语言** | TypeScript（strict）运行在 Node.js 24 LTS 上，从数据库到手机端 |
| **API** | Fastify 5，服务端与客户端共享 Zod 4 schema，并由它们生成 OpenAPI 规范 |
| **实时** | WebSockets，可跨任意数量的 API 实例：Redis 8 把每条消息交给持有该 socket 的实例，不丢失、不重复 |
| **数据** | PostgreSQL 18，用 pgvector 存储 embeddings，内置全文搜索；MikroORM 7 迁移，支持升级和回退 |
| **后台任务** | 基于 Postgres 的队列（`SKIP LOCKED`）：任务与触发它的写入一起提交，多个 worker 可以安全地共享 |
| **应用** | Expo 和 React Native，搭配 React 19：一套代码覆盖 iOS、Android 和 Web。管理后台使用 React 和 Vite |
| **登录** | Better Auth：passkeys、双因素认证、Apple 和 Google 登录，以及面向其他应用和通过 MCP 接入的 AI 智能体的 OAuth 2.1 |
| **文件** | 任何兼容 S3 的存储 |
| **AI** | 所有模型调用都经过同一个 `ai` 模块，背后是 Anthropic、OpenAI 和 Google；换模型只需改一个设置 |
| **运行** | Docker 和 Caddy，带 HTTPS，可运行在任何 Linux 服务器上；内置健康检查、结构化日志、备份和回滚 |

每个服务商都在接口之后，不会被任何一家锁定，而且一切都运行在你自己的服务器上。

## 运行起来

| 地址 | 内容 |
|---|---|
| `http://127.0.0.1:4400` | API，开发环境邮件在 `/dev/emails` |
| `http://127.0.0.1:4401` | 管理后台。用 `owner@example.test` / `owner-dev-password` 登录 |
| `http://127.0.0.1:4402` | Web 应用。用 `member@example.test` / `member-dev-password` 登录 |
| `http://127.0.0.1:4410` | 工作室，通过 `pnpm ape ui` 打开 |

这些是仅供开发使用的示例账号。要用智能体构建，先在你的电脑上让它登录：`claude auth login` 或 `codex login`。然后按照[入门指南](docs/GETTING_STARTED.md)操作，或者跟着[教程](docs/TUTORIAL.md)构建第一个功能（均为英文）。

## 用 BuffApe 构建

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="BuffApe Reach 的共享收件箱，来自它的原型，使用示例数据。">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** 是为创始人和小团队打造的邮件工具：共享收件箱、向注册用户发送动态，以及帮你分拣和起草邮件的 AI。我们正在用 BuffApe 公开构建它。它的原型就是同一个应用，有 925 个场景，每个都在浅色和深色模式下检查过；它的[示例记录](https://github.com/buffape/reach/tree/main/prototype/data)就是其构建所遵循的数据模型。

## 有什么坑吗？

没有。BuffApe 基于 Apache-2.0 免费开源。BuffApe Cloud 稍后推出，由我们替你运行 BuffApe，适合不想自己管服务器的人。无论如何，BuffApe 都会保持免费和开源。

## 接下来

这是我们接下来要做的，按这个顺序。三项都会出现在这里，基于 Apache-2.0 免费提供。

<sub><b>进行中</b></sub>

### 用你已经喜欢的智能体来构建

用你喜欢、并且已经在付费的智能体；有更好的出来时随时切换，代码不用搬。也可以给每项工作分配各自的智能体：一个做规划，一个写代码，第三个检查成果。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/agents-dark.webp">
  <img src=".github/readme/agents-light.webp" width="820" alt="二十个编程智能体。Claude Code、Codex 和 OpenCode 现已可用；GitHub Copilot CLI、Cursor、Gemini CLI、Antigravity、Amp、Cline、Kilo Code、Goose、Kiro CLI、Qwen Code、Kimi Code、Auggie、Factory Droid、Qoder CLI、CodeBuddy Code、Grok Build 和 Muse Code 即将到来。">
</picture>

Claude Code、Codex 和 OpenCode 现在就能用。其余的通过开放的 Agent Client Protocol（ACP）接入，每一个都会明确标出我们是否亲自测试过。

<sub><b>下一个</b></sub>

### 你的网站、博客和文档，交给你的智能体打理

每个活动的落地页、博客和文档，都用你应用自己的风格，存放在它自己的数据库里。用你的智能体搭建，再用你的智能体运营。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="示例产品 Riverbend Dental，使用它自己的风格：一个春季活动的落地页、一篇博客文章和帮助文档。">
</picture>

- **每一页都符合品牌。** 你的智能体一次设计好区块和模板，每个页面、文章和文档都由它们构成。
- **发布无需部署。** 在管理后台撰写、定时和发布内容，每次修改都记录在历史中。
- **用任何智能体来运营。** 让你的智能体起草文章、修改文档或上线活动页面，通过你应用自己的 MCP，只拥有你授予的权限。
- **容易被找到。** 快速的页面、站点地图、分享卡片和 RSS，文档还能被 AI 工具以 Markdown 和 `llms.txt` 读取。

<sub><b>计划中</b></sub>

### 工作流：把应用周边的工作自动化

用一句话描述一项工作：追踪竞品、调研潜在客户、每次发布后测试注册流程。你的智能体搭建工作流，用真实数据测试，并在启用前先问你。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="一个工作流在真实数据上的测试运行，来自其使用示例数据的原型：流程图逐步亮起，14 项等待人工处理，一个 AI 步骤显示它的设置、产出、耗时和花费。">
</picture>

- **结果直接进入你的应用，** 存进它自己的表格、图表和页面，而不是另一个工具的仪表盘。
- **在你信任之前保持手动。** 任何一步都可以等你点头。等运行结果证明它可靠，再让它自动运行。
- **每次运行一目了然：** 每一步读了什么、产出了什么、用了多久、花了多少钱，都在你设定的花费上限之内。

给仓库点个 Star 关注进展，或者在[讨论区](https://github.com/buffape/buffape/discussions/categories/ideas)告诉我们你会用它们做什么。

## 文档

文档为英文：[流程](docs/PROCESS.md)、[原型](docs/PROTOTYPE.md)、[架构](docs/ARCHITECTURE.md)、[功能和模块](docs/FEATURES.md)、[扩展](docs/EXTENSIONS.md)、[工作室](docs/WORKBENCH.md)以及[版本与升级](docs/RELEASES_AND_UPGRADES.md)。[全部文档](docs/README.md) · 面向智能体：[llms.txt](llms.txt)

## 参与贡献

我们是个小团队，审阅时间有限。欢迎小修复。如果是新功能，请先发起一个[讨论](https://github.com/buffape/buffape/discussions/categories/ideas)，免得大家白费功夫。请为你的提交签名（`git commit -s`）。[CONTRIBUTING.md](CONTRIBUTING.md) 里有环境配置和规则。有问题请到[讨论区](https://github.com/buffape/buffape/discussions)或 [Discord](https://discord.gg/5fwtff8hAX)。

想要有人帮你上手？[预约一次免费的配置通话](https://buffape.com/call)，我们会和你一起把它搭起来。

## 安全

请私下报告漏洞，切勿发在公开 issue 中：参见 [SECURITY.md](SECURITY.md)。

## 许可证

[Apache-2.0](LICENSE)。© 2026 BuffApe。

## 商标与分支

许可证涵盖的是代码，而不是名称。“BuffApe”和猿猴标志是 BuffApe 的商标。欢迎自由 fork，但请给你的 fork 起一个自己的名字：[TRADEMARK.md](TRADEMARK.md)。
