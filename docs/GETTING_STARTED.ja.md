# はじめに

> この文書は [docs/GETTING_STARTED.md](GETTING_STARTED.md)（ハッシュ 293b8f28）の翻訳です。

[English](GETTING_STARTED.md) · [简体中文](GETTING_STARTED.zh-CN.md) · **日本語** · [한국어](GETTING_STARTED.ko.md) · [Français](GETTING_STARTED.fr.md) · [Português (Brasil)](GETTING_STARTED.pt-BR.md) · [Türkçe](GETTING_STARTED.tr.md) · [Русский](GETTING_STARTED.ru.md)

BuffApe でプロダクトを作り、10 分ほどで自分のコンピューターで動かしましょう。動いたら、[チュートリアル](TUTORIAL.md)でそこに最初の機能を作ります。

## 必要なもの

- **Node 24.16 以降**と **pnpm 9**（`corepack enable` で pnpm が使えるようになります）。
- **Docker**（起動しておくこと）。開発中は、プロダクトの Postgres、Redis、ファイルストレージがここで動きます。
- **Git。**
- **自分のコンピューターでサインイン済みのコーディングエージェント**（始めるだけなら不要、エージェントと作るときに必要）：Claude Code（`claude auth login`）または Codex（`codex login`）。BuffApe がエージェントのログイン情報を尋ねることはありません。ログイン情報はエージェントがあなたのマシンに保持します。

## プロダクトを作る

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create` は新しいフォルダー `my-app` を作り、その中にプロダクトと最初のコミットを用意します。
- `pnpm bootstrap` は依存関係をインストールし、Docker で Postgres、Redis、ストレージを起動し、マイグレーションを適用してシードデータを読み込みます。
- `pnpm dev` は API、管理コンソール、Web アプリをホットリロード付きで動かします。止めるときは `pnpm stop` です。

最初のコマンドに `-- --example` を付けると、API、コンソール、アプリにつながった小さな参考機能（tasks）が最初から入ります：`npm create @buffcore@latest my-app -- --example`。

## 開いてみる

| 何 | アドレス | サインイン |
|---|---|---|
| Web アプリ | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| 管理コンソール | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| API | http://127.0.0.1:4400 | — |
| プロダクトが「送った」メール | http://127.0.0.1:4400/dev/emails | — |
| スタジオ（`pnpm ape ui`） | http://127.0.0.1:4410 | — |

この 2 人は架空の人物で、どのプロダクトでも同じです。初めてアクセスすると、コンソールはオーナーに認証アプリでの 2 段階認証の設定を求めます。

ポートは 100 個のブロックから割り当てられます（既定は `44` で、4400–4499）。このコンピューターの別のプロダクトがすでに使っているブロックは作成時に飛ばされるので、2 つ目のプロダクトには専用のブロックが付きます。自分で選ぶには：`npm create @buffcore@latest other-app -- --block 45`。

## スタジオ

```sh
pnpm ape ui
```

スタジオは 1 ページで、プロダクトの `ape` コマンドを実行し、それぞれの結果を見せてくれます：スタック、計画、デザインチェック、プロトタイプのスナップショット、ビルド、デプロイ。コーディングエージェントとのチャットもあり、エージェントはあなたのリポジトリで作業します。詳しくは[スタジオ](WORKBENCH.md)を見てください。

## フォルダーの中身

```
my-app/
├─ apps/
│  ├─ api/        サーバー：あなたのモジュールが BuffApe のモジュールと並ぶ
│  ├─ admin/      管理コンソール（React）
│  └─ app/        アプリ：Web、iOS、Android（Expo）
├─ plan/          ブリーフ、ジャーニー、構成、計画した変更
├─ design/        デザインシステム：DESIGN.md、テーマ、あなたのコンポーネント
├─ prototype/     動くプロトタイプ：サンプルデータ、ジャーニー、シーン
├─ infra/         開発用とサーバー用の Docker
├─ buffcore.config.ts   プロダクトの設定：機能、ロール、エージェント
└─ AGENTS.md      どのコーディングエージェントも最初に読むルール
```

コードはあなたのものです。BuffApe は `@buffcore/*` パッケージとして入り、`pnpm ape upgrade` で新しいリリースに移ります。

## よく使うコマンド

| コマンド | すること |
|---|---|
| `pnpm dev` / `pnpm stop` | API、コンソール、アプリを動かす・止める |
| `pnpm verify` | 型チェック、lint、テスト。毎回のコミット前のチェック |
| `pnpm ape ui` | スタジオを開く |
| `pnpm ape change` | 計画の変更を一覧にする。`pnpm ape change <id> --check` でその変更のチェックを実行 |
| `pnpm ape prototype snapshot` | プロトタイプの全シーンをライトとダークで撮り、チェックする |
| `pnpm ape enable <feature>` | 機能をオンにする（[機能](FEATURES.md)を参照） |
| `pnpm ape add <extension>` | 拡張機能を追加する（[拡張機能](EXTENSIONS.md)を参照） |
| `pnpm ape manifest` | プロダクトの中身を一覧にする：モジュール、ルート、ロール、画面 |
| `pnpm ape deploy <server>` | `pnpm ape server setup` で準備したサーバーで本番に出す |

## うまくいかないとき

- **`pnpm bootstrap` が Postgres や Redis につながらない：** Docker が動いているか確かめて、もう一度実行してください。`pnpm ape dev` は応答しないサービスの名前を表示します。
- **ポートが使われている：** 別のプロダクトかプログラムがそのブロックを使っています。`--block` を付けてプロダクトを作り直すか、もう一方を止めてください。
- **Windows：** 新しめの Docker Desktop と WSL 2 を使ってください。

## 次へ

- [チュートリアル](TUTORIAL.md)：計画からデプロイまで、最初の機能を作る。
- [プロダクトの作り方](PROCESS.md)：どの変更も通る 5 つの段階。
- [機能](FEATURES.md)：オンにできるもの。
