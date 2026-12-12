<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>BUFFAPE · フルスタック · ロックインなし</b></sub>

# Lovable、Bolt、Replit のオープンソース代替。

### 美しい本番品質のアプリを、数か月ではなく数週間で。

Claude Code、Codex、そのほか 18 のコーディングエージェントのどれにでも、開発の土台となるフルスタックを。Web、iPhone、Android 向けのアプリ、そしてサイト、ドキュメント、ブログを、そのすべてを運用するための管理ダッシュボードと一緒に。TypeScript のコードベースはひとつ。すべてあなたのものです。

<table>
<tr>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS と Android</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/content-dark.svg"><img src=".github/readme/icons/content-light.svg" width="36" height="36" alt=""></picture><br><b>サイト、ドキュメント、ブログ</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>管理ダッシュボード</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>あなたのサーバー</b></td>
</tr>
</table>

**あなたのエージェント。あなたのコード。あなたのデータ。あなたのルール。**

[ウェブサイト](https://buffape.com) · [クイックスタート](#クイックスタート) · [ドキュメント](docs/README.md) · [例：Reach](https://github.com/buffape/reach) · [ディスカッション](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · 日本語 · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![ライセンス](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="スタジオが小さな家庭教師アプリを 6 つのステップで作る様子：ブリーフ、最初の変更を含む計画、調査した競合と並べた 3 画面のデザイン、承認したプロトタイプの試用、それをもとにした構築、そして人の承認を待つリリース。">
</picture>

このリポジトリはアプリビルダーのすべてです：スタジオ、`ape` CLI、管理コンソール、各パッケージ。エージェントは空のフォルダからではなく、どのアプリにも必要な部品から作り始めます。

## 承認したものが、そのままリリースされる

- **調査済み：** エージェントが顧客の今使っているアプリを調べ、それらと並べてあなたのデザインを見せます。
- **動く：** プロトタイプはアプリそのものです。サンプルデータで動き、保存するデータモデルも備えています。
- **そのまま：** ビルドは、あなたが承認した画面をそのままリリースします。

[プロトタイプの仕組み →](docs/PROTOTYPE.md)（英語）

## BuffApe を選ぶ理由

- **コードを書く必要はありません。** やりたいことを普段の言葉で伝えるだけです。エージェントが計画、デザイン、構築、テストを行います。
- **自動運転か、自分で操縦か。** テスト済みでマージされた変更まで、エージェントに任せることも、すべてのステップを自分で承認することもできます。計画を承認するのはあなたで、リリースとお金が動く操作は、必ずあなたの承認を待ちます。
- **エンタープライズ対応の開発ライフサイクルを内蔵。** すべての変更はマージ前に計画、テスト、チェックされます。新しい画面にはまずプロトタイプを作り、その後ヘルスチェック、バックアップ、ロールバック付きでステージングと本番にリリースします。

Lovable、Bolt、Replit、v0 を含め、[比較した 10 の AI アプリビルダーのどれも](https://buffape.com/compare)提供していないもの：

- **管理コンソール付きの Web、iPhone、Android アプリ**を 1 つのコードベースから：ユーザー、ロール、2 段階サインイン、監査ログ、サポート受信箱、決済、翻訳。
- **ビルダーのすべてを、自分のコンピューターで無料で。** Apache-2.0 のオープンソースで、借りるものは何もありません。
- **自分の AI プランを使えます。** ビルダーのクレジットではなく、すでに支払っているプランで、Claude Code、Codex、GitHub Copilot など 20 のコーディングエージェントのどれでも使えます。BuffApe が AI のサインイン情報を求めることはありません。

## クイックスタート

Node 24.16 以降、pnpm 9（`npm install -g pnpm@9`）、Git、そして起動中の Docker が必要です。

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

その後、`pnpm ape ui` でスタジオが開きます。エージェントは `npm create --yes @buffcore@latest my-app -- --json` を使います。これは 1 行の JSON と次に実行するコマンドを返します。

**ステータス：** プレリリース、0.8 です。エンドツーエンドで動作しますが、バージョン間でまだ変更があります。各リリースのアップグレードノートと既知の問題は[変更履歴](CHANGELOG.md)にあります。

## 含まれるもの

- **どのアプリにも必要な部品。** サインインとロール、決済、メール、ファイルストレージ、バックグラウンドジョブ、管理コンソール。サインイン、アカウント画面、メールは 9 言語に対応しています。
- **必要なものだけを使えます。** 機能は計画で有効にするまでオフのままで、オフのものはビルドに含まれません。
- **自分のサーバーにデプロイ。** `ape server setup` が素の Ubuntu サーバーを準備し、`ape deploy` でそこにリリースします。

### お気に入りのエージェントで開発

気に入っていて、すでに料金を払っているエージェントを使えます。もっと良いものが出たら、コードはそのままで乗り換えられます。仕事ごとに別のエージェントを割り当てることもできます。ひとつが計画し、別のひとつが開発し、3 つ目が仕上がりを確認します。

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

Claude Code、Codex、OpenCode は直接動き、残りの 17 はオープンな Agent Client Protocol（ACP）経由で動きます。Claude Code、Codex、Antigravity は私たち自身でテスト済みです。それ以外のどれをまだテストしていないかは、スタジオがはっきり表示します。自動運転は今のところ Claude Code、Codex、OpenCode で動きます。[エージェントを設定する →](docs/BUILD_WITH_YOUR_AGENT.md)（英語）

### サイト、ブログ、ドキュメントをエージェントで運用

ランディングページ、ブログ、ドキュメントを、アプリ独自のデザインで、アプリのデータベースに追加できます：`ape add @buffcore/site`、`@buffcore/blog`、または `@buffcore/docs`。エージェントで作り、エージェントで運用します。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="サンプル製品の Riverbend Dental を独自のデザインで：春のキャンペーンのランディングページ、ブログ記事、ヘルプドキュメント。">
</picture>

- **すべてのページがブランドどおりに。** ブロックとテンプレートはエージェントが一度デザインするだけ。ページも記事もドキュメントも、それで組み立てます。
- **デプロイなしで公開。** 管理ダッシュボードから書いて、予約して、公開できます。必要なら編集者の承認をはさめて、すべてのバージョンが履歴に残ります。
- **どのエージェントからでも運用。** 記事の下書き、ドキュメントの修正、キャンペーンページの公開を、アプリ自身の MCP 経由でエージェントに頼めます。権限はあなたが与えた分だけです。
- **見つけてもらいやすい。** サーバーでレンダリングする高速なページを、アプリが対応するすべての言語で。サイトマップ、共有カード、RSS も備え、ドキュメントは AI ツールが Markdown と `llms.txt` で読めます。

## 技術スタック

全体を通してモダンな TypeScript スタックです。最初のユーザーから本格的なトラフィックまで、書き直しなしで成長できるように作られています。

| レイヤー | 内容 |
|---|---|
| **言語** | Node.js 24 LTS 上の TypeScript（strict）、データベースからスマートフォンまで |
| **API** | Fastify 5。Zod 4 スキーマをサーバーとクライアントで共有し、そこから OpenAPI 仕様を生成 |
| **リアルタイム** | 何台の API インスタンスでも WebSockets が動作：Redis 8 が各メッセージをソケットを持つインスタンスに届け、欠落も重複もありません |
| **データ** | PostgreSQL 18。埋め込み用の pgvector と組み込みの全文検索。MikroORM 7 のマイグレーション（up と down） |
| **バックグラウンドジョブ** | Postgres 上のキュー（`SKIP LOCKED`）：ジョブはそれを生んだ書き込みと一緒にコミットされ、複数のワーカーで安全に分担できます |
| **アプリ** | React 19 の Expo と React Native：iOS、Android、Web を 1 つのコードベースで。管理コンソールは React と Vite |
| **サインイン** | Better Auth：パスキー、2 要素認証、Apple と Google、そして他のアプリや MCP 経由の AI エージェント向けの OAuth 2.1 |
| **ファイル** | S3 互換の任意のストレージ |
| **AI** | すべてのモデル呼び出しを 1 つの `ai` モジュールで。背後に Anthropic、OpenAI、Google。モデルの切り替えは設定だけ |
| **運用** | Docker と Caddy、HTTPS 付きで任意の Linux サーバー上に。ヘルスチェック、構造化ログ、バックアップ、ロールバックを内蔵 |

すべてのプロバイダーはインターフェースの背後にあるので、ロックインはありません。そしてすべてが、あなたの所有するサーバーで動きます。

## 動かしてみる

| アドレス | 内容 |
|---|---|
| `http://127.0.0.1:4400` | API。開発用メールは `/dev/emails` |
| `http://127.0.0.1:4401` | 管理コンソール。`owner@example.test` / `owner-dev-password` でサインイン |
| `http://127.0.0.1:4402` | Web アプリ。`member@example.test` / `member-dev-password` でサインイン |
| `http://127.0.0.1:4410` | スタジオ（`pnpm ape ui` で起動） |

これらは開発専用のサンプルアカウントです。エージェントで構築するには、まず自分のコンピューターでエージェントにサインインしてください：`claude auth login`、`codex login`、または[20 のエージェントのどれでも](docs/BUILD_WITH_YOUR_AGENT.md)。その後、[入門ガイド](docs/GETTING_STARTED.md)に沿って進めるか、[チュートリアル](docs/TUTORIAL.md)で最初の機能を作ってみてください（英語）。

## BuffApe で作ったもの

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="BuffApe Reach の共有受信箱。プロトタイプの画面、サンプルデータ入り。">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** は、創業者と小さなチームのためのメールです：共有受信箱、登録してくれた人へのお知らせ、そして仕分けと下書きをする AI。私たちはこれを BuffApe で、オープンに作っています。プロトタイプは同じアプリそのもので、925 のシーンがあり、それぞれライトとダークで確認済みです。[サンプルレコード](https://github.com/buffape/reach/tree/main/prototype/data)が、ビルドが従うデータモデルです。

## 何か裏があるのでは？

ありません。BuffApe は Apache-2.0 の無料のオープンソースです。後日提供予定の BuffApe Cloud は、サーバーを運用したくない人のために私たちが運用する BuffApe です。どちらにしても、BuffApe は無料でオープンなままです。

## 今後の予定

次に作るものを、この順番で紹介します。どれもこのリポジトリに、Apache-2.0 で無料で入ります。

<sub><b>次の予定</b></sub>

### アプリと同じようにサイトをデザイン

エージェントが顧客のよく訪れるサイトを調べ、ランディングページ、ブログ、ドキュメントをアプリ独自のデザインで下書きして、それらと並べて見せます。何かを公開する前に、あなたがスタジオで承認します。

<sub><b>その後</b></sub>

### サイトとドキュメントにもっと機能を

- **フォーム。** スパム対策付きで、送信内容はあなたのメールに届きます。
- **インポート：** WordPress、Ghost、Substack から記事を、Mintlify、Docusaurus、GitBook からドキュメントを。
- **インタラクティブな API リファレンス。** アプリ自身のルートから作られます。
- **ドキュメントのバージョン。** リリースごとにひとつずつ。

<sub><b>計画中</b></sub>

### ワークフロー：アプリまわりの仕事を自動化

仕事を一文で伝えるだけ：競合の追跡、見込み客のリサーチ、リリースのたびのサインアップのテスト。エージェントがワークフローを組み、実データでテストし、有効にする前にあなたに確認します。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="実データでのワークフローのテスト実行（サンプルデータを使ったプロトタイプから）：グラフがステップごとに点灯し、14 件が人の確認を待ち、AI ステップのひとつが設定、出力、所要時間、コストを表示しています。">
</picture>

- **結果はあなたのアプリに。** ほかのツールのダッシュボードではなく、アプリ自身のテーブル、グラフ、画面に入ります。
- **信頼できるまでは手動で。** どのステップも、あなたの承認を待たせられます。実行結果で確かめられたら、自動で動かせます。
- **すべての実行が見える：** 各ステップが何を読み、何を作り、どれだけ時間がかかり、いくらかかったか。あなたが決めた支出上限の範囲内で。

リポジトリにスターを付けて進捗を追うか、次に何を作りたいかを[ディスカッション](https://github.com/buffape/buffape/discussions/categories/ideas)で教えてください。

## ドキュメント

ドキュメントは英語です：[プロセス](docs/PROCESS.md)、[プロトタイプ](docs/PROTOTYPE.md)、[アーキテクチャ](docs/ARCHITECTURE.md)、[機能とモジュール](docs/FEATURES.md)、[拡張機能](docs/EXTENSIONS.md)、[スタジオ](docs/WORKBENCH.md)、[エージェントで開発](docs/BUILD_WITH_YOUR_AGENT.md)、[リリースとアップグレード](docs/RELEASES_AND_UPGRADES.md)。[すべてのドキュメント](docs/README.md) · エージェント向け：[llms.txt](llms.txt)

## コントリビュート

私たちは小さなチームで、レビューの時間は限られています。小さな修正は歓迎します。機能を追加したい場合は、誰の作業も無駄にならないよう、まず[ディスカッション](https://github.com/buffape/buffape/discussions/categories/ideas)を立ててください。コミットには署名してください（`git commit -s`）。セットアップとルールは [CONTRIBUTING.md](CONTRIBUTING.md) にあります。質問は[ディスカッション](https://github.com/buffape/buffape/discussions)か [Discord](https://discord.gg/5fwtff8hAX) へどうぞ。

始めるのに手助けが必要ですか？[無料のセットアップ通話を予約](https://buffape.com/call)していただければ、一緒にセットアップします。

## セキュリティ

脆弱性は公開の issue ではなく、非公開で報告してください：[SECURITY.md](SECURITY.md) をご覧ください。

## ライセンス

[Apache-2.0](LICENSE)。© 2026 BuffApe.

## 商標とフォーク

ライセンスが対象とするのはコードで、名前ではありません。「BuffApe」と猿のマークは BuffApe の商標です。自由にフォークしてください。その際はフォークに独自の名前を付けてください：[TRADEMARK.md](TRADEMARK.md)。
