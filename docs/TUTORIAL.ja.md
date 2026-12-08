# チュートリアル：最初の機能

> この文書は [docs/TUTORIAL.md](TUTORIAL.md)（ハッシュ 6d15f9cf）の翻訳です。

[English](TUTORIAL.md) · [简体中文](TUTORIAL.zh-CN.md) · **日本語** · [한국어](TUTORIAL.ko.md) · [Français](TUTORIAL.fr.md) · [Português (Brasil)](TUTORIAL.pt-BR.md) · [Türkçe](TUTORIAL.tr.md) · [Русский](TUTORIAL.ru.md)

小さな家庭教師アプリを作り、機能を 1 つ加えます：**メンバーがレッスンを予約する**。その途中で、BuffApe の変更が通るすべての段階を使います：ブリーフ、計画した変更、あなたが承認するプロトタイプ、ビルド、チェック、そしてデプロイです。

各ステップには 2 つのやり方があります：**エージェントで**（Claude Code か Codex、スタジオのチャットかターミナルで）と、**手で**。エージェントはあなたも読めるのと同じスキルに従うので、2 つを組み合わせても構いません。

始める前に、[はじめに](GETTING_STARTED.md)を一度最後まで済ませて、Node、pnpm、Docker を用意しておいてください。

## 1 · プロダクトを作る

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example` は参考機能 `tasks` を加えます。テーブル 1 つ、メンバーと運営者向けのルート、コンソール画面とアプリ画面が 1 つずつで、英語とスペイン語に対応し、テストも付いています。`lessons` も同じやり方で作るので、お手本として開いておきましょう：`apps/api/src/modules/tasks/`。

アプリを http://127.0.0.1:4402（`member@example.test` / `member-dev-password`）で、コンソールを http://127.0.0.1:4401（`owner@example.test` / `owner-dev-password`）で開きます。別のターミナルでスタジオを開きます：

```sh
pnpm ape ui
```

## 2 · ブリーフを書く

ブリーフは 1 ページで、これから先のすべての判断はこれに照らして確かめられます。`plan/brief.md` を開き、問いかけを答えに置き換えます。このチュートリアルでは：

```markdown
## The idea
家族が先生とのマンツーマンのレッスンを予約できる、小さな家庭教師サービス。

## Who it is for
子どものためにレッスンを予約する保護者。二重予約や、
確定しない予約は許されない。

## The jobs
1. 空いているレッスンの時間を見る。
2. 1 つ予約し、自分の予約一覧で確認する。
3. （先生）教えられる時間を公開する。
```

**エージェントで：** スタジオのチャットで「小さな家庭教師サービスのブリーフを書くのを手伝って」と頼みます。エージェントは質問をしながら、あなたと一緒に `plan/brief.md` を書きます。

プロダクトがしないことも `plan/not-this.md` に書いておきます（例：「最初のマイルストーンでは決済はしない」）。エージェントは計画したすべての変更をこの 2 つのファイルに照らしてチェックします。

## 3 · 変更を計画する

変更は `plan/changes/` の中の 1 つのファイルです。`plan/roadmap.md` にマイルストーンを加えます：

```markdown
## Families can book a lesson
保護者が空いている時間を見て、1 つ予約する。

- C-001 Lesson booking
```

続いて `plan/changes/C-001-lesson-booking.md` を作ります：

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
メンバーが空いているレッスンの時間を見て 1 つ予約する。運営者が時間を公開する。

## Scope (what it uses, what it builds)
サインインとロールを使う。`lessons` モジュール、アプリ画面 1 つ、コンソール画面 1 つを作る。

## Screens
アプリの Lessons 画面：空き時間、予約ボタン、自分の予約。コンソールの Lessons 画面。

## What the person using it will ask
「レッスンは確定した？」「予約した内容を見られる？」

## Data
レッスン：開始時刻、長さ、予約したメンバー（空いている間は空）。
```

チェックします：

```sh
pnpm ape change           # すべての変更。ヘッダーの問題があれば名前を挙げる
pnpm ape change C-001     # この変更、そのブランチ、触れるもの（新規か既存か）
```

**エージェントで：** 「ブリーフから最初のマイルストーンを計画して」。エージェントは `ape-plan-change` スキルでロードマップと変更ファイルを書き、同じチェックを実行します。

## 4 · 画面をプロトタイプにする

BuffApe では、画面は作る前にプロトタイプとして承認されます。プロトタイプはプロダクトの**本物のビュー**をサンプルデータで描くので、あなたが承認した画面がそのまま本番に出ます。プロトタイプは `prototype/` にあります：サンプルのレコードは `store.ts`、名前付きの状態は `seeds.ts`、ジャーニーは `journeys.ts` です。

**エージェントで：** 「C-001 の画面をプロトタイプに描いて」。エージェントは `ape-prototype` スキルに従います：`apps/app/src/screens/` と `apps/admin/src/` に画面ごとのビューを作り、store にサンプルのレッスンを入れ、状態ごとにシーンを作ります（空きあり、1 つ予約済み、空きなし）。

**手で：** tasks のビュー（`apps/app/src/screens/TasksView.tsx`、`apps/admin/src/TasksScreen.tsx`）を `LessonsView.tsx` と `LessonsScreen.tsx` としてコピーし、`prototype/store.ts` に `lessons` のリストを加え、tasks のシーンの隣にシーンを加えます。

それからスナップショットを撮ります（`pnpm dev` を動かしたまま）：

```sh
pnpm ape prototype snapshot --scene lessons
```

各シーンをライトとダークで撮り、プロトタイプのチェックを実行します（チェックの一覧は[プロトタイプ](PROTOTYPE.md)にあります）。スタジオの Prototype ページで画像を見てください。問題なければ、バージョンを記録して承認します：

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

承認するのは人です：`approve` はあなた自身のターミナルでだけ動き、エージェントのターミナルでは決して動きません。

## 5 · 作る

承認したビューを本物のデータにつなぎます。手順は次のとおりで、それぞれ `tasks` のファイルをお手本にします：

1. **エンティティ：** `apps/api/src/modules/lessons/entity.ts`、`lesson` テーブル（`apps/api/src/modules/tasks/entity.ts`）。
2. **マニフェスト：** `apps/api/src/modules/lessons/manifest.ts`。それからモジュールを `apps/api/src/app.ts` に加えます。
3. **マイグレーション：** `pnpm ape migrate create lessons init`。`up` と `down` を読んでから `pnpm ape migrate`。
4. **コントラクト：** `contract.ts`。レッスンを Zod オブジェクトにし、操作（一覧、予約、公開）ごとにルートを 1 つ。
5. **ルートとロール：** `routes.ts`。メンバーが予約できるのは空いているレッスンだけで、自分のためだけです。公開には運営者のロールを指定します。
6. **コンソール画面：** ルートから `LessonsScreen` にデータを渡し、`apps/admin/src/main.tsx` に登録します。
7. **アプリ画面：** ルート `apps/app/src/app/lessons.tsx` が `LessonsView` にデータを渡します。Home からリンクします。
8. **言葉：** すべての文字列を `t()` に通し、英語（`en.ts`）とスペイン語（`es.json`）で用意します。
9. **テスト：** 各ルートを誰が呼べるか、断られる予約（すでに埋まっている）、そしてビュー。

**エージェントで：** 「C-001 を作って」。エージェントは `ape-add-feature` スキルに従って同じ 10 の手順を進め、下のチェックを実行します。

## 6 · チェックする

```sh
pnpm ape change C-001 --check   # この変更の doneWhen のコマンドを実行
pnpm ape manifest               # lessons モジュールと、そのルート、ロール、画面
pnpm verify                     # 型チェック、lint、テスト
```

スタジオが「完了」と表示するのは、エージェントの言葉ではなく、これらのチェックの結果です。変更の id をトレーラーに入れてコミットすると、スタジオがその作業を変更に結び付けます：

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

http://127.0.0.1:4402 のアプリでレッスンを予約して、動くのを確かめましょう。

## 7 · デプロイする

SSH で接続できる素の Ubuntu サーバー（24.04 以降）と、そこを指すドメインが必要です。ここではサーバーを `deploy@203.0.113.10` とします。

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker、HTTPS、ファイアウォール、Postgres、Redis、バックアップ
pnpm ape deploy deploy@203.0.113.10         # コミットからビルド、バックアップ、マイグレーション、再起動、ヘルスチェック
```

新しいバージョンがヘルスチェックに通らなければ、`ape deploy` は前のバージョンに戻します。最初のデプロイのあとは、プロダクト自身の `README.md`（「On a server」）に書かれているとおりに、最初のオーナーを作り、メールサービスをオンにします。

デプロイは人の手で行う手順にしておきましょう：ビルドとチェックはエージェントに任せ、`ape deploy` は自分で実行します。

## 次に進む

- [プロダクトの作り方](PROCESS.md)：5 つの段階のすべて。
- [機能](FEATURES.md)：決済、AI、プッシュ通知、分析など。どれも `pnpm ape enable` 1 つで。
- [拡張機能](EXTENSIONS.md)：ほかの人が書いたパッケージを加える、または自分で書く。
- [プロトタイプ](PROTOTYPE.md)と[スタジオ](WORKBENCH.md)。
- [アイデンティティとアクセス](IDENTITY_ACCESS.md)：アカウント、ロール、権限。
