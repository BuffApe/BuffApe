<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>BUFFAPE · FULL STACK · BAĞIMLILIK YOK</b></sub>

# Lovable, Bolt ve Replit'e açık kaynak alternatif.

### Güzel, production'a hazır uygulamaları aylar değil, haftalar içinde geliştirin.

Claude Code'a, Codex'e ya da diğer 18 kodlama ajanından herhangi birine üzerine inşa edecekleri eksiksiz bir stack verin: web, iPhone ve Android için uygulamalar, siteniz, dokümantasyonunuz ve blogunuz, bir de tümünü yönetecek bir admin paneli. Tek bir TypeScript kod tabanı. Hepsi sizin.

<table>
<tr>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS ve Android</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/content-dark.svg"><img src=".github/readme/icons/content-light.svg" width="36" height="36" alt=""></picture><br><b>Site, doküman ve blog</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Admin paneli</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Kendi sunucularınız</b></td>
</tr>
</table>

**Ajanlarınız. Kodunuz. Verileriniz. Kurallarınız.**

[Web sitesi](https://buffape.com) · [Hızlı başlangıç](#hızlı-başlangıç) · [Dokümantasyon](docs/README.md) · [Örnek: Reach](https://github.com/buffape/reach) · [Tartışmalar](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md) · Türkçe · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![Lisans](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="Stüdyo, küçük bir özel ders uygulamasını altı adımda inşa ediyor: brief, ilk değişikliğiyle birlikte plan, incelediği rakiplerin yanında üç ekranda görünüm, onaylanan prototipi denemek, ondan inşa etmek ve bir insanı bekleyen bir yayın.">
</picture>

Bu repository uygulama oluşturucunun tamamıdır: stüdyo, `ape` CLI, admin konsolu ve paketler. Ajanınız boş bir klasörden değil, her uygulamanın ihtiyaç duyduğu parçalardan başlar.

## Ne onaylarsanız o yayınlanır

- **Araştırılmış:** ajanınız müşterilerinizin bugün kullandığı uygulamaları inceler ve sizin görünümünüzü onların yanında gösterir.
- **Çalışır durumda:** prototip uygulamanın kendisidir; örnek verilerle çalışır ve saklayacağı veri modelini taşır.
- **Sadık:** build, onayladığınız ekranların aynısını yayınlar.

[Prototip nasıl çalışır →](docs/PROTOTYPE.md) (İngilizce)

## Neden BuffApe

- **Kod yazmak yok.** Ne istediğinizi kendi sözlerinizle söyleyin; ajanlarınız planlar, tasarlar, inşa eder ve test eder.
- **Otomatik pilot ya da direksiyon sizde.** Ajanlarınızı test edilmiş ve merge edilmiş bir değişikliğe kadar kendi başlarına çalıştırın ya da her adımı kendiniz onaylayın. Planı siz onaylarsınız; yayınlar ve para her zaman sizi bekler.
- **Altında kurumsal düzeyde bir geliştirme döngüsü.** Her değişiklik merge edilmeden önce planlanır, test edilir ve kontrol edilir; her yeni ekran için önce bir prototip yapılır. Sonra health check'ler, yedekler ve rollback ile staging'e ve production'a yayınlanır.

Aralarında Lovable, Bolt, Replit ve v0'ın da bulunduğu, [karşılaştırdığımız on AI uygulama oluşturucusunun hiçbirinin](https://buffape.com/compare) size vermediği şeyler:

- **Admin konsoluyla birlikte web, iPhone ve Android uygulamaları**, tek bir kod tabanından: kişiler, roller, iki adımlı giriş, bir denetim kaydı, bir destek gelen kutusu, ödemeler ve çeviriler.
- **Oluşturucunun tamamı, kendi bilgisayarınızda ücretsiz.** Apache-2.0 altında açık kaynak; kiralayacağınız hiçbir şey yok.
- **Kendi AI planınız.** Bir oluşturucunun kredileriyle değil, zaten ödediğiniz planla Claude Code, Codex, GitHub Copilot veya yirmi kodlama ajanından herhangi biri. BuffApe AI oturum bilgilerinizi asla istemez.

## Hızlı başlangıç

Node 24.16 veya daha yenisi, pnpm 9 (`npm install -g pnpm@9`), Git ve çalışır durumda Docker gerekir.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Ardından `pnpm ape ui` stüdyoyu açar. Ajanlar `npm create --yes @buffcore@latest my-app -- --json` kullanır; bu komut tek satırlık bir JSON ve sonraki komutlarla yanıt verir.

**Durum:** ön sürüm, 0.8'de. Uçtan uca çalışıyor ve sürümler arasında hâlâ değişiyor; her sürümün yükseltme notları ve bilinen sorunları [değişiklik günlüğünde](CHANGELOG.md).

## Neler geliyor

- **Her uygulamanın ihtiyaç duyduğu parçalar.** Giriş ve roller, ödemeler, e-posta, dosya depolama, arka plan işleri ve bir admin konsolu; giriş, hesap ekranları ve e-postalar dokuz dilde.
- **Yalnızca ihtiyacınız olanı kullanın.** Özellikler planınız onları açana kadar kapalı kalır; kapalı olan build'inize girmez.
- **Kendi sunucunuza deploy edin.** `ape server setup` temiz bir Ubuntu sunucusunu hazırlar, `ape deploy` da ona yayınlar.

### Zaten sevdiğiniz ajanla geliştirin

Sevdiğiniz ve zaten ücretini ödediğiniz ajanı kullanın; daha iyisi çıktığında kodunuzu taşımadan geçin. Ya da her işe kendi ajanını verin: biri planlar, biri geliştirir, üçüncüsü işi kontrol eder.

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

Claude Code, Codex ve OpenCode doğrudan çalışır; diğer on yedisi ise açık Agent Client Protocol (ACP) üzerinden çalışır. Claude Code, Codex ve Antigravity'yi kendimiz test ettik; stüdyo, diğerlerinden hangilerini test etmediğimizi açıkça söyler. Otomatik pilot şimdilik Claude Code, Codex veya OpenCode ile çalışır. [Ajanınızı kurun →](docs/BUILD_WITH_YOUR_AGENT.md) (İngilizce)

### Siteniz, blogunuz ve dokümantasyonunuz, ajanınızın yönetiminde

Uygulamanızın kendi görünümünde ve onun veritabanında tutulan açılış sayfaları, bir blog ve dokümantasyon ekleyin: `ape add @buffcore/site`, `@buffcore/blog` veya `@buffcore/docs`. Ajanınızla kurun. Sonra ajanınızla yönetin.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Örnek bir ürün olan Riverbend Dental, kendi görünümünde: bir bahar kampanyasının açılış sayfası, bir blog yazısı ve yardım dokümanları.">
</picture>

- **Her sayfa markanıza uygun.** Ajanınız blokları ve şablonları bir kez tasarlar. Her sayfa, yazı ve doküman bunlarla oluşturulur.
- **Deploy etmeden yayınlayın.** Admin panelinizden yazın, zamanlayın ve yayınlayın; dilerseniz bir editörün onayıyla. Her sürüm geçmişte kalır.
- **Herhangi bir ajandan yönetin.** Ajanınızdan bir yazı taslağı hazırlamasını, bir dokümanı düzeltmesini ya da bir kampanya sayfası açmasını isteyin; uygulamanızın kendi MCP'si üzerinden, yalnızca verdiğiniz yetkilerle.
- **Kolay bulunur.** Sunucu tarafında oluşturulan hızlı sayfalar, uygulamanızın desteklediği her dilde; site haritaları, paylaşım kartları ve RSS; AI araçlarının Markdown ve `llms.txt` olarak okuduğu dokümanlar.

## Neyin üzerinde çalışır

Uçtan uca modern bir TypeScript stack'i; ilk kullanıcınızdan gerçek trafiğe, yeniden yazmadan büyümek için yapıldı.

| Katman | Ne |
|---|---|
| **Dil** | Node.js 24 LTS üzerinde TypeScript (strict), veritabanından telefona |
| **API** | Fastify 5; sunucu ve istemcileri tarafından paylaşılan Zod 4 şemaları ve onlardan üretilen bir OpenAPI spesifikasyonu |
| **Gerçek zamanlı** | Çalıştırdığınız tüm API instance'larında WebSockets: Redis 8 her mesajı socket'i tutan instance'a iletir, hiçbir şey kaybolmaz ya da iki kez gitmez |
| **Veri** | PostgreSQL 18; embedding'ler için pgvector ve yerleşik tam metin arama; up ve down MikroORM 7 migration'ları |
| **Arka plan işleri** | Postgres'te bir kuyruk (`SKIP LOCKED`): bir iş, ona yol açan yazmayla birlikte commit edilir ve birden çok worker onu güvenle paylaşır |
| **Uygulamalar** | React 19 ile Expo ve React Native: iOS, Android ve web için tek kod tabanı. Admin konsolu React ve Vite |
| **Giriş** | Better Auth: passkey'ler, iki faktörlü doğrulama, Apple ve Google, ayrıca diğer uygulamalar ve MCP üzerinden AI ajanları için OAuth 2.1 |
| **Dosyalar** | S3 uyumlu herhangi bir depolama |
| **AI** | Her model çağrısı için tek bir `ai` modülü, arkasında Anthropic, OpenAI ve Google; model değiştirmek bir ayardan ibaret |
| **Çalıştırma** | Herhangi bir Linux sunucusunda HTTPS ile Docker ve Caddy; health check'ler, yapılandırılmış loglar, yedekler ve rollback dahil |

Her sağlayıcı bir arayüzün arkasında durur; böylece hiçbir şey sizi bağlamaz ve her şey sahibi olduğunuz bir sunucuda çalışır.

## Çalıştırın

| Adres | Ne |
|---|---|
| `http://127.0.0.1:4400` | API, ve `/dev/emails` adresinde geliştirme e-postaları |
| `http://127.0.0.1:4401` | Admin konsolu. `owner@example.test` / `owner-dev-password` ile giriş yapın |
| `http://127.0.0.1:4402` | Web uygulaması. `member@example.test` / `member-dev-password` ile giriş yapın |
| `http://127.0.0.1:4410` | Stüdyo, `pnpm ape ui` ile |

Bunlar yalnızca geliştirme için örnek hesaplardır. Bir ajanla inşa etmek için önce bilgisayarınızda onun girişini yapın: `claude auth login`, `codex login` veya [yirmisinden herhangi biri](docs/BUILD_WITH_YOUR_AGENT.md). Sonra [başlangıç rehberini](docs/GETTING_STARTED.md) izleyin ya da [eğitimle](docs/TUTORIAL.md) ilk özelliğinizi inşa edin (İngilizce).

## BuffApe ile yapıldı

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="BuffApe Reach'in ortak gelen kutusu, prototipinden, örnek verilerle.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)**, kurucular ve küçük ekipler için e-posta: ortak bir gelen kutusu, kaydolan kişilere güncellemeler ve sıralayıp taslak yazan bir AI. Onu BuffApe ile, herkesin gözü önünde inşa ediyoruz. Prototipi aynı uygulamanın kendisi; 925 sahnesi var ve her biri açık ve koyu temada kontrol edildi. [Örnek kayıtları](https://github.com/buffape/reach/tree/main/prototype/data), build'inin izlediği veri modelidir.

## İşin içinde bir bit yeniği var mı?

Yok. BuffApe, Apache-2.0 altında ücretsiz ve açık kaynaktır. Daha sonra gelecek olan BuffApe Cloud, sunucu yönetmek istemeyenler için bizim çalıştırdığımız BuffApe'tir. BuffApe her durumda ücretsiz ve açık kalır.

## Sırada ne var

Sırada inşa edeceklerimiz, bu sırayla. Hepsi buraya, Apache-2.0 altında ücretsiz olarak geliyor.

<sub><b>SIRADAKİ</b></sub>

### Sitenizi, uygulamanızı tasarladığınız gibi tasarlayın

Ajanınız müşterilerinizin ziyaret ettiği siteleri inceler, açılış sayfalarınızın, blogunuzun ve dokümantasyonunuzun taslaklarını onların yanında, uygulamanızın kendi görünümünde hazırlar ve hiçbir şey yayına girmeden önce bunları stüdyoda siz onaylarsınız.

<sub><b>SONRA</b></sub>

### Siteniz ve dokümantasyonunuz için daha fazlası

- **Spam korumalı formlar**, doğrudan e-postanıza gelir.
- **İçe aktarma:** WordPress, Ghost ve Substack'ten yazılar, Mintlify, Docusaurus ve GitBook'tan dokümanlar.
- **Etkileşimli bir API referansı,** uygulamanızın kendi route'larından oluşturulur.
- **Doküman sürümleri,** her sürüm için bir tane.

<sub><b>PLANLANDI</b></sub>

### İş akışları: uygulamanızın etrafındaki işi otomatikleştirin

Bir işi tek cümleyle anlatın: rakipleri takip etmek, potansiyel müşterileri araştırmak, her sürümden sonra kayıt akışınızı test etmek. Ajanınız iş akışını kurar, gerçek verilerle test eder ve açmadan önce size sorar.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="Bir iş akışının gerçek verilerle testi, örnek verili prototipinden: graf adım adım yanıyor, 14 öğe bir kişiyi bekliyor ve bir AI adımı ayarlarını, ne ürettiğini, ne kadar sürdüğünü ve neye mal olduğunu gösteriyor.">
</picture>

- **Sonuçlar uygulamanıza gelir:** başka bir aracın panosuna değil, uygulamanın kendi tablolarına, grafiklerine ve ekranlarına.
- **Güvenene kadar elle.** Her adım sizin onayınızı bekleyebilir. Çalışmaları kendini kanıtladığında, kendi başına çalışmasına izin verirsiniz.
- **Her çalışma göz önünde:** her adımın ne okuduğu ve ne ürettiği, ne kadar sürdüğü ve neye mal olduğu, belirlediğiniz harcama limitleri içinde.

Gelişmeleri takip etmek için depoya yıldız verin ya da sırada ne inşa etmek isteyeceğinizi [Tartışmalar](https://github.com/buffape/buffape/discussions/categories/ideas) bölümünde bize anlatın.

## Dokümantasyon

Dokümantasyon İngilizcedir: [süreç](docs/PROCESS.md), [prototip](docs/PROTOTYPE.md), [mimari](docs/ARCHITECTURE.md), [özellikler ve modüller](docs/FEATURES.md), [eklentiler](docs/EXTENSIONS.md), [stüdyo](docs/WORKBENCH.md), [ajanınızla geliştirme](docs/BUILD_WITH_YOUR_AGENT.md) ve [sürümler ve yükseltmeler](docs/RELEASES_AND_UPGRADES.md). [Tüm dokümantasyon](docs/README.md) · Ajanlar için: [llms.txt](llms.txt)

## Katkıda bulunma

Biz, inceleme için sınırlı zamanı olan küçük bir ekibiz. Küçük düzeltmelere açığız. Yeni bir özellik için, kimsenin emeği boşa gitmesin diye önce bir [tartışma](https://github.com/buffape/buffape/discussions/categories/ideas) açın. Commit'lerinizi imzalayın (`git commit -s`). Kurulum ve kurallar [CONTRIBUTING.md](CONTRIBUTING.md) dosyasında. Sorular için [Tartışmalar](https://github.com/buffape/buffape/discussions) veya [Discord](https://discord.gg/5fwtff8hAX).

Başlamak için yardım mı istiyorsunuz? [Ücretsiz bir kurulum görüşmesi ayarlayın](https://buffape.com/call), birlikte kuralım.

## Güvenlik

Bir güvenlik açığını lütfen herkese açık bir issue'da değil, gizlice bildirin: [SECURITY.md](SECURITY.md) dosyasına bakın.

## Lisans

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Markalar ve fork'lar

Lisans adları değil, kodu kapsar. "BuffApe" ve maymun logosu BuffApe'in markalarıdır. Dilediğiniz gibi fork'layın ve fork'unuza kendi adını verin: [TRADEMARK.md](TRADEMARK.md).
