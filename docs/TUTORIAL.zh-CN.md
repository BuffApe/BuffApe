# 教程：你的第一个功能

> 本文翻译自 [docs/TUTORIAL.md](TUTORIAL.md)，所据英文文件的哈希为 6d15f9cf。

[English](TUTORIAL.md) · **简体中文** · [日本語](TUTORIAL.ja.md) · [한국어](TUTORIAL.ko.md) · [Français](TUTORIAL.fr.md) · [Português (Brasil)](TUTORIAL.pt-BR.md) · [Türkçe](TUTORIAL.tr.md) · [Русский](TUTORIAL.ru.md)

你将做一个小小的辅导应用，并给它一个功能：**会员预约课程**。一路上，你会用到 BuffApe 中每个变更都要经过的所有阶段：产品简介、计划好的变更、由你批准的原型、构建、检查和部署。

每一步都有两种做法：**用智能体**（Claude Code 或 Codex，在工作台的对话里或你的终端里）和**手动**。智能体遵循的是你也能阅读的那些技能，所以两种做法可以混着用。

开始之前，先完整走一遍[快速上手](GETTING_STARTED.md)，让 Node、pnpm 和 Docker 都准备好。

## 1 · 做出产品

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example` 会加入参考功能 `tasks`。它包含一张表、给会员和运营人员的路由、一个控制台页面和一个应用页面，有英语和西班牙语，并带有测试。你会用同样的方式做出 `lessons`，所以把它开着当作范本：`apps/api/src/modules/tasks/`。

在 http://127.0.0.1:4402 打开应用（`member@example.test` / `member-dev-password`），在 http://127.0.0.1:4401 打开控制台（`owner@example.test` / `owner-dev-password`）。在另一个终端里打开工作台：

```sh
pnpm ape ui
```

## 2 · 写产品简介

产品简介只有一页，之后的每个决定都要拿它来检验。打开 `plan/brief.md`，把提示换成你的回答。本教程这样写：

```markdown
## The idea
一个小型辅导服务，家庭在这里预约与老师一对一的课程。

## Who it is for
为孩子预约课程的家长。他们不能容忍重复预约，
也不能容忍没有得到确认的预约。

## The jobs
1. 查看空闲的上课时间。
2. 预约一个时间，并在“我的预约”中看到它。
3. （老师）发布我可以上课的时间。
```

**用智能体：** 在工作台的对话里说“帮我为一个小型辅导服务写产品简介”。智能体会提问，并和你一起写好 `plan/brief.md`。

再在 `plan/not-this.md` 里写下产品不做什么（例如：“第一个里程碑不做支付”）。智能体会用这两个文件检查每个计划好的变更。

## 3 · 计划变更

一个变更就是 `plan/changes/` 中的一个文件。在 `plan/roadmap.md` 里加一个里程碑：

```markdown
## Families can book a lesson
家长看到空闲时间并预约一个。

- C-001 Lesson booking
```

然后创建 `plan/changes/C-001-lesson-booking.md`：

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
会员看到空闲的上课时间并预约一个；运营人员发布时间。

## Scope (what it uses, what it builds)
使用登录和角色。构建 `lessons` 模块、一个应用页面和一个控制台页面。

## Screens
应用的 Lessons 页面：空闲时间、一个预约按钮、我的预约。控制台的 Lessons 页面。

## What the person using it will ask
“我的课确认了吗？”“我能看到我预约了什么吗？”

## Data
一节课：开始时间、时长，以及预约它的会员（空闲时为空）。
```

检查一下：

```sh
pnpm ape change           # 所有变更，并指出任何文件头问题
pnpm ape change C-001     # 这个变更、它的分支，以及它涉及的内容（新的或已有的）
```

**用智能体：** “根据产品简介计划第一个里程碑。”它会用 `ape-plan-change` 技能写好路线图和变更文件，并运行同样的检查。

## 4 · 为页面做原型

在 BuffApe 中，页面在构建之前先以原型的形式获得批准。原型用示例数据渲染产品**真正的视图**，所以你批准的页面就是会上线的页面。原型放在 `prototype/` 中：示例记录在 `store.ts`，命名的状态在 `seeds.ts`，用户旅程在 `journeys.ts`。

**用智能体：** “在原型里画出 C-001 的页面。”它遵循 `ape-prototype` 技能：在 `apps/app/src/screens/` 和 `apps/admin/src/` 中为每个页面做一个视图，在 store 中放入示例课程，并为每种状态做一个场景（有空闲时间、已预约一个、没有剩余）。

**手动：** 把 tasks 的视图（`apps/app/src/screens/TasksView.tsx`、`apps/admin/src/TasksScreen.tsx`）复制为 `LessonsView.tsx` 和 `LessonsScreen.tsx`，在 `prototype/store.ts` 中加一个 `lessons` 列表，并在 tasks 的场景旁边加上新场景。

然后拍快照（`pnpm dev` 需要在运行）：

```sh
pnpm ape prototype snapshot --scene lessons
```

它会以浅色和深色截取每个场景，并运行原型的检查（[原型](PROTOTYPE.md)列出了这些检查）。在工作台的“原型”页面查看这些图片。没问题之后，记录一个版本并批准它：

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

批准属于人：`approve` 只在你自己的终端里运行，绝不在智能体的终端里运行。

## 5 · 构建它

现在把批准过的视图接到真实数据上。步骤如下，每一步都以一个 `tasks` 文件为范本：

1. **实体：** `apps/api/src/modules/lessons/entity.ts`，即 `lesson` 表（`apps/api/src/modules/tasks/entity.ts`）。
2. **清单：** `apps/api/src/modules/lessons/manifest.ts`，然后把模块加入 `apps/api/src/app.ts`。
3. **迁移：** `pnpm ape migrate create lessons init`，读一读它的 `up` 和 `down`，然后 `pnpm ape migrate`。
4. **契约：** `contract.ts`，把课程写成一个 Zod 对象，每个操作（列出、预约、发布）一条路由。
5. **路由和角色：** `routes.ts`。会员只能预约空闲的课程，而且只能为自己预约；发布需要指定一个运营角色。
6. **控制台页面：** 用路由为 `LessonsScreen` 提供数据，并在 `apps/admin/src/main.tsx` 中注册它。
7. **应用页面：** 路由 `apps/app/src/app/lessons.tsx` 为 `LessonsView` 提供数据；首页链接到它。
8. **文字：** 每个字符串都经过 `t()`，提供英语（`en.ts`）和西班牙语（`es.json`）。
9. **测试：** 谁可以调用每条路由、一次被拒绝的预约（已被占用），以及视图。

**用智能体：** “构建 C-001。”它遵循 `ape-add-feature` 技能，同样的十个步骤，并运行下面的检查。

## 6 · 检查它

```sh
pnpm ape change C-001 --check   # 运行这个变更的 doneWhen 命令
pnpm ape manifest               # lessons 模块，它的路由、角色和页面
pnpm verify                     # 类型检查、lint、测试
```

工作台显示为完成的内容来自这些检查，而不是智能体的一句话。提交时在 trailer 里写上变更的 id，这样工作台就能把这项工作和变更关联起来：

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

在 http://127.0.0.1:4402 的应用里预约一节课，看看它是否正常工作。

## 7 · 部署它

你需要一台可以用 SSH 连接的普通 Ubuntu 服务器（24.04 或更新），以及一个指向它的域名。这里的服务器是 `deploy@203.0.113.10`。

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker、HTTPS、防火墙、Postgres、Redis、备份
pnpm ape deploy deploy@203.0.113.10         # 从提交构建、备份、迁移、重启、检查健康状态
```

如果新版本没有通过健康检查，`ape deploy` 会回滚到上一个版本。第一次部署之后，按照产品自己的 `README.md`（“On a server”）所写，创建第一个所有者并开启一个邮件服务。

部署这一步留给人来做：让智能体去构建和检查，`ape deploy` 由你自己运行。

## 接下来去哪里

- [产品是怎样做出来的](PROCESS.md)：完整的五个阶段。
- [功能](FEATURES.md)：支付、AI、推送、分析等等，每个都是一条 `pnpm ape enable`。
- [扩展](EXTENSIONS.md)：添加别人写的包，或者写你自己的。
- [原型](PROTOTYPE.md)和[工作台](WORKBENCH.md)。
- [身份与访问](IDENTITY_ACCESS.md)：账户、角色和权限。
