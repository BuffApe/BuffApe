# Başlarken

> Bu belge, [docs/GETTING_STARTED.md](GETTING_STARTED.md) dosyasının 293b8f28 karmalı hâlinin çevirisidir.

[English](GETTING_STARTED.md) · [简体中文](GETTING_STARTED.zh-CN.md) · [日本語](GETTING_STARTED.ja.md) · [한국어](GETTING_STARTED.ko.md) · [Français](GETTING_STARTED.fr.md) · [Português (Brasil)](GETTING_STARTED.pt-BR.md) · **Türkçe** · [Русский](GETTING_STARTED.ru.md)

BuffApe ile bir ürün oluşturun ve yaklaşık on dakikada kendi bilgisayarınızda çalıştırın. Çalıştığında, [öğretici](TUTORIAL.md) içinde ilk özelliği kurarsınız.

## Neye ihtiyacınız var

- **Node 24.16 veya daha yenisi** ve **pnpm 9** (`corepack enable` size pnpm'i verir).
- **Docker**, çalışır durumda. Geliştirme sırasında ürünün Postgres, Redis ve dosya depolaması burada durur.
- **Git.**
- **Kendi bilgisayarınızda oturum açmış bir kodlama ajanı** (başlamak için şart değil, ajanlarla geliştirmek için gerekli): Claude Code (`claude auth login`) veya Codex (`codex login`). BuffApe ajanınızın oturum bilgilerini asla istemez: ajan onları sizin makinenizde tutar.

## Bir ürün oluşturun

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create`, içinde ürün ve ilk commit'i olan yeni bir `my-app` klasörü oluşturur.
- `pnpm bootstrap` bağımlılıkları kurar, Docker'da Postgres, Redis ve depolamayı başlatır, migration'ları uygular ve başlangıç verilerini yükler.
- `pnpm dev`; API'yi, yönetim konsolunu ve web uygulamasını anında yeniden yüklemeyle çalıştırır. Durdurmak için `pnpm stop` kullanın.

İlk komuta `-- --example` eklerseniz API'ye, konsola ve uygulamaya hâlihazırda bağlanmış küçük bir örnek özellik (tasks) gelir: `npm create @buffcore@latest my-app -- --example`.

## Açın

| Ne | Adres | Giriş bilgileri |
|---|---|---|
| Web uygulaması | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| Yönetim konsolu | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| API | http://127.0.0.1:4400 | — |
| Ürünün "gönderdiği" e-postalar | http://127.0.0.1:4400/dev/emails | — |
| Stüdyo (`pnpm ape ui`) | http://127.0.0.1:4410 | — |

Bu iki kişi gerçek değildir ve her üründe aynıdır. İlk ziyarette konsol, sahipten bir doğrulama uygulamasıyla iki adımlı girişi kurmasını ister.

Portlar 100'lük bir bloktan gelir (varsayılan `44`, yani 4400–4499). Oluşturma sırasında bu bilgisayardaki başka bir ürünün zaten kullandığı blok atlanır, böylece ikinci ürün kendi bloğunu alır; kendiniz seçmek için: `npm create @buffcore@latest other-app -- --block 45`.

## Stüdyo

```sh
pnpm ape ui
```

Stüdyo, ürününüzün `ape` komutlarını çalıştıran ve her birinin nasıl gittiğini gösteren tek bir sayfadır: yığın, plan, tasarım kontrolü, prototipin anlık görüntüleri, kurulumlar ve dağıtımlar. Ayrıca deponuzda çalışan kodlama ajanınızla bir sohbet de barındırır. Ayrıntılar [Stüdyo](WORKBENCH.md) belgesinde.

## Klasörde neler var

```
my-app/
├─ apps/
│  ├─ api/        sunucu: sizin modülleriniz, BuffApe'inkilerin yanında
│  ├─ admin/      yönetim konsolu (React)
│  └─ app/        uygulama: web, iOS ve Android (Expo)
├─ plan/          brief, yolculuklar, yapı ve planladığınız değişiklikler
├─ design/        tasarım sistemi: DESIGN.md, tema, sizin bileşenleriniz
├─ prototype/     çalışan prototip: örnek veriler, yolculuklar, sahneler
├─ infra/         geliştirme ve sunucu için Docker
├─ buffcore.config.ts   ürünün ayarları: özellikler, roller, ajanlar
└─ AGENTS.md      her kodlama ajanının ilk okuduğu kurallar
```

Kodunuz sizindir. BuffApe `@buffcore/*` paketleri olarak gelir; `pnpm ape upgrade` bunları yeni bir sürüme taşır.

## Günlük komutlar

| Komut | Ne yapar |
|---|---|
| `pnpm dev` / `pnpm stop` | API'yi, konsolu ve uygulamayı çalıştırır veya durdurur |
| `pnpm verify` | Tip kontrolü, lint ve testler: her commit'ten önceki kontrol |
| `pnpm ape ui` | Stüdyoyu açar |
| `pnpm ape change` | Plandaki değişiklikleri listeler; `pnpm ape change <id> --check` birinin kontrollerini çalıştırır |
| `pnpm ape prototype snapshot` | Her prototip sahnesinin açık ve koyu temada ekran görüntüsünü alır ve kontrol eder |
| `pnpm ape enable <feature>` | Bir özelliği açar (bkz. [Özellikler](FEATURES.md)) |
| `pnpm ape add <extension>` | Bir eklenti ekler (bkz. [Eklentiler](EXTENSIONS.md)) |
| `pnpm ape manifest` | Üründe neler olduğunu listeler: modüller, rotalar, roller, ekranlar |
| `pnpm ape deploy <server>` | `pnpm ape server setup` ile hazırlanmış bir sunucuda yayına alır |

## Bir şey ters giderse

- **`pnpm bootstrap` Postgres'e veya Redis'e ulaşamıyor:** Docker'ın çalıştığından emin olun, sonra tekrar çalıştırın. `pnpm ape dev` yanıt vermeyen servisin adını söyler.
- **Bir port dolu:** bloğu başka bir ürün ya da program kullanıyor. Ürünü `--block` ile yeniden oluşturun veya diğerini durdurun.
- **Windows:** WSL 2 ile güncel bir Docker Desktop kullanın.

## Sırada ne var

- [Öğretici](TUTORIAL.md): plandan dağıtıma kadar ilk özelliği kurun.
- [Bir ürün nasıl yapılır](PROCESS.md): her değişikliğin geçtiği beş aşama.
- [Özellikler](FEATURES.md): neleri açabileceğiniz.
