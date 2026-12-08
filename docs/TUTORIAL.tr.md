# Öğretici: ilk özelliğiniz

> Bu belge, [docs/TUTORIAL.md](TUTORIAL.md) dosyasının 6d15f9cf karmalı hâlinin çevirisidir.

[English](TUTORIAL.md) · [简体中文](TUTORIAL.zh-CN.md) · [日本語](TUTORIAL.ja.md) · [한국어](TUTORIAL.ko.md) · [Français](TUTORIAL.fr.md) · [Português (Brasil)](TUTORIAL.pt-BR.md) · **Türkçe** · [Русский](TUTORIAL.ru.md)

Küçük bir özel ders uygulaması yapacak ve ona tek bir özellik vereceksiniz: **üyeler ders ayırtır**. Yol boyunca bir BuffApe değişikliğinin geçtiği her aşamayı kullanacaksınız: brief, planlanmış bir değişiklik, onayladığınız bir prototip, kurulum, kontroller ve bir dağıtım.

Her adım iki yol gösterir: **bir ajanla** (Claude Code veya Codex, stüdyonun sohbetinde ya da terminalinizde) ve **elle**. Ajan, sizin de okuyabileceğiniz aynı becerileri izler; yani ikisini karıştırabilirsiniz.

Başlamadan önce [Başlarken](GETTING_STARTED.md) belgesini bir kez baştan sona tamamlayın, böylece Node, pnpm ve Docker hazır olur.

## 1 · Ürünü oluşturun

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example`, örnek özellik olan `tasks`'ı ekler. Bir tablo, üyeler ve operatörler için rotalar, bir konsol ekranı ve bir uygulama ekranından oluşur; İngilizce ve İspanyolcadır, testleri de vardır. `lessons`'ı da aynı şekilde kuracaksınız, o yüzden onu örnek olarak açık tutun: `apps/api/src/modules/tasks/`.

Uygulamayı http://127.0.0.1:4402 adresinde (`member@example.test` / `member-dev-password`), konsolu http://127.0.0.1:4401 adresinde (`owner@example.test` / `owner-dev-password`) açın. Başka bir terminalde stüdyoyu açın:

```sh
pnpm ape ui
```

## 2 · Brief'i yazın

Brief, sonraki her kararın sınandığı tek bir sayfadır. `plan/brief.md` dosyasını açın ve soruların yerine yanıtlarınızı yazın. Bu öğretici için:

```markdown
## The idea
Ailelerin bir öğretmenle birebir ders ayırttığı küçük bir özel ders hizmeti.

## Who it is for
Çocukları için ders ayırtan ebeveynler. Çift rezervasyona
ya da onaylanmamış bir rezervasyona tahammül etmezler.

## The jobs
1. Boş ders saatlerini görmek.
2. Birini ayırtmak ve onu rezervasyonlarımda görmek.
3. (Öğretmen) Ders verebileceğim saatleri yayınlamak.
```

**Bir ajanla:** stüdyonun sohbetinde "Küçük bir özel ders hizmeti için brief yazmama yardım et" deyin. Ajan sorular sorar ve `plan/brief.md` dosyasını sizinle birlikte yazar.

Ürünün yapmayacaklarını da `plan/not-this.md` dosyasına yazın (örneğin: "İlk kilometre taşında ödeme yok"). Bir ajan, planlanan her değişikliği bu iki dosyaya göre kontrol eder.

## 3 · Değişikliği planlayın

Bir değişiklik, `plan/changes/` içindeki tek bir dosyadır. `plan/roadmap.md` dosyasına bir kilometre taşı ekleyin:

```markdown
## Families can book a lesson
Bir ebeveyn boş saatleri görür ve birini ayırtır.

- C-001 Lesson booking
```

Ardından `plan/changes/C-001-lesson-booking.md` dosyasını oluşturun:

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
Bir üye boş ders saatlerini görür ve birini ayırtır; bir operatör saatleri yayınlar.

## Scope (what it uses, what it builds)
Giriş ve rolleri kullanır. `lessons` modülünü, bir uygulama ekranını ve bir konsol ekranını kurar.

## Screens
Uygulamanın Lessons ekranı: boş saatler, bir Ayırt düğmesi, rezervasyonlarım. Konsolun Lessons ekranı.

## What the person using it will ask
"Dersim onaylandı mı?" "Neyi ayırttığımı görebilir miyim?"

## Data
Bir ders: bir başlangıç saati, bir süre ve onu ayırtan üye (boşken boş kalır).
```

Kontrol edin:

```sh
pnpm ape change           # tüm değişiklikler, başlık sorunları adıyla birlikte
pnpm ape change C-001     # bu değişiklik, dalı ve dokunduğu şeyler (yeni ya da mevcut)
```

**Bir ajanla:** "Brief'ten ilk kilometre taşını planla." Ajan, `ape-plan-change` becerisiyle yol haritasını ve değişiklik dosyalarını yazar ve aynı kontrolleri çalıştırır.

## 4 · Ekranların prototipini yapın

BuffApe'te bir ekran, kurulmadan önce prototip olarak onaylanır. Prototip, ürünün **gerçek görünümlerini** örnek verilerle çizer; yani onayladığınız ekranlar, yayına alınacak ekranların ta kendisidir. Prototip `prototype/` içinde yaşar: örnek kayıtlar `store.ts` içinde, adlandırılmış durumlar `seeds.ts` içinde, yolculuklar `journeys.ts` içinde.

**Bir ajanla:** "C-001'in ekranlarını prototipte çiz." Ajan `ape-prototype` becerisini izler: `apps/app/src/screens/` ve `apps/admin/src/` içinde her ekran için bir görünüm, store'da örnek dersler ve her durum için bir sahne (boş saatler, biri ayırtılmış, hiç kalmamış).

**Elle:** tasks görünümlerini (`apps/app/src/screens/TasksView.tsx`, `apps/admin/src/TasksScreen.tsx`) `LessonsView.tsx` ve `LessonsScreen.tsx` olarak kopyalayın, `prototype/store.ts` dosyasına bir `lessons` listesi ekleyin ve sahneleri tasks sahnelerinin yanına ekleyin.

Sonra anlık görüntüleri alın (`pnpm dev` çalışırken):

```sh
pnpm ape prototype snapshot --scene lessons
```

Bu komut her sahnenin açık ve koyu temada ekran görüntüsünü alır ve prototipin kontrollerini çalıştırır (bunları [Prototip](PROTOTYPE.md) belgesi listeler). Görüntülere stüdyonun Prototype sayfasında bakın. Doğru olduklarında bir sürüm kaydedin ve onaylayın:

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

Onay bir insana aittir: `approve` yalnızca sizin kendi terminalinizde çalışır, asla bir ajanınkinde çalışmaz.

## 5 · Kurun

Şimdi onaylanan görünümleri gerçek verilere bağlayın. Adımlar, her biri bir `tasks` dosyasını örnek alarak:

1. **Varlık:** `apps/api/src/modules/lessons/entity.ts`, `lesson` tablosu (`apps/api/src/modules/tasks/entity.ts`).
2. **Manifest:** `apps/api/src/modules/lessons/manifest.ts`, ardından modülü `apps/api/src/app.ts` dosyasına ekleyin.
3. **Migration:** `pnpm ape migrate create lessons init`, `up` ve `down` kısımlarını okuyun, sonra `pnpm ape migrate`.
4. **Sözleşme:** `contract.ts`; ders bir Zod nesnesi olarak ve her eylem için bir rota (listele, ayırt, yayınla).
5. **Rotalar ve roller:** `routes.ts`. Bir üye yalnızca boş bir dersi ve yalnızca kendisi için ayırtabilir; yayınlamak bir operatör rolü gerektirir.
6. **Konsol ekranı:** `LessonsScreen`'i rotadan besleyin ve onu `apps/admin/src/main.tsx` içinde kaydedin.
7. **Uygulama ekranı:** `apps/app/src/app/lessons.tsx` rotası `LessonsView`'u besler; Home ona bağlantı verir.
8. **Metinler:** her metin `t()`'den geçer, İngilizce (`en.ts`) ve İspanyolca (`es.json`) olarak.
9. **Testler:** her rotayı kimin çağırabileceği, reddedilen bir rezervasyon (zaten dolu) ve görünümler.

**Bir ajanla:** "C-001'i kur." Ajan `ape-add-feature` becerisini, aynı on adımı izler ve aşağıdaki kontrolleri çalıştırır.

## 6 · Kontrol edin

```sh
pnpm ape change C-001 --check   # değişikliğin doneWhen komutlarını çalıştırır
pnpm ape manifest               # lessons modülü, rotaları, rolleri ve ekranları
pnpm verify                     # tip kontrolü, lint, testler
```

Stüdyonun bitmiş olarak gösterdiği şey ajanın sözünden değil, bu kontrollerden gelir. Değişikliğin id'sini bir trailer'a koyarak commit'leyin, böylece stüdyo işi değişikliğe bağlar:

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

Çalıştığını görmek için http://127.0.0.1:4402 adresindeki uygulamada bir ders ayırtın.

## 7 · Dağıtın

SSH ile erişebildiğiniz yalın bir Ubuntu sunucusuna (24.04 veya daha yenisi) ve ona yönlendirilmiş bir alan adına ihtiyacınız var. Burada sunucu `deploy@203.0.113.10`.

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker, HTTPS, bir güvenlik duvarı, Postgres, Redis, yedekler
pnpm ape deploy deploy@203.0.113.10         # commit'ten oluştur, yedekle, migration uygula, yeniden başlat, sağlığı kontrol et
```

Yeni sürüm sağlık kontrolünden geçemezse `ape deploy` bir öncekini geri koyar. İlk dağıtımdan sonra, ürünün kendi `README.md` dosyasının anlattığı gibi ("On a server") Sahip rolündeki ilk kişiyi oluşturun ve bir e-posta servisini açın.

Dağıtımı bir insanın adımı olarak tutun: kurmayı ve kontrol etmeyi ajanlara bırakın, `ape deploy` komutunu kendiniz çalıştırın.

## Buradan nereye

- [Bir ürün nasıl yapılır](PROCESS.md): beş aşamanın tamamı.
- [Özellikler](FEATURES.md): ödemeler, yapay zekâ, anlık bildirimler, analitik ve daha fazlası; her biri tek bir `pnpm ape enable`.
- [Eklentiler](EXTENSIONS.md): başkalarının yazdığı paketleri ekleyin ya da kendinizinkini yazın.
- [Prototip](PROTOTYPE.md) ve [stüdyo](WORKBENCH.md).
- [Kimlik ve erişim](IDENTITY_ACCESS.md): hesaplar, roller ve haklar.
