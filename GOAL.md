# Incagen — Yaşayan Yol Haritası

Ürün ve sistem davranışı [FLOW.md](FLOW.md) içindedir. Bu belge görevleri, sahipleri, kalite kapılarını ve açık kararları takip eder.

Durumlar: [ ] başlanmadı, [~] devam ediyor, [x] doğrulandı, [!] engelli.
İşe başlamadan sahibi Tarık veya Furkan olarak atanır.

## Aktif milestone: M3 — İlk kaynaklı tablo analizi

### 2026-12-29 — Furkan / Antigravity: TASK-0050, P0 düzeltmeleri, 50 paket (500 özellik hedefi + 4500 kalite kontrolü) ve 11160 satırlık defter

- [x] Sahip: Furkan — **P0-1 · `SelectedFileList` arama açıkken son dosya kaldırma, `filterMode` kalıcı sıfırlama, komşu odak aktarımı, `"Tümünü temizle"` kapsam etiketi ve etkin dil sıralaması.** `cart-after.cjs` (320/375/1280px `rows: 2`, `query: false`, `focus: "BUTTON"`, `scrollWidth <= width`), `filter-after.jsonl` ve `amounts-after.jsonl` geçti.
- [x] Sahip: Furkan — **P0-2 · Varsayılan `npm run test:run` kararlılığı.** `new-analysis-page.test.tsx` (`delay: null`), `App.test.tsx` (`beforeAll` lazy ısıtma), `src/test/setup.ts` (`afterEach` `setLocale("tr")`) ve `vitest.config.ts` (`maxWorkers: 2`, `css: false`, standart `5000ms` zaman aşımı) ile web Vitest **124/124 dosya, 609/609 test, 0 hata** (`jsdom` `817.87s` → `132.78s`).
- [x] Sahip: Furkan — **P0-3 · `task49-*` yardımcılarının gerçek bileşenlere bağlanması ve `0048/078,143,244,354,440` derinleştirmesi.** `task49-intake-prep`, `task49-report-archive` ve `task49-local-workbench-ops` canlı ekranlara (`selected-file-list`, `new-analysis-page`, `live-analysis-report`, `source-dialog`, `history-page`) ve yerel yalıtımlı `task47-local-workbench.tsx` içine bağlandı.
- [x] Sahip: Furkan — **P0-4 · `verify-task-ledger.mjs` paket/vaka/sıra kalıp tekrarı soyucusu ve olumsuz test.** `test:scripts` `159/159` geçti.
- [!] Sahip: Furkan — **P0-5 · `0040/075` dış GCP IAM servis hesabı ayrıştırması engeli.** Dış GCP IAM yöneticisi izni gerektirdiği için `blocked-external` olarak korunuyor.
- [x] Sahip: Furkan — **`0050/0001–5000` · 50 paket (500 özellik hedefi + 4500 kalite/regresyon kontrolü), canlı/yerel ayrımı, laboratuvar performans/CSP ölçümü, 11160 satırlık defter ve GitHub/Netlify yayını.** `task50-intake-parsing`, `task50-analysis-reporting`, `task50-archive-resilience`, `task50-local-experiments`, `task50-acceptance.test.tsx`, `lint` (0 hata/0 uyarı), `build` (`352.662 / 409.600` gzip), `functions` (`395/395`), `scripts` (`159/159`), `python` (`10/10 + pytest`), `ocr:benchmark`, `evaluate:offline`, `integration`, `test:local` (`123/11/0`) ve flagged E2E (`8/8`) geçti.

### 2026-12-29 — Furkan / Antigravity: TASK-0049, E1–E6 düzeltmeleri, 1500 yeni görev (50 paket) ve 6160 satırlık defter

- [~] Sahip: Furkan — **E1 · `SelectedFileList` sekme/filtrede son CSV kaldırılınca PDF kaybolması.** *(Sekme sıfırlaması `filter.cjs` ile doğrulandı; ancak arama açıkken 3→2 dosyaya düşüşte `query=false, rows=0, focus=BODY` hatası `TASK-0050` P0-1 olarak yeniden açıldı.)*
- [x] Sahip: Furkan — **E2–E3 · `Task47LocalWorkbench` açık ölçü eşlemesi (1026 yerine 25) ve aynı kaynak güncellenince bayat toplam (30 yerine 90).** Sütun 0'a sessiz düşüş kaldırıldı, `missingMeasureCount` ayrı izlendi, `sourceSignature` değişiminde düzenlemesizken taze veri yüklendi, düzenleme varken sıfırlama/uyarı gösterildi (`amounts.cjs` `25 -> 90` ve `30 -> 90`, `check-workbench.cjs` 6/6).
- [~] Sahip: Furkan — **E4 · `task48-*` yardımcılarının gerçek bileşenlere bağlanması ve derin kabul testleri.** *(`task48-*` bağlı; `task49-*` uygulama bağlantısı ve `0048/078,143,244,354,440` derinleştirmesi `TASK-0050` P0-3 olarak yeniden açıldı.)*
- [~] Sahip: Furkan — **E5 · 4 haneli ID ve beklenen-tekrar (echo) duyarlı defter denetçisi.** *(Paket/vaka/sıra etiketi soyucusu ve olumsuz test `TASK-0050` P0-4 olarak yeniden açıldı.)*
- [~] Sahip: Furkan — **E6 & `0049/0001–1500` · 50 paket (500 uygulama, 500 sınır durumu, 500 bağımsız kabul), canlı teslim ve 6160 satırlık defter.** *(P0-1..P0-4 bulguları nedeniyle `TASK-0050` kapsamında yeniden doğrulanıyor.)*

### 2026-12-28 — Furkan / Antigravity: TASK-0048, D1–D6 düzeltmeleri, görünür canlı davetli beta iyileştirmeleri, 500 yeni iş ve 4660 satırlık defter

- [x] Sahip: Furkan — **D1–D3 · `Task47LocalWorkbench` sabit değerleri kaldırma, gerçek geri alınabilir düzenleme ve yedek/çıktı ayrımı.** `A009,A011`, `100`, iki sabit `%10` ve `30/-50/40` kaldırıldı; `editedRows` katmanı, `${sourceId}::${sheet}` anahtarı, gerçek `uygula`/`geri al`/`yinele`, 0 eşleşmede geçmiş artırmama ve `recipe.json` / `cleaned-table.csv` / `cleaned-table.json` ayrımı doğrulandı (`check-workbench.cjs` 6/6, `task47-local-workbench.test.tsx`). *(E2–E3 `TASK-0049` altında kapatıldı.)*
- [x] Sahip: Furkan — **D4 · Eski `0040` yüzeysel kanıtların derinleştirilmesi (`0040/205`, `0040/232`).** Gerçek `SourceDialog` odak dönüşü (`task40-ui-closure.test.tsx`) ve sahte kısmi dağıtım/geri dönüş sırası (`task40-ops-closure.test.mjs`) doğrulandı; `0040/075` dış GCP IAM engeli `[!]` korundu.
- [x] Sahip: Furkan — **D5 · Defter şablon tekrarı denetimi ve bayraklı emülatör tarayıcı kabulü.** *(E5 ile 4 haneli ID ve beklenen metin echo soyma eklendi; `test:scripts` `158/158`.)*
- [x] Sahip: Furkan — **D6 · Gerçek davetli beta ekranlarında görünür ilerleme (`0048/001–100`).** *(E1 ile son CSV kaldırıldığında PDF'nin kaybolması hatası `TASK-0049` altında kapatıldı.)*
- [x] Sahip: Furkan — **`0048/101–200` · Bulgudan kaynağa bağlama ve satır inceleme yardımcıları.** *(`source-dialog.tsx` → `validatePhysicalRowJump` bağlantısı tamamlandı.)*
- [x] Sahip: Furkan — **`0048/201–300` · Geçmiş, yeniden açma ve erişim sürekliliği.** *(`history-page.tsx` → `summarizeHistoryQuickFilters` bağlantısı tamamlandı.)*
- [x] Sahip: Furkan — **`0048/301–400` · Kullanılabilirlik, erişilebilirlik, RTL, çevrimdışı dayanıklılık ve bütçe.** *(`task47-local-workbench.tsx` → `resolveLocaleDirection` bağlantısı tamamlandı.)*
- [x] Sahip: Furkan — **`0048/401–500` · Gerçek kabul, 4660 satırlık defter muhasebesi, sürüm notları, GitHub CI ve Netlify teslimi.** *(`task48-acceptance.test.tsx` E1 ve A–Z/arama akışlarıyla derinleştirildi.)*

### 2026-12-28 — Furkan / Antigravity: TASK-0047, C1–C6 düzeltmeleri, 166 eski 0040 açığı, 4160 satırlık defter ve 500 yeni iş

- [x] Sahip: Furkan — **C1–C5 · `0046` denetim düzeltmeleri (`c7a612f`).** C1 üç gerçek seçilebilir rol/tablo eşleme ve bilinmeyen kapsam (`task46-local-workbench.tsx`), C2 takvim/işlem günü hareketli pencere (`task46-time-analytics.ts`), C3 tüm alanlarda takma ad temizliği ve tek dosya sayısı `1` (`task46-review-export.ts`), C4 derleme zamanı deney paketi izolasyonu (`local-analysis-toolkit.tsx` + `verify-release.mjs`, `94` üretim dosyası, `0` deney parçası), C5 tüm test başlıkları ve ortam etiketlerini doğrulayan katı defter denetçisi (`verify-task-ledger.mjs`, `test:scripts` `156/156`).
- [!] Sahip: Furkan — **C6 · Kalan 166 eski `0040` açığı (`7a06a55`, `ec8157d`).** `165/166` madde yerel/Functions/emülatör/operasyon testleri ve mevcut metadata kanıtlarıyla doğrulandı (`computePercentChangeScaled` negatif taban düzeltmesi `0040/195` dahil). **Tek dış engel:** `0040/075` (ayrılmış servis hesabı IAM ayrıştırması; varsayılan compute SA üzerinde sır düzeyinde `roles/secretmanager.secretAccessor`, `workerHasAny: false`; ayrıştırma için dış GCP IAM yöneticisi izni gerekiyor).
- [x] Sahip: Furkan — **`0047/001–100` · Çalışma başlangıcı, kaynak sepeti, eksik dosya, başlık sözlüğü, parmak izi, veri türü, bölgesel sayı, takvim birleştirme, satır sınıfı ve hazırlık özeti (`ec8157d` + `TASK-0048` D3).** `task47-prep.{ts,test.ts}` ve `Task47LocalWorkbench` `recipe.json` / `cleaned-table.{csv,json}` ayrımı doğrulandı.
- [x] Sahip: Furkan — **`0047/101–200` · Düzeltme çalışma sayfası, bul ve öner, boşluk düzeltme, yinelenen satırlar, alan birleştirme, ortak kalıplar, sütun bölme, aralık doldurma, düzeltme geçmişi ve teslim (`ec8157d` + `TASK-0048` D2).** `editedRows` katmanı, gerçek `uygula`/`geri al`/`yinele` ve 0 eşleşmede geçmiş artırmama doğrulandı.
- [x] Sahip: Furkan — **`0047/201–300` · Belge kapsama haritası, sıra kontrolü, fatura kırılımı, iskonto zinciri, ölçü dönüşümü, banka hareketleri, iç transfer temizliği, vade geçmişi, dönem kilidi ve rapor doğrulama fişi (`ec8157d` + `TASK-0048` D1).** Sabit varsayılanlar kaldırılıp gerçek satırlara bağlandı.
- [x] Sahip: Furkan — **`0047/301–400` · İstisna araştırma, fark ağacı, karşılaştırma sepeti, hedefler, ölçü güveni, okuma yoğunluğu, inceleme günlüğü, rapor sürümü, yerel şablon kitaplığı ve kaynak ekli çıktı (`ec8157d` + `TASK-0048` D1/D3).** Gerçek satır fark ağacı ve kaynak ekli çıktı ayrımı doğrulandı.
- [x] Sahip: Furkan — **`0047/401–500` · Yerel çalışma yedeği, indirme izinleri, toplu çıktı, çıktı denetimi, erişilebilir düzeltme, cihaz senaryoları, yük ölçümü, çapraz defter denetimi, kullanıcı kabulü ve GitHub/Netlify son teslimi (`ec8157d` + `TASK-0048` D3/D5).** `verify-task-ledger.mjs` şablon tekrarı denetimi ve bayraklı emülatör E2E doğrulandı.

### 2026-12-26 — Furkan / Antigravity: TASK-0046, B1–B6 düzeltmeleri, 490 eski açık, 3660 satırlık kanıt denetimi ve 500 yeni görev

- [x] Sahip: Furkan — **B1–B3 · `Task45WorkspacePanel` gerçek sütun eşleme, sahte varsayılanları kaldırma, 5 dil temizliği ve yerel deney izolasyonu.** `ROW-1`/`C1`/Ocak 2026/`250`/`2024-02-29`/tek tablo köprüsü kaldırıldı; ağırlık/hacim/değer eşleme, >3 kalem açılır dökümü, temizle+geri al, dosya tabanlı kural dışa/içe aktarımı, `key={table.sourceId}` sıfırlama ve `localOcrSummaryEnabled` üretim izolasyonu tamamlandı (`runtime.test.ts` + `task45-workspace-panel.test.tsx`).
- [x] Sahip: Furkan — **B4 · `scripts/verify-task-ledger.mjs` güvenilir URL, zorunlu beklenti/gözlem ve gerçek test raporu eşleşmesi.** *(C5 ile tüm test başlıkları, sıfır atlama/hata, ortam etiketi ve `compareLedgerTransitions` doğrulaması eklendi; `c7a612f`.)*
- [x] Sahip: Furkan — **B5 · `tabular-analysis-panel.test.tsx` ve `tabular-session.test.tsx` kararlılık düzeltmeleri.** Yavaş test bölündü, `sharedUser` paylaşıldı; web Vitest **`568/568`** geçti.
- [x] Sahip: Furkan — **B6 · Eski açık kalemlerin yerel/emülatör/OCR/tarayıcı doğrulamaları.** Önceki `490 → 166` geçişi **`324`** kayıttır (`300` kanıt eksik + `24` kısmi); kalan `166` eski `0040` maddesinden `165`’i C6 ile kapatıldı, `0040/075` `[!]` ayrıldı.
- [x] Sahip: Furkan — **`0046/001–100` · Çok dosyalı çalışma taslağı, kaynak yenileme, alan eşleme profilleri, şema sapması, çok sayfalı plan, kaynak önceliği, bileşik bağlantı, inceleme kuyruğu, kapsama çizelgesi ve işlem planı.** *(C1 `c7a612f` ile üç gerçek rol/tablo eşleme ve bilinmeyen kapsam düzeltmesi doğrulandı.)*
- [x] Sahip: Furkan — **`0046/101–200` · Tekliften faturaya sapma, üç belge mutabakatı, eksik sevk kapatma, fatura düzeltme zinciri, taksit planı, ters kayıtlar, mahsup, nakit zaman farkı, tedarikçi tutarlılığı ve kapanış raporu.** *(C1 `c7a612f` ile sabit `10/8/9` varsayılanları kaldırılıp gerçek satır toplamlarına bağlandı.)*
- [x] Sahip: Furkan — **`0046/201–300` · Dönem tablosu dönüşümü, hareketli pencere, birikim, karşılaştırılabilir dönemler, hareket sıklığı, hedef dağıtımı, aralık bazlı fiyat listesi, dağılım karşılaştırması, eksik zaman incelemesi ve zaman çizelgesi önizlemesi.** *(C2 `c7a612f` ile takvim/işlem günü kipi ve gerçek sütun seçimleri doğrulandı.)*
- [x] Sahip: Furkan — **`0046/301–400` · Hesap açıklaması, rapor soruları, inceleme rotası, yan yana sürüm farkı, görev listesi, istisna yoğunluğu, çözüm denemeleri, kapsam denetimi, çevrimdışı rapor paketi ve gizlilik kontrolü.** *(C3 `c7a612f` ile tüm alanlarda takma ad temizliği ve tek dosya sayısı `1` doğrulandı.)*
- [x] Sahip: Furkan — **`0046/401–500` · Doğruluk örnekleri, ekrandan hesaba izleme, duyarlı tasarım, kesinti dayanıklılığı, ölçek, kanıt defteri olumsuz senaryoları, dizin, aday kontrolü, emülatör son kullanıcı kabulü ve GitHub/Netlify teslimi.** *(C4–C5 `c7a612f` ile üretim JS parçası izolasyonu, atlanan 9 testin kaydı ve katı defter denetimi doğrulandı.)*

### 2026-12-25 — Furkan / Antigravity: TASK-0045, A1–A6 düzeltmeleri, 449 eski açık, 3160 satırlık kanıt denetimi ve 500 ek iş

- [x] Sahip: Furkan — **A1 · `scripts/verify-task-ledger.mjs` sertleştirme ve `test:scripts` entegrasyonu.** Boş defter ve sahte `0044/999` (`GOAL.md`, `fake`, `xxxx`, kanıtsız) vakaları reddedildi; `structuralOk` / `productAccepted` ayrıldı; `test:scripts` (`151/151`) içine alındı (`0044/461–480` defterde yeniden açıldı).
- [~] Sahip: Furkan — **A2 · Önceki 449 açık kalem (`0039/071–080`, `0040/*`, `0041/002–010, 401–440, 471–480`, `0042/401–480`, `0043/401–420, 431–470`, `0044/401–480`) ve 2211 beyan kanıt derinleştirmesi.** Gerçek koşu günlükleri ve güncel SHA bağlantılarıyla taranıyor; ücretli canlı çağrı gerektirenler dürüstçe `[!]` ayrılıyor.
- [x] Sahip: Furkan — **A3 · `ExtendedLocalToolkits` gerçek veri bağlantıları.** Dead placeholder seçenekler kaldırıldı; `outliers`, `documents`, `formats` ve `controls` gerçek `strict-table-values`, `task44-workspace` ve `task44-domains` hesaplarına bağlandı (`extended-local-toolkits.test.tsx`).
- [x] Sahip: Furkan — **A4 · Sayısal ve takvim sınır düzeltmeleri.** `findRealDateColumn` içinde `isValidIsoCalendarDate` ile `2025-02-29` reddi / `2024-02-29` kabulü; `calculateTieredCost` içinde boş, örtüşen, boşluklu ve eksik kademede kesin toplam durdurma ve eksik birim raporu.
- [x] Sahip: Furkan — **A5 · Varsayılan tam `npm run test:run` kararlılığı.** `App`, `history-page.lifecycle`, `tabular-analysis-panel` ve `tabular-session` izolasyon/`cleanup`/`userEvent.setup({ delay: null })` düzeltmeleri; web `93/93` (`489/489`), Functions `25/25` (`391/391`), `test:scripts` `151/151`, Python `286/286` + `10/10` yeşil.
- [~] Sahip: Furkan — **A6 · Güvenli ara yayın, `0045/001–500` belge zinciri/rapor/kalite kuralları/kabul paketleri ve final teslim.**
- [~] Sahip: Furkan — **`0045/001–200` · Belge kabul masası, zincir, revizyon, sevk, teslim süresi, iade, masraf dağıtımı, paket içeriği, sayım, depo transferi, ekstre, ödeme eşleştirme, tahsilat, kesinti, vade, yerel döviz, dönem kesimi, yaşlandırma, nakit akışı ve bakiye köprüsü.** *(B1–B3 denetimiyle gerçek sütun eşleme, 5 dil ve yerel izolasyon için yeniden açıldı.)*
- [~] Sahip: Furkan — **`0045/201–300` · Rapor okuma listesi, bulgu çekmecesi, satır merceği, ilişki haritası, açıklama katmanı, kesitler, baskı düzeni, yer imleri, karar özeti ve okuma geçmişi.** *(B3: temizleme/kaynak değişimi sıfırlama ve tam ekran bağlantıları için yeniden açıldı.)*
- [~] Sahip: Furkan — **`0045/301–400` · Veri kalitesi kuralları, alanlar arası tutarlılık, koşullu kurallar, kural seti yönetimi, deneme alanı, ihlal kuyruğu, istisnalar, karşılaştırma, kalite raporu ve taşıma.** *(B3: dosya tabanlı içe/dışa aktarım ve doğrulama için yeniden açıldı.)*
- [~] Sahip: Furkan — **`0045/401–500` · Bağlantı denetimi, örnek kitaplığı, çeviri kapsamı, dosya yaşam döngüsü, zaman akışları, test kararlılığı, kanıt kalitesi, dağıtım farkı, davetli beta kabulü ve GitHub/Netlify son teslimi.** `task45-acceptance.test.tsx` ve 3160 satırlık defter doğrulaması sürüyor.

### 2026-12-25 — Furkan / Antigravity: TASK-0044, D1–D7 düzeltmeleri, 2660 satırlık kanıt denetimi ve 500 ek iş

- [x] Sahip: Furkan — **D1–D5 · Sahte/sabit örnekleri kaldırma, katı veri kökeni, D3 eşik hesabı, D4 para birimi ayrıştırma, D5 sözlük tekilleştirme ve varsayılan test kararlılığı.** `adc2866` ile teslim edildi (varsayılan `npm run test:run`, `test:python`, `lint`, `build`, `build:functions` ve `check:secrets` yeşil).
- [~] Sahip: Furkan — **D6–D7 · Kanıt yolu/özet denetimi (2.660 tekil satır), 342 açık maddenin incelenmesi ve `0044/001–500` yeni kapsam.** `task44-provenance`, `task44-workspace`, `task44-domains`, ID-kolonu korumalı `findRealNumericColumn` ve `scripts/verify-task-ledger.mjs` tam doğrulamadan geçti.

### 2026-12-24 — Furkan / Antigravity: TASK-0043, denetim açıkları, 2160 satırlık takip ve yeni kapsam

- [x] Sahip: Furkan — **Dalga 1 · Yayın kilidi, değerlendirme, test kararlılığı ve dosya kabul düzeltmeleri (`0040/031–040, 041–050, 201–240`, `0039/051–060`, `0038/E`, `0041/001, 071–100`).** `2d710f0` ve `8d75da4` ile teslim edildi (`Quality #51610534739` 4/4, `OCR Benchmark #51610534862` yeşil, canlı Netlify `6b2d377c98f6b1d31f89f868`, `rawBytesEqual: true`, `88/88` dosya & `7/7` rota, Functions `b04c0db` `gpt-6-luna` değişmedi).
- [x] Sahip: Furkan — **Dalga 2 + 3 · Sepet etkileşimleri, yerel okuma önizlemesi, kayıt tekrarları ve satış köprüsü (`0041/011–070, 101–110`, `0042/001–010`).** `a1ca687` ile teslim edildi (`Quality #51615413517` 4/4, `OCR Benchmark #51615413579` yeşil; masaüstü/mobil Playwright E2E dahil).
- [x] Sahip: Furkan — **Dalga 4 + 5 · Kategori, eksik değer, sütun anlamı, indirim/iade, kural kontrolü, sepet/birliktelik, çok dilli başlık ve sabit genişlikli metin (`0041/111–140`, `0042/011–050`, `0043/001–040`).** `3281427` ve `3e5bb2a` ile teslim edildi (`Quality #51617431072` 4/4, `OCR Benchmark #51617431080` yeşil).
- [x] Sahip: Furkan — **Dalga 6 + 7 · Düzeltme çalışma alanı, kanal performansı, başlık matrisi, Excel biçim/formül denetimi, çapraz tablo birleştirme kilidi ve satış hunisi (`0041/141–160`, `0042/051–070`, `0043/041–070`).** `20fba8e` ve `978896c` ile teslim edildi (`Quality #51619283015` 4/4, `OCR Benchmark #51619283047` yeşil, canlı Netlify `6b2d4350fa38cf886392e4ce`).
- [x] Sahip: Furkan — **Dalga 8 · Kohort elde tutma, sayfa yapı farkı ve ilişki inceleme (`0042/071–080`, `0043/071–080, 161–170`).** `ab279c0` ile teslim edildi (`Quality #51621119390` 4/4, `OCR Benchmark #51621119530` yeşil).
- [x] Sahip: Furkan — **Dalga 9 + 10 + 11 · Teslimat OTIF/MRR, kayıt sınırı ve dönüşüm kaybı, stok defteri/transfer, sipariş-ödeme mutabakatı, dönem takvimi, ölçüm önerileri/filtreler, hareketli metrik/hedef, oran/yüzdelik/2B yoğunluk ve sayım/SKT/kapsama (`0041/161–200`, `0042/081–150`, `0043/081–160`).** `cafa81a` ile teslim edildi (`Quality #51626878901` 4/4, `OCR Benchmark #51626878823` yeşil).
- [~] Sahip: Furkan — **Dalga 12–16 · Hesap defteri/dağılım/IQR/Pareto, tedarik/BOM/üretim verimi, kapasite/PDF/dipnot, iş akışı SLA, kanıt gezinme/güven, sunum/JSON/NDJSON/sürüm farkı, anket/web/kargo/sayaç, birleştirme/pivot ve dönem kapanışı.** `3f895df` ile teslim edildi (`OCR Benchmark #51630818054` yeşil, `Quality #51630818058` tarayıcı testleri sürüyor).
- [~] Sahip: Furkan — **Dalga 17 + 18 · Toplu seçim/silme ön kontrolü, kota özeti, aralık sözlüğü, Unicode bölme, yerel maskeleme, çevrimdışı sınır, masraf/pazaryeri/kiralama ve kalan yerel boşluklar (`0041/301–310, 361–400`, `0042/241–250, 281–330, 361–400`, `0043/271–280, 321–340, 371–400`).** `ExtendedLocalToolkits` + 5 dil + testlerle yerel doğrulama geçti (`352.321` gzip bayt).
- [ ] Sahip: Furkan — **Kalan `401–500` doğrulama/operasyon/yayın ve `0040`/`0041` kısmi denetim maddeleri.** Gerçek repo betikleri, CI koşuları ve canlı kanıtlarla eşleştiriliyor.

### 2026-12-23 — Furkan / Antigravity: TASK-0042, Codex denetim düzeltmeleri ve 1660 satırlık takip

- [~] Sahip: Furkan — **Dalga 1 · Kritik denetim düzeltmeleri (`0040/027–028, 031–040, 091–098, 121–170, 171–200`, `0041/081, 083, 095–096`).**
  - Gerçek `--invite-beta` dağıtım yolunda `resolveManifestRawFetcher` ile ham bayt manifest çifti doğrulaması zorunlu kılındı (`scripts/deploy-closed-functions.mjs`, `fetchDeployRecord` desteği, `deployCalls === 0` testleri).
  - `scripts/summarize-usage-acceptance.mjs` içinde `cachedInputTokens` ve `cachedInputPer1MTokens` ayrıştırıldı; eksik önbellek tarifesi `hesaplanamadı` döner, `cachedInputTokens > promptTokens` reddedilir.
  - `numeric-format-inspector.ts` hatalı binlik gruplarını (`"12\u00A034"`, `"(1,2,3.45)"`) reddeder; `date-auditor.ts` sınır dışı seri numaralarını (`1e12`, `-1`) `RangeError` yerine güvenli reddeder.
  - Dört `computeFileSha256` çağrısına (`workspace-provider.tsx` x2, `resume-upload-section.tsx`, `analysis-page.tsx`) iptal/hesap/unmount `AbortSignal` bağlandı.
  - `local-invoice-reconciliation-panel.tsx` belge ve tablo dönemlerini ayırdı (`documentPeriod`, `tablePeriod`); Ekim/Kasım aynı tutar (`11,500 USD`) `period-mismatch` regresyonu eklendi.
  - `tabular-analysis-panel.tsx` yeniden kullanım onay kartında somut `eski → yeni` kapsam farklarını (sayfa, ölçüm, grup, birim, sayı biçimi) gösterir.
- [~] Sahip: Furkan — **Dalga 2 · Gerçek PDF/PNG parser çıktısı (`0040/041–050`) ve `0041/001–100` canlı arayüz bağlantısı.** *(Codex denetiminde kalan boşluklar `TASK-0043` içinde yeniden açıldı.)*
  - `scripts/evaluate-analysis-offline.mjs` `buildMixedCandidateFromParsers` artık `parsePdfDocument` ve `runOcrEngine` çıktılarından gerçek tutar/sayfa/normalize `ocrBbox` üretiyor; `duplicate-a` → `duplicate-b` değişim regresyonu `14200` okuyup eski cevap anahtarında reddediliyor; Ubuntu `quality.yml` içine `tesseract-ocr` + `poppler-utils` eklendi.
  - `selected-file-list.tsx` (`computeFileSizeShares`, `suggestDelimitedFormat`), `workspace-provider.tsx` (`applyMonotonicProgress`) ve `tabular-analysis-panel.tsx` (`summarizeTablePreviewQuality` — tek açılır `Önizleme veri kalitesi` bölümü) üzerinden `0041/001–100` modülleri gerçek arayüze bağlandı.
- [ ] Sahip: Furkan — **Kalan `TASK-0042` işleri.** `0041/101–500`, `0042/001–500` ve kalan `0038/0039/0040` satırları (.incagen-local/task-0042/ledger.json — 1660 tekil satır).

### 2026-12-23 — Furkan / Antigravity: TASK-0041, eski açıkların kapatılması ve 500 ek iş

- [~] Sahip: Furkan — **Eski açıklar (`0040/003–240`, `0038` & `0039` denetim bulguları).** `.incagen-local/task-0041/ledger.json` 1160 ayrı anahtarla güncellendi (`verified: 66`, `defect: 2`). Kontrollü ters sıralı saklama yarışı, tek sürümlü kaynak okuyucu (`resolveAnalysisSourcePath`), resmî OpenAI Responses API `output[]` ayrıştırma ve `tabular-jobs.ts` sağlayıcı seçimi, ortak baskı/CSV kapsamı, sunucu toplamı audit farkı (`501→51 = -450`), ikili PNG/PDF + `SOURCE_HASH_MISMATCH` kontrolü, ham bayt manifest kapısı, gerçek kanıtlı yerel fatura mutabakatı (`403c9b3`), `diffScopeForReuse` onay kartı ve `normalizeOcrPageRegions` (`ea802de`) doğrulandı.
- [x] Sahip: Furkan — **Dış karar (`0040/100`).** `OPENAI_API_KEY` (`versions/1`, `ENABLED`), sır düzeyinde `roles/secretmanager.secretAccessor` (`workerHasAny: false`, `GEMINI_API_KEY` korundu, `valueRead: false`) ve canlı `gpt-6-luna` TR+EN sentetik kabul testi geçti (`.incagen-local/task-0040/gpt-6-luna-live-smoke.json`, `2` çağrı, `2.727` token, `TR 6663 ms` / `EN 3022 ms`, `schemaValid: true`, `0040/062, 071, 073–075, 099` doğrulandı). Furkan canlı üretim varsayılanının `gpt-6-luna`’ya geçişini onayladı; `scripts/deploy-closed-functions.mjs` `--invite-beta` varsayılanı `INCAGEN_NARRATIVE_PROVIDER=openai` olarak ayarlandı (`INCAGEN_NARRATIVE_PROVIDER=gemini` ile tek değişkenlik geri dönüş ve `OPENAI_API_KEY` düz ortam engeli korundu).
- [x] Sahip: Furkan — **Kapanan eski açıklar (`0040/027–028, 121–123, 126–127, 220–221`).** İptal edilebilir 25 MiB SHA-256 özetleme (`file-hash.ts`), örnek CSV cevap anahtarı / 2 sayfalı formülsüz XLSX / başlık ve ayraç doğrulama testi (`example-onboarding-verification.test.ts`), `FLOW.md`/`MEMORY.md`/`GOAL.md` canlı `gpt-6-luna` hizalaması ve 1160 satırlık defterde `defect: 0` doğrulaması tamamlandı.
- [x] Sahip: Furkan — **M3 Davetli Beta teknik/operasyon doğrulaması.** Canlı `npm run acceptance:ops` (`2026-12-23T17:03:38Z`: `3/3` Monitoring uyarısı + `1` etkin kanal, `coordinatedRetention: verified`, `schedulerReady: true`, `indexReady: true`, `softDeleteSeconds: 604800`), canlı `gpt-6-luna` (`b04c0db`), tam emülatör/OCR/çevrimdışı doğrulama ve [docs/BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) güncellendi.
- [x] Sahip: Furkan — **`TASK-0041/001–100` · Dosya kabulü, sepet, yükleme, kodlama, ayraç, Excel gezgini, tablo sınırı, sütun profili, sayısal biçim ve tarih denetimi.** `file-intake-diagnostics`, `upload-cart`, `upload-progress`, `encoding-preview`, `delimiter-inspector`, `workbook-explorer`, `table-boundary`, `column-profiler`, `numeric-format-inspector` ve `date-auditor` ile tam birim testleri teslim edildi.
- [ ] Sahip: Furkan — **`TASK-0041/101–500` (Codex devri).** Sıradaki paket: `101–110` (kayıt tekrarları) ve kalan `0038/0039/0040` arşiv denetim/kanıt derinleştirme satırları.

### 2026-12-23 — Furkan / Antigravity: TASK-0040, kritik düzeltmeler, gpt-6-luna backend geçiş hazırlığı ve kalan ürün akışları (240 iş — bağımsız denetim sonrası TASK-0041 ile takip)

- [~] Sahip: Furkan — **001–010 · Devir ve saklama (`0038/A`, `0039/001–010`).** Beş ref `8c252da`→`89b8bdb` doğrulandı; denetimde 1160 satırlık gerçek defter ve kontrollü ters sıralı saklama turu yarışı `TASK-0041`’e açıldı.
- [~] Sahip: Furkan — **011–020 · Dosya değiştirme ve kurtarma (`0038/C`, `0039/021–030`).** Sürümlü yazım tx öncesinde; tüm okuyucuların sürümlü `storagePath`’e bağlanması ve yutulan kopya hatasının testi `TASK-0041`’e açıldı.
- [~] Sahip: Furkan — **021–030 · Yükleme sınırı ve sürdürme (`0038/B,C`, `0039/011–020`).** `createAnalysis` indirmesi `meta.generation` değerine sabitlendi (`024`); iptal edilebilir 25 MiB SHA-256 özetleme ve `AbortError`/oturum değişim testi (`027–028`) doğrulandı (`file-hash.test.ts`).
- [~] Sahip: Furkan — **031–040 · Gerçek yayın kontrolü (`0038/E`, `0039/051–060`).** Salt okunur `--verify-manifest-pair` CLI kipi mevcut; ham bayt eşleşmesi ve gerçek `--invite-beta` mutasyon öncesi zorunlu kapı `TASK-0041`’e açıldı.
- [~] Sahip: Furkan — **041–050 · Bağımsız karma belge sınavı (`0038/F,R`, `0039/041–050`).** Fiziksel PNG/PDF varlık kontrolü mevcut; sabit değerler yerine gerçek ayrıştırıcı çıktısı ve referans SHA bağlama `TASK-0041`’e açıldı.
- [~] Sahip: Furkan — **051–060 · Rapor kimliği ve kapsam (`0038/D`, `0039/031–040, 111–120`).** CSV filtreleniyor; seçim yokken arama baskısı ve ortak kapsam kilidi `TASK-0041`’e açıldı.
- [x] Sahip: Furkan — **061–100 · `gpt-6-luna` yeni sağlayıcı sözleşmesi, `OPENAI_API_KEY` Secret Manager ve maliyet koruması.** Sağlayıcı-bağımsız `narrative-provider.ts`, `openai-secret.ts`, `openai.ts` (`output[]` + ret koruması) ve `tabular-jobs.ts` sağlayıcı seçimi hazır (`b51d0e7`, `5004bcc`, `openai.test.ts` `5/5`). `OPENAI_API_KEY` (`versions/1`, `ENABLED`), sır düzeyinde IAM (`071, 073–075`, `workerHasAny: false`) ve \$0,50 bütçe içindeki canlı `gpt-6-luna` TR+EN sentetik kabul testi geçti (`062, 099`, `2` çağrı, `2.727` token, `schemaValid: true`). **Geçiş (`100`):** Onaylandı; `--invite-beta` varsayılanı `INCAGEN_NARRATIVE_PROVIDER=openai` (`GEMINI_API_KEY` geri dönüş için korunuyor).
- [~] Sahip: Furkan — **101–120 · Tam tablo kontrolü ve düzeltme takibi (`0038/I`, `0039/061–070, 171–180`).** `countsByCode` eklendi; kırpılmış 50’lik liste yerine sunucu toplamı farkı (`501→51 = -450`) ve eksik tarama kilidi `TASK-0041`’e açıldı.
- [~] Sahip: Furkan — **121–130 · İlk rapor ve 2 sayfalı örnek XLSX (`0038/J`, `0039/091–100`).** `atlas-satis-2025.csv` bağımsız `expected.json` toplamı (`121`), 2 sayfalı formülsüz XLSX üretip ayrı önizleme (`122–123`) ve başlık/ayraç eşleme testi (`126–127`) doğrulandı (`example-onboarding-verification.test.ts`).
- [x] Sahip: Furkan — **131–140 · Aylık tekrarlama / `diffScopeForReuse` (`0038/M`, `0039/121–130`).** `HistoryPage` / `AnalysisPage` → `WorkspaceProvider` → `TabularAnalysisPanel` onay kartı bağlandı (`ea802de`, `scope-reuse 2/2`, `workspace-provider 17/17`, `tabular-analysis-panel 17/17`); kendiliğinden analiz başlatmaz.
- [~] Sahip: Furkan — **141–160 · Kaynak inceleme, yönetim özeti ve kıyas (`0038/K,L`, `0039/101–120, 181–200`).** `group-compare.ts` ve `live-analysis-report.tsx` içine eşitlik (`equal`) ve negatif taban (`negative-base`) durumları eklendi (`group-compare.test 3/3`).
- [~] Sahip: Furkan — **161–170 · Geçmiş ve saklama (`0038/N`, `0039/131–140`).** Saklama güvenliği emülatörde doğrulandı; ek arayüz iyileştirmeleri sonraki dilimde.
- [~] Sahip: Furkan — **171–190 · Yerel belge kanıtı ve gerçek kaynaklı fatura mutabakatı (`0038/H,P`, `0039/081–090, 151–160`).** `verifyLocalSummaryProvenance` bölge haritası kontrolü (`local-summary 8/8`), `normalizeOcrPageRegions` OCR yönelim dönüşümü (`ea802de`, `174`) ve gerçek `getLocalGroundedSummary`/`getLocalComparisonTables` kanıtına bağlı `LocalInvoiceReconciliationPanel` (`403c9b3`, `local-invoice-reconciliation 3/3`, `LOCAL_LEAKS=0`) tamamlandı.
- [~] Sahip: Furkan — **191–200 · Yerel dönem farkı (`0038/O`, `0039/141–150`).** Emülatöre özgü koruma sürer (`LOCAL_LEAKS=0`).
- [~] Sahip: Furkan — **201–220 · Dil, erişilebilirlik, ölçüm ve dayanıklılık (`0038/Q,R,S`, `0039/161–170, 201–210`).** Genel test/CI yeşil (`89b8bdb`); yeni akışlara özgü ölçümler `TASK-0041`’de tamamlanacak.
- [~] Sahip: Furkan — **221–240 · GitHub, aday ve mevcut davetli üretim (`0038/T`, `0039/211–220`).** `89b8bdb` / Netlify `6b2bb8ed0a58fd8687d40f68` canlıda (`#51324897007`, `#51324897009`); yeni düzeltme tesliminde ham bayt manifest ve tüm kanıtlar yeniden ölçülecek.

### 2026-12-20 — Furkan / Antigravity: TASK-0039, 0038 açıklarının kapatılması ve yeni özellikler (220 görev — bağımsız denetim sonrası TASK-0040 ile takip)

- [~] Sahip: Furkan — **001–010 · Saklama ve gerçek veritabanı (`0038/A`).** Float ms/nanos (`005`), boş imleç sıfırlama engeli (`006`), `legacyExtraReads` sayacı (`008`) ve gerçek Firestore emülatöründe 351 eşit vadeli kayıt (`integration 27/27`, `analysis-deletion.test 8/8`); iki gerçek ters sıralı tur yarışı `TASK-0040/008`’e açıldı.
- [~] Sahip: Furkan — **011–020 · Yüklemeyi güvenle sürdür (`0038/B`).** `resumeUpload` `checkOnly: true` (`012`), silinen kaydın yeniden oluşturulmadan `not-found` bildirimi (`011`, `workspace-provider.test 17/17`); indirmeyi generation’a sabitleme ve 25 MiB iptal/bayt ölçümü `TASK-0040/024–030`’a açıldı.
- [~] Sahip: Furkan — **021–030 · Belge değişiminde tutarlılık (`0038/C`).** İki geçerli `reviewToken` yarışı (`021`), `PARSER_VERSION` (`028`), `betaExpiresAt` (`029`) ve sıralı değişim (`030`); `completed`/`review` öncesi asıl dosya yazımı ve `storage.rules` reddedilen dosya bağı `TASK-0040/011–022`’ye açıldı.
- [~] Sahip: Furkan — **031–040 · Doğru rapor ve seçili çıktı (`0038/D`).** `inspectArtifactIdentity`, `findingIds` filtresi ve eksik kimlik kilidi mevcut; çok metrikli özet cümlesi, seçili CSV ve aramadan bağımsız baskı `TASK-0040/051–060`’a açıldı.
- [~] Sahip: Furkan — **041–050 · Karma değerlendirme ve gerçek aday (`0038/F,R`).** Biçim-konum, wrong-page, duplicate `caseId` ve Quality bağlantısı mevcut; PNG/PDF sabit değerlerini gerçek ayrıştırıcıya bağlama `TASK-0040/041–050`’ye açıldı.
- [~] Sahip: Furkan — **051–060 · Yayın doğrulayıcısı (`0038/E`).** `24×a` sahte `deployId` reddi (`051`) ve `validateLiveManifestPair` tanımı mevcut; gerçek komut bağlantısı `TASK-0040/031–040`’a açıldı.
- [~] Sahip: Furkan — **061–070 · Kotasız tam tablo denetimi (`0038/I`).** Mevcut `getAnalysisTables` `auditSelection` gerçek emülatörde doğrulandı; 50 sorun kırpılmasından bağımsız sunucu toplamları ve ilk hataya geçiş `TASK-0040/101–110`’a açıldı.
- [~] Sahip: Furkan — **071–080 · Dönem hesaplarının doğruluğu (`0038/G`).** Uyumsuz ölçüm/grup kilidi, boş ölçüm, `ROUND_HALF_EVEN` ve `mapCsvPhysicalStartLines` mevcut; Python eşitliği ve aralıklı Excel satırları `TASK-0040/107–108, 191–200`’de doğrulanacak.
- [~] Sahip: Furkan — **081–090 · OCR dayanağı (`0038/H`).** `textRange` vurgusu ve `normalizeRotatedBbox` mevcut; `regionsByChunkKey` haritasının doğrulayıcıya geçirilmesi ve gerçek yön dönüşü `TASK-0040/171–180`’e açıldı.
- [ ] Sahip: Furkan — **091–100 · İlk rapora ulaşma (`0038/J`).** `TASK-0040/121–130`.
- [~] Sahip: Furkan — **101–110 · Satır inceleme (`0038/K`).** `TASK-0040/141–150`.
- [~] Sahip: Furkan — **111–120 · Yönetim özeti (`0038/L`).** `TASK-0040/055–060, 151–160`.
- [ ] Sahip: Furkan — **121–130 · Ay değiştirerek tekrar kullan (`0038/M`).** `TASK-0040/131–140`.
- [~] Sahip: Furkan — **131–140 · Geçmiş ve vade (`0038/N`).** `TASK-0040/161–170`.
- [~] Sahip: Furkan — **141–150 · Yerel dönem farkı (`0038/O`).** `TASK-0040/191–200`.
- [~] Sahip: Furkan — **151–160 · Yerel belge mutabakatı (`0038/P`).** Elle tutar/güven yerine gerçek kaynak ve satır bağı `TASK-0040/181–190`’a açıldı.
- [~] Sahip: Furkan — **161–170 · Destek ve kullanılabilirlik (`0038/Q`).** `TASK-0040/201–210`.
- [~] Sahip: Furkan — **171–180 · Yeni özellik · hatalı satırları düzeltme listesi.** 50 üstü kırpılma ve sıra değişimi farkı `TASK-0040/101–120`’ye açıldı.
- [~] Sahip: Furkan — **181–190 · Yeni özellik · raporda grupları karşılaştır.** Ortalama adetleri ve eşitlik durumu `TASK-0040/156–160`’a açıldı.
- [~] Sahip: Furkan — **191–200 · Yeni özellik · rapor içinde kanıt arama.** Kaynak adı filtresi, odaklanma ve baskı bağımsızlığı `TASK-0040/059, 148–150`’ye açıldı.
- [~] Sahip: Furkan — **201–210 · Ölçüm ve kabul (`0038/R,S`).** `TASK-0040/211–220`.
- [~] Sahip: Furkan — **211–220 · GitHub ve Netlify teslimi (`0038/T`).** `8c252da` canlıya alındı (`Quality #50656214573`, `OCR #50656214617`, Netlify `6b281315c91a585e3a91b0e5`, `storage.rules` + 5 davetli + 2 saklama ucu); kalan açıklar `TASK-0040/221–240` ile sürer.

### 2026-12-20 — Furkan / Antigravity: TASK-0038 (bağımsız denetim sonrası açık takip — devralanlar TASK-0039)

- [~] Sahip: Furkan — **A · 001–010 · Saklama kuyruğu.** `TASK-0039/001–010` ile kapatılıyor.
- [~] Sahip: Furkan — **B · 011–020 · Yarım yükleme.** `TASK-0039/011–020` ile kapatılıyor.
- [~] Sahip: Furkan — **C · 021–030 · Tek belgeyi değiştir.** `TASK-0039/021–030` ile kapatılıyor.
- [~] Sahip: Furkan — **D · 031–040 · Raporun doğru sürümü.** `TASK-0039/031–040` ile kapatılıyor.
- [!] Sahip: Furkan — **E · 041–050 · Yayın kanıtı.** Sahte `deployId` ve iki manifest bağı `TASK-0039/051–060` ile düzeltiliyor.
- [!] Sahip: Furkan — **F · 051–060 · Gerçek karma belge sınavı.** CSV’ye PDF konumu ve kaynak bağı `TASK-0039/041–050` ile düzeltiliyor.
- [!] Sahip: Furkan — **G · 061–070 · Dönem hesabı ve gerçek satır.** Uyumsuz ölçüm/boş satır/fiziksel satır eşlemesi `TASK-0039/071–080` ile düzeltiliyor.
- [!] Sahip: Furkan — **H · 071–080 · Yerel OCR kanıtı.** Kutu kesişimi ve sayfa güven filtresi `TASK-0039/081–090` ile düzeltiliyor.
- [!] Sahip: Furkan — **I · 081–090 · Analizden önce tabloyu kontrol et.** Tam tablo denetimi `TASK-0039/061–070` ile düzeltiliyor.
- [ ] Sahip: Furkan — **J · 091–100 · İlk doğru rapor.** `TASK-0039/091–100`.
- [~] Sahip: Furkan — **K · 101–110 · Tutarı oluşturan satırlar.** `TASK-0039/101–110`.
- [~] Sahip: Furkan — **L · 111–120 · Raporu inceleme ve teslim.** `TASK-0039/111–120`.
- [~] Sahip: Furkan — **M · 121–130 · Gelecek ay aynı çalışmayı tekrarla.** `TASK-0039/121–130`.
- [~] Sahip: Furkan — **N · 131–140 · Geçmiş ve saklama.** `TASK-0039/131–140`.
- [~] Sahip: Furkan — **O · 141–150 · Fark nereden geldi (yalnız emülatör).** `TASK-0039/141–150`.
- [~] Sahip: Furkan — **P · 151–160 · Belgedeki tutar tabloyla uyuşuyor mu (yalnız emülatör).** `TASK-0039/151–160`.
- [!] Sahip: Furkan — **Q · 161–170 · Destek, dil ve erişilebilirlik.** Tek kaynaklı tanı zamanı/sürüm `TASK-0039/161–170`.
- [~] Sahip: Furkan — **R · 171–180 · Bağımsız ölçüm ve CI.** `TASK-0039/041–050, 201–210`.
- [~] Sahip: Furkan — **S · 181–190 · Yük, dayanıklılık ve sürüm kabulü.** `TASK-0039/201–210`.
- [~] Sahip: Furkan — **T · 191–200 · GitHub ve Netlify finali.** `TASK-0039/211–220`.

### 2026-12-14 — Furkan / Antigravity: TASK-0037, yayın güvenliği, saklama/audit/rapor düzeltmeleri ve ilk ürün/yerel M3-B teslimleri (225 görev)

- [x] Sahip: Furkan — **A · 001–015 · Kanıt ve regresyon tabanı.** Dört ref ve uzak `main`/`furkan` `1a2b7a3ec937ae898d81a663ad963f47c2de7c8b` üzerinde doğrulandı; kullanıcıya ait `.gitignore` ve `.agent/` ayrıldı; Netlify `6b1fa9b6f897479ddc91032a` + 5 davetli Function + saklama Scheduler/indeks + kapalı `checkGemini` (`3a7c812`) + tek davetli ve `2026-12-14` `12/12` Pasifik kotası salt okunur kaydedildi (`.incagen-local/task-0037/baseline-live-audit.json`); `Quality #49241302330` (4/4) ve `OCR Benchmark (Linux) #49241302392` teyit edildi; taban testleri (`339/339` ön yüz, `375/375` Functions, `140/140` betik) ve dört P1/P2 regresyon reprodüksiyonu ile M3-B kontrol örnekleri kaydedildi (`.incagen-local/task-0037/phase-a-baseline.json`).
- [x] Sahip: Furkan — **B · 016–030 · Kanonik yayın onayı ve canlı baseline.** `scripts/beta-launch-readiness.mjs` içindeki `validateCanonicalLaunchDecision` tek resmî açılış kararı doğrulayıcısı olarak `scripts/deploy-closed-functions.mjs` ile birleştirildi; 5 Function baseline tutarlılığı (`endpointCommitDrift`), canlı Netlify manifest okuması, `--acceptance-evidence`, `--ci-evidence` plan-vs-`gh run view` mutasyon sınırı, depo/dal/SHA eşliği ve TOCTOU son okuması eklendi (`test:scripts` `46/46` ilgili birim testi geçti, `docs/DEVELOPMENT.md` güncellendi).
- [x] Sahip: Furkan — **C · 031–045 · Saklama kuyruğu ve audit doğruluğu.** `analysis-deletion.ts` silme bütçesi dolduğunda işlenmemiş ilk kaydı imlece almadan durarak `r3` atlama hatasını düzeltti; `parseRetentionCursor` biçim/süre doğrulaması, imleç yazma hatası/gecikme metrikleri ve eşzamanlı lease testleri eklendi (`test:functions` `377/377`); `audit-dependencies.mjs` boş çıktıyı, eksik/sayısal olmayan/negatif/tutarsız sayaçları `unreadable`, high/critical dışındaki sıfır dışı çıkışları `process_error` olarak ayırdı (`audit-dependencies.test.mjs` ve canlı `audit-dependencies.mjs` geçti).
- [x] Sahip: Furkan — **D · 046–060 · Rapor kurtarma ve tutarlı artefakt.** `getAnalysisResult` çıktısına doğrulanmış `meta` (`attemptId`, `artifactSha256`, `preparationAttempt`, `completedAt`) eklendi; `tabular-analysis-panel.tsx` toparlanmış içeriği aynı kullanıcı/oturum/kayıt/deneme/SHA ile bağlayıp geç gelen `recheckResult` yanıtlarının normal snapshot sonucunu ezmesini engelledi; `LiveAnalysisReport` bekleyen snapshot sırasında sentetik süre/deneme üretmez (`tabular-session.test.tsx` `20/20`, `e2e/tabular-analysis.spec.ts` chunk toparlanma senaryosu eklendi).
- [x] Sahip: Furkan — **E · 061–075 · Ürün teslimi 1 · Karma belgede hazırlanabilenleri koru.** `contracts.ts` ve `prepareAnalysis` içine `PreparationFailureCode` + `sourceStates` eklendi (`sha256` + `ready`/`partial` ayrımı, sağlam ham dosyaların Storage’da korunması); `preparation-status.ts`, `AnalysisPage` ve `PreparedDocuments` aynı adlı dosya ayrımı, 5 dilli hata türü rehberi ve mobil kartlarla güncellendi (`analysis-page.lifecycle.test.tsx` + `prepared-documents.test.tsx` geçti, `integration/analysis.test.mjs` ve `e2e/preparation-experience.spec.ts` karma belge kabulü eklendi).
- [x] Sahip: Furkan — **F · 076–090 · Ürün teslimi 2 · Yerel kaynaklı belge özeti.** `local-summary.ts` karma PDF sayfa düzeyi `text-layer`/`ocr` ayrımı, `textRange`, çok kaynaklı atıf korunumu, farklı sayısal iddialarda birleştirmeme ve `preparationAttempt` sürüm geçersizleştirmesiyle güncellendi (`local-summary.test.ts` `5/5`, `test:functions` `378/378`, macOS `ocr:benchmark` `ocr-v1` 4/4+2/2 ve `ocr-v2` 5/5+2/2 `CER=0`/`WER=0`).
- [x] Sahip: Furkan — **G · 091–105 · Kaynaklı rapor çıktısı ve çalışma tekrar kullanımı.** `createReportMarkdown` içine `Hazırlık sürümü` ve `Analiz denemesi` bağlandı; `LiveAnalysisReport` güncel deneme uyuşmazlığında dışa aktarma/panoyu kilitleyip pano hatasında yanlış başarı göstermemeyi garantiledi; `metrics-csv.test.ts` TR/AR round-trip ve kapsam dışı sayfa izolasyonunu, `TabularAnalysisPanel` uyumsuz tablo uyarısını ve `workspace-provider.test.tsx` `reuseSetup` izolasyonunu doğruladı (`51/51` ilgili test geçti).
- [x] Sahip: Furkan — **H · 106–120 · M3-B ölçüm, izolasyon ve açık ürün kararları.** `FileDropzone` ve `PlanPage` içine PNG/taranmış PDF okuma ve kota sınırı metinleri 5 dilde eklendi; `local-summary.test.ts` OCR `timeout`/`limit-exceeded` durumunda hazır metin belgelerinin korunduğunu ve ücretli kotaya 0 etki yaptığını doğruladı (`6/6`); `verify-release.mjs` (`verify-release.test.mjs` `18/18`) canlı `dist/` içine `runLocalGroundedSummary`, `getLocalComparisonTables` ve emülatör modüllerinin sızmasını yasakladı, üretim `deploy` uç listeleri yalnız CSV/XLSX ve saklama uçlarını korudu. **M3-B üretime açılış kapıları:** çok dilli OCR kıyas eşiği (`CER<=0.08`, `WER<=0.15`), yalıtılmış Cloud Run/Linux işçi güvenliği, bellek/depolama bütçesi, kaynak provenance doğrulaması. **İzleme ayrı durumu:** `timeout-alert` ve `model-rejection-alert` canlı e-posta teslimi kanıtlı; `server-error-alert` (5xx) politikası ve Cloud Run metrik bağlantısı etkin, ilk canlı 5xx e-posta tatbikatı veya doğal 5xx kanıtı açık karar olarak ayrıldı. **Açık kararlar:** üretim OCR motor seçimi (Cloud Run Tesseract/Vision API), 2. davetli açılış zamanlaması.
- [x] Sahip: Furkan — **I · 121–135 · Ürün teslimi 3 · Çoklu belgede kanıt inceleme.** `local-summary-panel.tsx` ve `local-summary-markdown.ts` içine `sourceId`+SHA-256 dosya ayrımı, aktif bulguyu koruyan dosya filtresi, yan yana 320 px uyumlu çelişki kartları, `Escape` odak dönüşü, `aria-live` duyurusu ve Markdown aktarımı eklendi (`local-summary-panel.test.tsx` geçti, `e2e/local-summary.spec.ts` genişletildi).
- [x] Sahip: Furkan — **J · 136–150 · Ürün teslimi 4 · İki dönemli tablo karşılaştırması.** Yalnız emülatörde etkin `getLocalComparisonTables` ucu, kesin `BigInt` ondalık aritmetikli `local-period-comparison.ts` (`100->120`, `50->0`, `0->20` sıfır baz, eksik dönem, para birimi/ölçüm uyuşmazlığı, yinelenen dönem uyarısı, `common`/`addedInSecond`/`missingInSecond` grup ayrımı) ve `sessionStorage` kapsam korumalı `LocalPeriodComparisonPanel` eklendi (`local-period-comparison.test.ts` `3/3`, üretim `dist/` paketinde 0 bayt sızıntı).
- [x] Sahip: Furkan — **K · 151–165 · Ürün teslimi 5 · Kesinti sonrası yüklemeyi sürdürme.** `createAnalysis` idempotent çağrısı Storage’da boyut/tür eşleşen dosyaları `uploadedKeys` ile döndürdü; `WorkspaceProvider.start` ve `resumeUpload` ile `ResumeUploadSection` sunucuda korunan dosyaları atlayıp yalnız eksik yerel dosyaları doğrulayarak tamamladı, tarayıcı belleğine ham dosya baytı yazmadan iptal/oturum/manifest uyumsuzluğu koruması sağladı (`workspace-provider.test.tsx` `15/15`, `integration/analysis.test.mjs` ve `e2e/preparation-experience.spec.ts` kesinti senaryoları eklendi).
- [x] Sahip: Furkan — **L · 166–180 · Referans seti ve otomatik kaynak doğruluğu.** Birleşik `fixtures/analysis-reference/index.json` (20 vaka: `v1`, `ocr-v1`, `ocr-v2` ve yeni `mixed-v1` — 3 pozitif + 2 negatif kontrol) SHA-256 ve konum şemasıyla oluşturuldu; `scripts/evaluate-analysis-offline.mjs` içine `verifyReferenceIndex`, `validateExtendedLocator` (`pdfPage`/`ocrBbox`/`tableRow`), `evaluateMixedReferenceSuite` (prompt-injection veri izolasyonu, eksi değer/sıfır payda/dönem-para birimi çelişkisi, aynı sayı yanlış kaynak reddi, OS OCR tutarlık eşiği) ve PII’siz `--compare` eklendi (`evaluate-analysis-offline.test.mjs` `9/9`, `--verify-index` ve `--suite mixed-v1` geçti, `fixtures/analysis-reference/README.md` güncellendi).
- [x] Sahip: Furkan — **M · 181–195 · İlk kullanım ve beta desteği.** `ExampleReportHeader` ana analiz akışı korundu (`Analize başla`); `NewAnalysisPage` ilk deneme kutusu kendi CSV/XLSX veya örnek CSV ile başlangıcı açıkladı; `preparation-status.ts` ayraç/çalışma sayfası/ölçüm sütunu eylem ipuçlarını 5 dilde ekledi (`prepared-documents.test.tsx` `6/6`); `tabular-session.test.tsx` dolu kota/yetki iptalinde tamamlanmış geçmiş raporların okunabilir kaldığını kanıtladı (`21/21`); `SettingsPage` (`04 / Oturum`) 30 gün beta saklama + 7 gün soft-delete korumasını hizaladı; `SupportDialog` e-posta/metin içermeyen `Tanı bilgisini kopyala` çıktısı ekledi (`support-dialog.test.tsx` `2/2`); `docs/BETA-ACCEPTANCE.md` içine PII’siz ilk davetli kontrol listesi eklendi. **2. davetli hazırlık ölçütü (canlı davetli `1`’de korundu):** `server-error-alert` 5xx bildirim tatbikatı veya onaylı tatbikat kaydı + 1. davetli stabilite penceresi (0 açıklanamayan 5xx/kota sapması) sonrasında sahip onayıyla açılabilir.
- [x] Sahip: Furkan — **N · 196–210 · Eski veri, kapasite ve güvenli işletim.** `capacity-resilience.test.tsx` (`3/3`) `preparationReview`/`manifest`/`betaExpiresAt` eksik eski kayıtların hatasız açıldığını, üretimde `localOcrSummaryEnabled=false` korumasını ve 150 kayıtlı Geçmiş aramasının 100 ms altında tamamlandığını doğruladı; `live-analysis-download.test.tsx` (`27/27`) kaynak indirme sırasında kapatma/`AbortController` iptalinde yan etki oluşmadığını kanıtladı; `ops/README.md` ve `docs/DEVELOPMENT.md` günlük kota (`2/12`), 30 gün saklama / 7 gün soft-delete ve `--rollback-closed` değişmezlerini belgeledi.
- [x] Sahip: Furkan — **O · 211–225 · Commit, GitHub, Firebase ve Netlify.** Tüm yerel kalite kapıları doğrulandı (`npm run lint` `0` hata, `npm run build` `328.885` gzip bayt <= `409.600`, `liveLocalSummaryLeaks: 0`, `build:functions`, ön yüz `48` dosya `357/357`, Functions `23` dosya `379/379`, Python `286/286` + `10/10`, betik `145/145`, macOS `ocr:benchmark` `overallStatus: "passed"`, `evaluate-analysis-offline` `--verify-index` ve `--suite mixed-v1` yeşil, Firebase entegrasyon `23/23`, Playwright masaüstü `60/60` + mobil `61/61` + yerel OCR/dönem karşılaştırma `3/3` aktif yeşil). `check:secrets`, 5 alan bazlı commit, dört ref eşliği, yeşil GitHub `Quality` + Linux OCR CI, temiz worktree davetli `cloud-preview` + Firebase (`--invite-beta` & `--retention-only --invite-beta`, `checkGemini` `3a7c812` korundu, 0 yerel özet Function) + Netlify üretimi ve çağrısız canlı kabul ile devir tamamlanır.

### 2026-12-14 — Furkan / Antigravity: TASK-0036, dağıtım güvenliği, rapor kurtarma, saklama imleci ve yapılandırılmış audit (165 görev)

- [x] Sahip: Furkan — **A · 001–015 · Devir kanıtı, çapraz kontrol ve önceki görev kapanışı.** Dört Git ref’i (`HEAD`, `main`, `furkan`, `origin/main`, `origin/furkan`) `a756c1d6c18cfea7af8508bc1ec83e3aad90c024` üzerinde eşitlendi; ilk davetli CSV (`7945f6a4...`, `2.501,00 USD`) ve iki sayfalı XLSX (`c38a9853...`, `Hizmetler`, satır ağırlıklı `40,00 EUR`) SHA/hesap bağımsız doğrulandı; `3a7c812` ücretli kabulü ile `a756c1d` çağrısız yayın/izleme/OCR/kota ayrımı `GOAL.md` ve `docs/GEMINI.md` içine işlenip `TASK-0035` ve `TASK-0013` kapatıldı.
- [x] Sahip: Furkan — **B · 016–030 · Davetli yayın ön kanıtı ve GitHub kapısı.** `deploy-closed-functions.mjs` içinde `--invite-beta` için önceki yayın kanıtı (`--prior-evidence`), kesin `decision: "approve"` onay doğrulaması (`--launch-decision`), zorunlu yeşil GitHub `Quality` kapısı (`--ci-evidence` / `gh`), strict `checkGemini` okunabilirlik kontrolü ve `docs/DEVELOPMENT.md` karar yolu teslim edildi (`test:scripts` `140/140`).
- [x] Sahip: Furkan — **C · 031–045 · Saklama dağıtımı ve kısmi yayından toparlanma.** `--retention-only --invite-beta [--plan]` açık `createAnalysis` ile uyumlu saklama uç güncellemesini, `closed-backend.mjs` `previousRevisions` + `endpointStates` teşhisini ve `--rollback-closed` okuma blokaj güvenliğini sağladı (`closed-backend`, `deploy-closed-functions`, `check-beta-operations` birim testleri dahil `140/140`).
- [x] Sahip: Furkan — **D · 046–060 · Rapor yükleme, sonlu bekleme ve oturum.** `analysis-result-loader.ts` aynı UID yeniden girişleri için `userSessionToken` WeakMap izolasyonu ve `inFlightResults` temizliği; `use-analyses.ts` abonelik kapatma koruması; `tabular-analysis-panel.tsx` 15 sn sonlu snapshot beklemesi, salt okunur `recheckResult`, atomik `artifactState` değiştirme, `ReportChunkBoundary` kurtarması ve 5 dilli metinler eklendi (`vitest run` `45` dosya `339/339`, ESLint `0` hata).
- [x] Sahip: Furkan — **E · 061–075 · Saklama kuyruğu ve audit doğruluğu.** `analysis-deletion.ts` kalıcı `internalMaintenance/betaRetentionCursor` imleci, eşit `betaExpiresAt` sınır atlaması ve PII’siz metrik günlüğü eklendi (`test:functions` `23` dosya `375/375`); `audit-dependencies.mjs` ve `.github/workflows/quality.yml` iki ağacı bağımsız JSON ile sınıflandırdı (`root: clean`, `functions: clean`, `0` yüksek/kritik).
- [x] Sahip: Furkan — **F–J · 076–150 · Kaynaklı rapor teslimi, çoklu belge, yerel OCR, işletim ve erişilebilirlik/performans.** Tam kapılar ek Gemini model çağrısı üretmeden doğrulandı: `npm run lint` (`0`), `npm run build` (`316.919` gzip bayt <= `409.600`, `0` yerel özet sızıntısı), `test:python` (`286/286` + `10/10`), `check:secrets` (`452/0`), Firebase entegrasyon (`21/21`), izole masaüstü/mobil `tabular-analysis.spec.ts` (`16/16`) ve macOS `ocr-prototype` (`ocr-v1` 4/4+2/2, `ocr-v2` 5/5+2/2, `CER=0`, `WER=0`).
- [x] Sahip: Furkan — **K · 151–165 · Commit, GitHub ve Netlify finali.** Paketli commit’ler `main`/`furkan` eşitliği, yeşil GitHub `Quality` + Linux OCR CI, `--invite-beta` ve `--retention-only --invite-beta` canlı Firebase yayını, temiz Netlify üretim dağıtımı, sıfır maliyetli kabul ve `GEMINI.md` devir raporu kapsamı tamamlanır.

### 2026-12-13 — Furkan / Antigravity: TASK-0035, ilk davetli ürün kabulü, sertleştirme ve davetli üretim teslimi (220 görev)

- [x] Sahip: Furkan — **A · 001–020 · İlk davetli ürün kabulü** (`TASK-0013` davetli beta ürün kabulüne bağlı). İlk davetli oturumundan (`3a7c812` canlı adayında, `.incagen-local/task-0035/first-invite-product-acceptance.json`) CSV (`2.501,00 USD`, negatif `-150.25` satır 5, boş satır 3 atlandı, `14.306 ms`, `896` token) ve iki sayfalı XLSX (`Hizmetler`, satır ağırlıklı `40,00 EUR`, kapsam dışı `Notlar`/`999999` sıfır sızıntı, `8.988 ms`, `1.119` token) ilk denemede geçti; yenileme, Geçmiş ve doğrudan URL’de `0` ek model çağrısı üretildi ve her iki rapor sahip hesabında korundu (`retentionDays: 30`).
- [x] Sahip: Furkan — **B · 021–040 · Rapor yenileme ve gezinme.** Eşzamanlı sonuç isteği birleştiricisi (`analysis-result-loader.ts`), paralel `LiveAnalysisReport` ön-yüklemesi, Firestore snapshot gecikme koruması, `artifactAttempt` oturum ayrımı, `useAnalysis`/`useAnalyses` kullanıcı ve kayıt izolasyonu ile `unavailable`/`not-found`/`permission-denied` ayrımı eklendi; `36/36` birim testi ve izole masaüstü/mobil `16/16` `tabular-analysis.spec.ts` (soğuk yenileme, iki sekmede sıfır ek başlangıç ve diğer sekmeden silme dahil) geçti.
- [x] Sahip: Furkan — **C · 041–060 · İş kabulü, kota ve durum.** Mevcut yaşam döngüsü, lease, kota ve sağlayıcı sözleşmeleri doğrulandı; sabit saatli İstanbul/Pasifik + DST takvim geçişleri ve eski sayaç geçişi (`provider-calendar.test.ts`, 3/3) ile 374 Functions birim testi ve 21 Firebase entegrasyon testiyle kanıtlandı.
- [x] Sahip: Furkan — **D · 061–080 · CSV/XLSX dosya ve kaynak doğruluğu.** 225’li çok dilli cevap anahtarı matrisi (5 dil × 5 düzen × 3 biçim × 3 işlem) ile Unicode rakam/eksi işareti/negatif sıfır, rakam grup etiketleri, eşitlik kararlı sırası, boş ilk sütun/uzak ölçüm sütunu, gizli/benzer Unicode sayfa ve bozuk XLSX vakaları kalıcı `python/tests/test_ledger_matrix.py` içine taşındı (`286/286` pytest + `10/10` Python-rapor geçti).
- [x] Sahip: Furkan — **E · 081–100 · Beş dilde anlatı ve rapor ürünü.** Beş dilli anlatı, kaynak/satır bağı, dinamik metrik tablosu, CSV/Markdown dışa aktarma, 320 px RTL ve koyu/açık/azaltılmış hareket davranışı `tabular-result.test.ts` (`108/108`), `python-to-report.test.ts` (`10/10`), `reference.test.ts` (`8/8`) ve `16/16` masaüstü/mobil tarayıcı kabulüyle doğrulandı.
- [x] Sahip: Furkan — **F · 101–120 · 30 günlük yaşam döngüsü ve silme.** `deleteExpiredBetaAnalyses` 25-kayıt açlık (starvation) riskine karşı `orderBy("betaExpiresAt", "asc")` + sınırlı sayfa imleci (`RETENTION_BATCH_SIZE=25`, `RETENTION_MAX_PAGES=4`) ve PII’siz hata kodlarıyla (`beta-retention-cleanup-failed`) sertleştirildi (`analysis-deletion.test.ts`, 3/3); canlı `coordinatedRetention: verified`, `FLOW.md` ve `ops/README.md` 30 gün / 7 gün soft-delete eşliği doğrulandı.
- [x] Sahip: Furkan — **G · 121–140 · Davet erişimi ve tekrarlanabilir dağıtım.** `deploy-closed-functions.mjs` ve `closed-backend.mjs` içine salt okunur `--invite-beta --plan`, `createAnalysis` dahil 5 uçlu `--invite-beta` (onaylı karar/önceki yayın SHA kanıtı, `checkGemini` değişmezliği, kısmi hata `deploySummary`), 5 uçlu `--rollback-closed` ve `diagnoseReleaseDrift` eklendi (`137/137` betik testi + `docs/DEVELOPMENT.md`).
- [x] Sahip: Furkan — **H · 141–160 · Kullanıcı akışı, erişilebilirlik ve hız.** `npm run lint` (`0` hata), başlangıç JS paketi `316.335` gzip bayt (`<= 409.600`), rapor rotası lazy chunk ölçüleri, 5 dil/RTL/tema/a11y ve `16/16` masaüstü/mobil tablo E2E kabulü doğrulandı.
- [x] Sahip: Furkan — **I · 161–180 · İşletim kanıtı ve üretim güvenilirliği.** Canlı salt okunur envanterde `3/3` etkin Monitoring politikası, `1/1` etkin kanal, `verified` Scheduler + `betaExpiresAt` indeksi ve `604.800s` soft-delete doğrulandı; kök `0`, `functions/` `0` yüksek/kritik (`5` orta `exceljs` alt bağımlılığı) audit doğrulandı; `.github/workflows/quality.yml` registry kesintisini gerçek audit bulgusundan ayırır.
- [x] Sahip: Furkan — **J · 181–200 · Yerel OCR ve kaynaklı karma belge özeti.** macOS Apple Vision `ocr:benchmark` (`ocr-v1` 4/4 + 2/2, `ocr-v2` 5/5 + 2/2, `CER=0`, `WER=0`, `provenance.valid: true`, `.incagen-local/task-0035/ocr-macos-benchmark.json`), `integration/local-summary.test.mjs` ve üretim derlemesinde `0` yerel OCR sızıntısı doğrulandı.
- [x] Sahip: Furkan — **K · 201–220 · Commit, GitHub, canlı yayın ve devir.** `e1ac5ce`, `afa89fe`, `46be9d6`, `795c637`, `a756c1d` dört dalda eşitlendi; GitHub `Quality` [`#49038294479`](https://github.com/tarik-taskin/Incagen/actions/runs/49038294479) (4/4 yeşil) ve `OCR Benchmark (Linux)` [`#49038294434`](https://github.com/tarik-taskin/Incagen/actions/runs/49038294434) (yeşil) doğrulandı; `a756c1d` üzerinde davetli Netlify (`6b1dd852930311aa9ce10b1b`, `85/85` dosya, `7/7` rota, `liveLocalSummaryLeaks: []`), 5 davetli + 2 saklama Functions ucu (`coordinatedRetention: verified`), kasıtlı kapalı `checkGemini` (`3a7c812`), Cloud Run işçisi (`incagen-extract-00004-gx5`), 2 e-posta teslimli uyarı + etkin 5xx metrik bağlantısı ve çağrısız yayın sonrası davet/iptal provası (`.incagen-local/task-0035/invite-admission-evidence.json`, `aiJobs: 0`, `modelCalls: 0`, `cleanup: "verified"`) tamamlandı (`GEMINI.md` devri yazıldı).

### 2026-12-11 — Furkan / Codex: TASK-0013, davetli CSV/XLSX beta açılışı

- [x] Sahip: Furkan — `5b5d9ee` adayının beş canlı raporunun sayılarını ve kaynaklarını doğrula. İngilizce XLSX açıklamasındaki ortalama/toplam çelişkisi, regresyon testi ve anlatım denetimiyle düzeltildi.
- [x] Sahip: Furkan — Üç canlı uyarı koşulunu ekip kanalına bağla (zaman aşımı + model reddi e-posta teslimi kanıtlandı; 5xx politikası ve Cloud Run metrik bağlantısı doğrulandı) ve canlı sentetik CSV’de ham kaynak, türetilmiş dosya ve Firestore kaydının birlikte silinmesini doğrula. Tekrar ve hesap temizliği geçti.
- [x] Sahip: Furkan — 30 günlük saklamayı yalnız yeni beta tablolarına uygula, planlı temizliği sentetik canlı kayıtla ve aynı yayın SHA’sıyla doğrula (`3a7c812`, `scheduled-retention-evidence.json`).
- [x] Sahip: Furkan — İlk tek hesap ve mevcut 2/12 kotası belirlendi; beş rapor insan onayı, bildirim teslimi, davetli/davetsiz kabulü ve davetli açılış (`3a7c812`, Netlify `6b1c5ade7dfe5bb882aa023a`, 1 etkin davetli) tamamlandı.
- [x] Sahip: Furkan — İlk davetli hesabıyla gerçek üretim akışında CSV (`2.501,00 USD`) ve XLSX (`40,00 EUR`) ürün kabulü tamamlandı (`.incagen-local/task-0035/first-invite-product-acceptance.json`, `TASK-0035 / A · 001–020`).

### 2026-12-10 — Furkan / Codex: TASK-0034, beş dil kapsamı ve kaynaklı özet bütünlüğü

- [x] Sahip: Furkan — Arayüz, yeni rapor ve tanı araçları Türkçe, İngilizce, Almanca, İspanyolca ve Arapça ile çalışır. Eski raporun özgün parmak izi, metni ve kaynakları korunur. Beş dilde 85 bağımsız istek ve anlatı kontrolü geçti. Rota testi kota aboneliğini Firestore’dan yalıtarak gerçek gezinme ve taslak korunumu davranışını sınar.
- [x] Sahip: Furkan — Tam kabul, insan incelemesi ve kota planı beş kanonik vakaya geçirildi. Aynı SHA, zorunlu smoke, ilk redde durma ve doğrulanmış temizlik şartları betik paketinde geçti. Canlı aday kabulü yayın maddesinde izlenir.
- [x] Sahip: Furkan — Yerel özet yetkili hazırlık sürümüne bağlıdır. Bozulmuş kayıt tekrar kullanım, geçmiş ve kaynak önizlemesinde reddedilir. Yeni deneme ayrı dosya yazar ve önceki dosya başarılı geçişten sonra temizlenir. Firebase entegrasyonunda 20/20 geçti.
- [x] Sahip: Furkan — Yayın paketinin yerleşik grafik sözlüğü ve örnek belgelerin kullanılmayan tema yazı tipleri temizlendi. Beş dilde gerçek üretim grafiği çalıştı. Word örneklerinde toplam on sayfanın piksel eşliği ve kaynak hash’leri, yerel tarayıcı paketinde 111 senaryo ve ayrı OCR koşusunda iki senaryo doğrulandı.
- [x] Sahip: Furkan — GitHub Quality `48638878763` denetimindeki `GHSA-2756-j7rr-9464` için ExcelJS altındaki `unzipper` 0.12.5’e sabitlendi. Temiz kurulumda yüksek ve kritik kayıt 0, orta önem kaydı 5. XLSX okuma/yazma, 20 entegrasyon ve 14 tablo tarayıcı senaryosu geçti. Canlı dağıtım yayın maddesinde izlenir.
- [x] Sahip: Furkan — XLSX içindeki boş satır ve sütunlardan sonraki veri fiziksel koordinatıyla korunur. Beş çalışma kitabı düzeninde 60 kırmızı regresyon yeniden üretildi ve 65/65 senaryo geçti. Hazırlık, gerçek Python hesabı ve Firebase sonucunda satır, sütun, kaynak ve ağırlıklı ortalama eşliği doğrulandı.
- [x] Sahip: Furkan — `5b5d9ee` GitHub Quality, kapalı Firebase/Netlify dağıtımı ve beş dil mekanik kabulü tamamlandı. Takip eden ürün incelemesi ve davetli açılış TASK-0013 altında izlenir.

### 2026-12-07 — Furkan / Antigravity: TASK-0033, İngilizce XLSX performans doğrulaması, EN öncelikli 6/6 kabul, Linux OCR kıyaslaması ve yerel emülatör kaynaklı özet akışı (120 görev)

- [x] Sahip: Furkan — **1–10 · Devir ve sürüm kanıtı.** Dört dal (`main`, `origin/main`, `furkan`, `origin/furkan`) `cbf7a90fb7a73633b23c62d0e6f66f47aad805fb` üzerinde eşitlendi; yerel `.gitignore` ve `.agent/` korundu. `TASK-0032` kapalı Netlify (`6b1542eae674bcdb7848c35b`, 85 dosya, 7 rota), beş kapalı Firebase ucu (`prepareanalysis-00024-rel`, `startanalysis-00025-des`, `getanalysistables-00023-vah`, `getanalysisresult-00023-pez`, `checkgemini-00027-lot`), özel Cloud Run işçisi (`incagen-extract-00004-gx5`), `--preflight-synthetic: ready`, `--verify-closed` ve GitHub Quality [`47641265182`](https://github.com/tarik-taskin/Incagen/actions/runs/47641265182) kanıtlarıyla kapatıldı; açık `TASK-0032/114` (`full-stopped-check.json`: 4 başlatılmış [AR XLSX, DE CSV geçti; EN XLSX `validation / unsupported-performance` ile durdu], 2 başlatılmamış [TR CSV, ES XLSX], 5 hesap temizliği `verified`) `TASK-0033` içine taşındı. EN XLSX vaka sözleşmesi (`Services`, satır ağırlıklı `40 EUR`, `Team A`/`Team B` ve fiziksel satırlar) ile macOS OCR-v1 başlangıç ölçümü (`6/6`, `CER=0`, `WER=0`, 5 kaynaklı cümle, sıfır üretim çağrısı) sabitlendi.
- [x] Sahip: Furkan — **11–30 · EN XLSX kırmızı regresyonları ve dar doğrulama düzeltmesi.** Sentetik İngilizce epistemik kapsam uyarılarında (`These amounts do not establish performance differences.`, `Performance differences cannot be inferred from the selected amounts.`) yanlış `unsupported-performance` reddi önce kırmızı testte yeniden üretildi (`tabular-result.ts:212`). Yalnızca aynı cümlecikte performans ifadesine bağlı epistemik olumsuzlamaya izin veren `isSafeEnglishPerformanceCaveat` eklendi; varsayılan üstünlük (`Team B's higher performance cannot be attributed to costs.`), `not only …`, `do not doubt`, ilgisiz `without`/`not … so` ve noktalı virgül/satır sonu sonrası iddialar tüm alanlarda reddedildi. Sürümlü tasarım + holdout seti ([en-performance-cases.v1.json](fixtures/analysis-reference/en-performance-cases.v1.json)) ve sınırlı `validationField` (`summary|findings|recommendations|limitations`) enum’u eklendi; `tabular-result.test.ts` (30/30), `result-contract.test.ts` (42/42) ve `python-to-report.test.ts` (9/9) geçti.
- [x] Sahip: Furkan — **31–40 · Tam kabul sırası (EN öncelikli) ve tekrar eden yayın engelleri.** `scheduledAcceptanceCases("full")` yürütme sırası EN XLSX -> AR XLSX -> DE CSV -> TR CSV -> ES XLSX olarak güncellendi; `full:1..6` kanonik kimlikleri, TR smoke ve eski sıralı kanıtlar geriye dönük korundu. `usageRecord`, `reports` ve durma tanısı sınırlı `validationField` enum’unu ham anlatı sızdırmadan taşır; ilk/son vaka reddi, farklı SHA birleştirme reddi ve `--output` temiz JSON kanıtı 33/33 `accept-tabular-cloud.test.mjs` testiyle doğrulandı ve [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) güncellendi.
- [x] Sahip: Furkan — **41–50 · Linux ortamında gerçek OCR.** Linux/çapraz platform Tesseract + Poppler adaptörü ([ocr-tesseract.mjs](scripts/ocr-tesseract.mjs)), Apple Vision ile ortak üst-sol `[0,1]` koordinat sözleşmesi (`normalized-top-left`), `validateNormalizedRegions` sınır denetimi, sayfa seçici PDF OCR (`onlyPages`), eksik motor/dil/zaman aşımı ayrımı ve `finally` geçici dosya temizliği eklendi.
- [x] Sahip: Furkan — **51–60 · Daha zor belgeler (ocr-v2) ve ölçülebilir kalite.** Sürümlü zorlu [ocr-v2](fixtures/analysis-reference/ocr-v2/expected.json) seti (düşük kontrast, 90° döndürülmüş fatura, sayfa 1’i OCR’dan atlayan 2 sayfalık karma PDF, aynı adlı `monthly-report.png` USD/TRY çakışmalı iki belge, ayrı kategoride tutulan boş/bozuk negatif kontroller) oluşturuldu. macOS Apple Vision üzerinde `ocr-v1` (4/4 okunabilir, 2/2 negatif, `CER=0`, `WER=0`, 2,4s) ve `ocr-v2` (5/5 okunabilir, 2/2 negatif, `CER=0`, `WER=0`, 6,5s, 162 MB tepe bellek) geçti; Linux CI kıyas işi ([ocr-benchmark.yml](.github/workflows/ocr-benchmark.yml)) ve [fixtures/analysis-reference/README.md](fixtures/analysis-reference/README.md) eklendi.
- [x] Sahip: Furkan — **61–70 · Hazırlanan gerçek kaynaktan kayıtlı yerel özet (emülatör).** Yalnız `FUNCTIONS_EMULATOR=true` ortamında çalışan idempotent [local-summary.ts](functions/src/analysis/local-summary.ts) (`runLocalGroundedSummary`, `getLocalGroundedSummary`, `getLocalSummarySource`) eklendi; SHA-256 bütünlük denetimi, yinelenen iddia birleştirme, para birimi/dönem çelişkisi, ikinci hesap erişim reddi ve `deleteAnalysis` ile türetilmiş temizlik `local-summary.test.ts` (4/4) ve `integration/local-summary.test.mjs` dahil 20/20 Firebase entegrasyon testiyle doğrulandı.
- [x] Sahip: Furkan — **71–80 · Tarayıcıda gerçek özet ve kaynak doğrulaması.** Yalnız `VITE_FIREBASE_MODE !== "cloud" && VITE_LOCAL_OCR_SUMMARY_ENABLED === "true"` ile açılan [local-summary-panel.tsx](src/features/reports/local-summary-panel.tsx) 6 dil + RTL ile eklendi; üretim paketinde dead-code-elimination (`PROD_BUNDLE_LOCAL_OCR_LEAKS: []`) doğrulandı. `e2e/local-summary.spec.ts` masaüstü ve mobilde gerçek PNG + PDF + boş görsel + çelişki + tıklanabilir görsel bölgesi + `Escape` odak dönüşü + yenileme + EN/koyu/AR RTL + ikinci kullanıcı erişim reddiyle 2/2 geçti (`.incagen-local/task-0033-local-browser-ocr-evidence.json`); kapalı varsayılan yapıda panelin görünmediği 24/24 kapalı tarayıcı koşusunda doğrulandı.
- [x] Sahip: Furkan — **81–90 · Operasyon, regresyon ve yerel kalite.** Güncel salt okunur canlı envanter (`.incagen-local/task-0033-ops-inventory-2026-12-07.json`, `2026-12-07T04:56:30.745Z`: 0 politika/kanal/TTL/lifecycle, `604800s` soft delete) alındı; `npm run lint` (0 hata), `npm run build` (`352.961` gzip bayt <= `409.600`, 0 yerel OCR sızıntısı), `npm run build:functions`, `npm run check:secrets` (0 bulgu), 328/328 ön yüz, 224/224 Functions, 134/134 script, 57+9 Python, 20/20 Firebase entegrasyon, 2/2 yerel OCR E2E ve 24/24 kapalı tarayıcı E2E geçti; [FLOW.md](FLOW.md) hizalandı.
- [~] Sahip: Furkan — **91–100 · Git teslimi, Quality ve sabit aday.**
- [ ] Sahip: Furkan — **101–110 · Final kapalı Firebase ve Netlify yayını.**
- [ ] Sahip: Furkan — **111–120 · Tek adayda altı canlı dil ve kapanış.**

### 2026-12-06 — Furkan / Antigravity: TASK-0032, önceki dil kapsamı ve canlı kabul, yerel OCR deneyi ve karma belge özet prototipi (120 görev)

- [x] Sahip: Furkan — **1–10 · Devir, aday ve açık işin sabitlenmesi.** Dört dal (`main`, `origin/main`, `furkan`, `origin/furkan`) `2aacf0cb251e5be768618200b82be30e206f911a` üzerinde eşitlendi; yerel `.gitignore` ve `.agent/` korundu. Canlı Netlify (`6b149ac213b992491138f9c6`, kapalı bayraklar), beş kapalı Firebase ucu (`prepareanalysis-00023-gew`, `startanalysis-00024-mil`, `getanalysistables-00022-miy`, `getanalysisresult-00022-ger`, `checkgemini-00026-viy`) ve özel Cloud Run işçisi (`incagen-extract-00004-gx5`) salt okunur doğrulandı. `TASK-0031/114` açık mekanik kabul olarak taşındı (`2aacf0cb` tam koşu `4/6`: DE/EN/TR/ES geçti, sonraki CSV `unsupported-completeness` ile durdu, AR XLSX başlamadı, `6/6` temizlik `verified`). Yerel Apple Vision OCR motoru (`tr-TR`, `en-US`, `de-DE`, `es-ES`, `ar-SA`) doğrulandı.
- [x] Sahip: Furkan — **11–30 · Önceki dil kapsamı regresyonu.** Tarihsel doğrulama ve test ayrıntıları `5245b91` commit kaydında.
- [x] Sahip: Furkan — **31–40 · Kabul aracı, önceki kabul sırası ve makinece okunur kanıt.** `scheduledAcceptanceCases("full")` yürütme sırası AR XLSX -> DE CSV -> EN XLSX -> TR CSV -> ES XLSX olarak güncellendi; `full:1..6` kanonik kimlikleri, TR smoke ve eski kanıt geriye dönük uyumluluğu korundu. `scripts/check-beta-evidence.mjs` içine npm başlık satırlarını karıştırmayan temiz JSON çıktısı (`--output <dosya.json>`) eklendi ve [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) güncellendi (33/33 `accept-tabular-cloud.test.mjs`).
- [x] Sahip: Furkan — **41–50 · Gerçek görüntüden metin çıkaran yerel OCR deneyi.** Sürümlü sentetik [ocr-v1](fixtures/analysis-reference/ocr-v1) seti (`screenshot-turkish.png`, `scanned-invoice.pdf`, `selectable-report.pdf`, `mixed-deck.pptx`, `blank-page.png`, `corrupt-image.png`, `expected.json`), yerel macOS Apple Vision sarmalayıcısı (`scripts/ocr-vision.swift`) ve deterministik `npm run ocr:prototype` kalite kapısı eklendi. Gerçek OCR koşusu 6/6 vaka geçti (PNG, taranmış PDF, metin katmanlı PDF `ocrInvoked: false` ve 2 slaytlı karma PPTX için CER `0`, WER `0`; boş/bozuk girdi ayrımı ve kaynak konum eşliği doğrulandı).
- [x] Sahip: Furkan — **51–60 · Görsel ve karma belge için kaynaklı özet prototipi.** `scripts/ocr-prototype.mjs` ile OCR ve PDF/PPTX metin parçaları mevcut `assessDocumentReadiness` ve `selectBudgetedChunks` hattına sıfır Cloud Run/Firebase/Gemini çağrısıyla bağlandı; 5 kaynaklı özet cümlesi (`provenance.valid: true`, `status: "partial"`, `blank-page.png` kapsam dışı, `currency-mismatch` ve `period-mismatch` çakışmaları) üretildi ve 4/4 `scripts/ocr-prototype.test.mjs` birim testiyle (aynı dosya adı SHA-256 ayrımı, yanlış atıf reddi, düşük güven/dürüst boş durum, dar UTF-8 çok baytlı metin bütçesi) doğrulandı. [FLOW.md](FLOW.md) ve [fixtures/analysis-reference/README.md](fixtures/analysis-reference/README.md) hizalandı.
- [x] Sahip: Furkan — **61–70 · Gerçek kullanıcı akışı ve kritik regresyonlar.** Masaüstü ve mobil Chromium E2E (`e2e/report.spec.ts`, `e2e/app.spec.ts`, `e2e/tabular-analysis.spec.ts` — 34/34) ve Firebase emülatör entegrasyonu (19/19) ile normal akış, TASK-0030 sadeleştirmeleri, PNG/karma belge hazırlık durumu, XLSX `Services` 40 EUR, CSV kaynak satırları, AR RTL 320 px klavye/erişilebilirlik, yenilemede sıfır ek çağrı ve yetkisiz ikinci hesap erişim reddi doğrulandı.
- [x] Sahip: Furkan — **71–80 · Operasyon ve insan incelemesi teslim paketi.** Güncel salt okunur canlı envanter (`.incagen-local/task-0032-ops-inventory-2026-12-06.json`, `2026-12-06T10:42:12.685Z`, `incagen-eeef4`: 0 alarm politikası, 0 bildirim kanalı, 0 Firestore TTL, 0 Storage lifecycle Delete, `604800s` soft delete) alındı; alarm şablonları, silme izolasyonu, geri kapatma ve inceleme taslağı koruma testleri geçti. Açık ekip kararları `TASK-0013` altında kalır.
- [x] Sahip: Furkan — **81–90 · Yerel kalite ve teslim kapsamı.** `npm run lint` (0 hata), `npm run build` (`348.813` gzip bayt <= `409.600`), `npm run build:functions` (izole OCR dosyaları üretim paketine taşınmadı), `npm run check:secrets` (424 dosya, 0 bulgu), 328/328 ön yüz, 219/219 Functions, 132/132 script, 57+9 Python, 19/19 Firebase entegrasyon, 34/34 masaüstü/mobil Chromium ve `npm run ocr:prototype` (6/6) geçti.
- [x] Sahip: Furkan — **91–113, 115–120 · Git teslimi, GitHub Quality, final kapalı yayın ve canlı kabul başlangıcı.** `5245b91`, `dda8ad4`, `cbf7a90` dört dalda eşitlendi; [GitHub Quality #47641265182](https://github.com/tarik-taskin/Incagen/actions/runs/47641265182) 4/4 geçti; Netlify `6b1542eae674bcdb7848c35b` (`85/85` dosya, `7/7` rota), 5 kapalı Firebase ucu (`cbf7a90`), `--preflight-synthetic: ready`, `--verify-closed` (0 model çağrısı, `1` hesap `verified`), TR CSV `--smoke` (`13.914 ms`, `977` token, `2` hesap `verified`) ve tam koşuda AR XLSX (`7.703 ms`, `1.141` token) ve DE CSV (`7.675 ms`, `931` token) geçti (`5` hesap temizliği `verified`).
- [!] Sahip: Furkan — **114 · Altı dilli tam koşu (TASK-0033’e taşındı).** `cbf7a90` üzerinde `3/6` geçti (AR XLSX, DE CSV); 4. vaka EN XLSX `validation / unsupported-performance` ile durdu, TR CSV ve ES XLSX başlatılmadı. Açık iş `TASK-0033` içinde çözümleniyor.

### 2026-12-06 — Furkan / Antigravity: TASK-0031, Almanca CSV doğrulama, hazırlık durumu netliği, çoklu belge hazırlığı ve altı dilli beta kabulü (120 görev)

- [x] Sahip: Furkan — **1–10 · Başlangıç ve kanıt.** Dört dal (`main`, `origin/main`, `furkan`, `origin/furkan`) `6520bde00f50343dbe273a35edb2d228e34ecc04` üzerinde eşitlendi; yerel `.gitignore` ve `.agent/` değişiklikleri kullanıcı işi olarak teslim dışı bırakıldı. Canlı Netlify manifesti (`6520bde`, 85 dosya, kapalı bayraklar), kapalı beş Firebase ucu (`24f76a3`, `prepareanalysis-00022-yok`, `startanalysis-00023-fuz`, `getanalysistables-00021-gip`, `getanalysisresult-00021-cor`, `checkgemini-00025-gac`), özel Cloud Run işçisi (`incagen-extract-00004-gx5`, `sha256:ad82aca8ccacdc9006e411f2b8e9d292c7519cbdb478a969116ee19163105c0c`, `python/` ile güncel) ve `24f76a3` duran koşu tanısı (`recordedCompleted: 2`, `recordedFailed: 1`, `unrecorded: 3`, `reportedCleanup: "verified"`) doğrulandı.
- [x] Sahip: Furkan — **11–30 · Almanca CSV doğrulama düzeltmesi, altı dil ve model sözleşmesi.** Sentetik Almanca olumsuz cümlede (`"Aus diesen Werten lassen sich keine Leistungsunterschiede ableiten."`) mevcut yanlış `unsupported-performance` reddi önce kırmızı yeniden üretildi; yalnızca aynı cümlecikte olumsuzlama + veriden çıkarılamazlık bağı olan Almanca uyarılara izin veren en dar düzeltme (`isSafeGermanPerformanceCaveat` / `claimsUnsupportedPerformance`) uygulandı. Ardışık olumlu iddialar, `nicht nur … sondern auch` yapıları, sınırlama alanındaki performans hükümleri, Unicode tırnak/sınırlar ve 6 dil sözleşmesi 28/28 `tabular-result.test.ts` + 42/42 `result-contract.test.ts` testiyle doğrulandı.
- [x] Sahip: Furkan — **31–40 · Hazırlık ve özetleme durumunun anlaşılması.** `src/features/reports/preparation-status.ts`, `PreparedDocuments` ve `AnalysisPage` ile tek görsel OCR/görsel kapsamı, metin katmanı bulunan/bulunmayan kaynak satırı ayrımı, karma belge tutarlılığı, kapalı tablo AI açıklaması, kayıtlı AI raporu durumu ve eski/eksik kayıt koruması 6 dilde (o tarihteki dil kapsamı) ve Arapça RTL’de doğrulandı; TASK-0030 sadeleştirmeleri korundu.
- [x] Sahip: Furkan — **41–50 · Görsel ve çoklu belge hazırlığı.** `document-readiness.ts` içine metin katmanı olmayan PPTX slayt sınıflandırması ile `OcrCandidate` (`sha256`, `detectedMime`, `dimensions`) ve `OmittedChunkRef` (`sha256`) izlenebilirliği eklendi; tek PNG, karma PDF/DOCX/PPTX, aynı adlı çoklu belge ve dar UTF-8 bütçesi 8/8 testte sıfır ağ/sağlayıcı çağrısıyla doğrulandı ve [referans kalite kapısına](fixtures/analysis-reference/README.md) bağlandı.
- [x] Sahip: Furkan — **51–60 · Kullanıcı akışı ve kaynak bütünlüğü.** `e2e/report.spec.ts` içine normal yükleme durum eşliği ve PNG + metin belgesi karma turu, klavye odak/erişilebilirlik, iki tema Axe, Arapça RTL ve `prefers-reduced-motion` kabul testi eklendi; mevcut tablo/XLSX/yetkilendirme regresyonlarıyla birlikte 34/34 masaüstü/mobil Chromium ve 19/19 Firebase entegrasyon testi geçti.
- [x] Sahip: Furkan — **61–80 · Kabul aracı dayanıklılığı ve beta operasyon kanıtı.** Tam koşuda DE CSV birinci, EN XLSX ikinci sıraya alındı (`full:1..6` kanonik kimlikleri ve TR smoke korundu); `stopped` tanısına `recordedStarted` eklendi; eski sıralı `c3666cf` ve `24f76a3` kanıtları geriye dönük doğrulandı (128/128 script testi); canlı `npm run acceptance:ops` envanteri `.incagen-local/task-0031-ops-inventory-2026-12-06.json` dosyasına kaydedildi (`0` politika/kanal/TTL/lifecycle, `604800s` soft delete).
- [x] Sahip: Furkan — **81–90 · Yerel kalite ve uygulama kapanışı.** `npm run lint` (0 hata), ön yüz (`348.813` gzip bayt <= `409.600`) ve Functions derlemeleri, 328/328 ön yüz, 218/218 Functions, 128/128 script, 57+9 Python, 19/19 Firebase entegrasyon ve 34/34 masaüstü/mobil Chromium testi geçti.
- [x] Sahip: Furkan — **91–110 · Git teslimi, GitHub Quality ve final kapalı yayın.** `5deffc4`, `ee88b22`, `2aacf0c` dört dalda eşitlendi; [GitHub Quality](https://github.com/tarik-taskin/Incagen/actions/runs/47580211693) 4/4 geçti; Netlify `6b149ac213b992491138f9c6` (85 dosya, 7 rota), kapalı 5 Firebase ucu (`2aacf0cb`), `--preflight-synthetic: ready` ve `--verify-closed` (0 model çağrısı, temizlik `verified`) doğrulandı.
- [x] Sahip: Furkan — **111–113, 115–120 · Canlı smoke, ölçüm, inceleme dosyası ve teslim.** TR CSV `--smoke` geçti (`19.000,5 USD`, `16.285 ms`, `832` token, `2` hesap temizliği `verified`); tam koşuda DE CSV, EN XLSX, TR CSV, ES XLSX geçti (`6` hesap temizliği `verified`).
- [!] Sahip: Furkan — **114 · Altı dilli tam koşu (TASK-0032’ye taşındı).** `2aacf0cb` üzerinde `4/6` geçti; 5. vaka CSV `validation / unsupported-completeness` ile durdu, AR XLSX başlatılmadı. Açık iş `TASK-0032` içinde çözümleniyor.

### 2026-12-05 — Furkan / Codex: TASK-0030, hazırlık ve çalışma alanı sadeleştirmesi

- [x] Sahip: Furkan — Ana sayfadaki örnek ve belge kapsamı kartları kaldırıldı. Üstteki örnek rapor bağlantısı masaüstü ve mobil Chromium’da doğrulandı.
- [x] Sahip: Furkan — Ayarlar’daki veri ve kota kartı ve bu karta ait arşiv aboneliği kaldırıldı. Ayarlar akışı ve 19 Firebase entegrasyonu geçti.
- [x] Sahip: Furkan — Hazırlık ekranındaki Markdown indirme ve pano eylemleri kaldırıldı. Belge ayrıntıları ile gerçek rapor eylemleri doğrulandı. Lint, derleme, 324 ön yüz, 215 Functions, 128 betik ve 8 Chromium testi geçti.

### 2026-12-03 — Furkan / Codex: TASK-0029, çalışma sayfası doğruluğu ve altı dilli beta kabulü (48 görev)

- [x] Sahip: Furkan — **1–4 · Açık XLSX engeli.** (1) Önceki EN reddini `be00910` kabul kaydına bağla. (2) Normal İngilizce kapsam ifadesinin yanlış reddini yeniden üret. (3) Aynı metindeki doğru ve yanlış sayfa adının birlikte geçtiği açığı yeniden üret. (4) Ham model yanıtı almadan kod bulgusunu önceki canlı red nedeninden ayır.
- [x] Sahip: Furkan — **5–8 · Sayfa denetimi.** (5) Yalnız eşleşen özgün sayfa adı konumunu tanı. (6) Doğru adın çevredeki farklı adı gizlemesini engelle. (7) Genel İngilizce kapsam ve bileşik kelime davranışını düzelt. (8) Tırnak içindeki açık sayfa adını özgün kimlikle karşılaştır.
- [x] Sahip: Furkan — **9–12 · Model yönergesi.** (9) XLSX açıklamasında seçili kayıt kapsamını iste. (10) Sayfa adını doğrulanmış rapor kapsamından göster. (11) CSV format korumasını sınayıp sürdür. (12) Ortalama, grup etiketi ve kanıt bağının gerçek hesapla eşleştiğini doğrula.
- [x] Sahip: Furkan — **13–16 · Regresyon matrisi.** (13) EN nötr ve yanlış ad vakalarını doğrula. (14) Çok sözcüklü ve tırnaklı özgün adı sınamaya al. (15) Almanca, İspanyolca ve Arapça yerelleştirilmiş nötr davranışı koru. (16) Red nedeninin ve tek model çağrısı sınırının korunduğunu doğrula.
- [x] Sahip: Furkan — **17–20 · Canlı deneme sırası.** (17) Tam koşuda önce kırılan EN XLSX’i çalıştır. (18) Altı vaka kimliğinin ve dosya formatının aynı kalmasını sağla. (19) Tarihsel kanıtın doğrulanmasını geriye dönük koru. (20) İlk redde durma ve çağrı sınırını koru.
- [x] Sahip: Furkan — **21–24 · Kısmi koşu bilgisi.** (21) Duran tam koşunun tamamlanan ve bekleyen vaka sayılarını göster. (22) İlk redde yalnız tanımlı güvenli neden kodlarını göster. (23) Yanlış SHA, yinelenen vaka veya bozuk sayacı reddet. (24) Kısmi kanıtla açılış kapısının kapalı kaldığını doğrula.
- [x] Sahip: Furkan — **25–28 · Önceki aday ve operasyon.** (25) Dört dal ve GitHub Quality kanıtını yeniden kontrol et. (26) Worker imajı ile üretimdeki beş kapalı Firebase ucunu doğrula. (27) Mevcut Netlify manifestini ve kapalı mod kanıtını eşleştir. (28) Önceki adayın gerçek sağlayıcı gününde 9 deneme hakkı bulunduğu çağrısız doğrulandı.
- [x] Sahip: Furkan — **29–32 · Yerel kalite.** Lint, iki derleme, 327 ön yüz, 215 Functions, 128 betik, 57 Python, 9 Python-rapor, 19 Firebase entegrasyonu ve 14 masaüstü/mobil tablo testi geçti.
- [x] Sahip: Furkan — **33–36 · Git teslimi.** 414 dosyada sır bulgusu yok. `af1fae4` ve `24f76a3` dört dalda. [GitHub Quality](https://github.com/tarik-taskin/Incagen/actions/runs/47145056255) geçti.
- [x] Sahip: Furkan — **37–40 · Sabit kapalı aday.** `24f76a3` için 86 Netlify dosyası, yedi rota, kapalı beş Firebase ucu ve mevcut özel worker doğrulandı. Kapalı CSV/XLSX kabulü sıfır model çağrısı ve doğrulanmış temizlikle geçti.
- [x] Sahip: Furkan — **41–42 · TASK-0028 EN XLSX engeli.** `24f76a3` Türkçe smoke 48.367 ms ve 970 token ile geçti. Tam koşuda ilk vaka EN XLSX geçti. `Services` sayfasının fiziksel kaynak satırlarına bağlı 40 EUR ortalama doğrulandı (30.184 ms, 981 token).
- [!] Sahip: Furkan — **43 · Altı dilin tamamı.** EN ve TR geçti. DE CSV anlatısı `unsupported-performance` nedeniyle reddedildi ve koşu 2/6’da durdu. ES ve AR için koşu kaydı oluşmadı. Sağlayıcı gününde 5 deneme kaldı, tam koşu için 6 gerekiyor. Yerel sentetik provada Almanca olumsuz bir performans ifadesi de aynı kodla reddediliyor. Canlı redde yol açan cümle kaydedilmedi. Beklenen kanıt geçerli DE anlatısı ve kota hazır olduğunda aynı adayda altı dilin tamamlanması.
- [x] Sahip: Furkan — **44 · Ölçüm ve temizlik.** Tam koşunun EN, TR ve DE süreleri ve tokenları kaydedildi. Kapalı prova, smoke ve duran tam koşuda sırasıyla 1, 2 ve 4 geçici hesabın temizliği doğrulandı.
- [x] Sahip: Furkan — **45–48 · Çıkış kanıtı.** Doğrulanmış TR smoke için inceleme dosyası ve rapor hash’ine bağlı bekleyen taslak hazır. Kapalı yayın eşliği doğrulandı. Altı dilli koşu, insan incelemesi, uyarı teslimi, saklama ve ilk kohort onayı açık.

### 2026-12-03 — Furkan / Codex: TASK-0028, güvenilir kaynak ve beta teslimi (50 görev)

- [x] Sahip: Furkan — Kullanıcı isteğiyle Plan kartındaki İstanbul takvimi açıklama satırını kaldır ve kota kartını doğrula.
- [x] Sahip: Furkan — **1–4 · Hazırlık özeti.** (1) Başlık ve kapsamı güvenli Markdown metni yap. (2) Dosya adlarını ve notları aynı kuralla göster. (3) Satır ayırıcılarını ve boş başlığı işle. (4) Hazırlık ve canlı raporda ortak kaçış kuralını regresyonla doğrula.
- [x] Sahip: Furkan — **5–8 · Belge keşfi.** (5) Dil değişince arama sonuçlarını yenile. (6) Aramayı Unicode yazım biçimlerine dayanıklı yap. (7) Pano isteği sürerken tekrar tıklamayı kilitle. (8) İndirme ile pano geri bildirimlerinin sırasını tarayıcı bileşeni testinde doğrula.
- [x] Sahip: Furkan — **9–12 · Arşiv aktarımı.** (9) Boşluk ve kontrol karakterleriyle başlayan formül benzeri hücreleri düz metin yap. (10) Geçersiz eski tarihleri boş dışa aktar. (11) İndirme hatasını erişilebilir ve yerelleştirilmiş göster. (12) Formül, eski kayıt ve yeniden denemeyi sınayan regresyonları çalıştır.
- [x] Sahip: Furkan — **13–16 · Belge bütçesi.** (13) JSON dizi ve nesne ek yükünü bayt hassasiyetinde hesapla. (14) Tam sınıra sığan UTF-8 parçayı koru. (15) Her belge için sınıra sığan ilk uygun parçaya fırsat ver. (16) Kaynak sırasını ve kapsam dışı konumları doğrula.
- [x] Sahip: Furkan — **17–20 · Çoklu belge doğruluğu.** (17) Türkçe ve Arapça birleştirme işaretleriyle hedef eşleşmesini düzelt. (18) TSV tablo içeriğini hazırlık sınıflamasında tanı. (19) Metin katmanı uyarısına uygun kaynak konumu kullan. (20) Belge kimliği çakışmasını paket bağlamı kurulmadan yakala.
- [x] Sahip: Furkan — **21–24 · Fiziksel CSV kaynağı.** (21) Tek CR ile biten satırlarda ayıracı başlıktan seç. (22) LF/CRLF ve tırnak içi satır sonu davranışını koru. (23) Python ve TypeScript testlerini aynı kaynak satırlarına bağla. (24) Kapalı kabul örneğinde ayraç, toplam ve kaynak eşliğini sınayacak kanıt oluştur.
- [x] Sahip: Furkan — **25–28 · İnsan incelemesi dosyası.** (25) Rapor metninin tablo ve Markdown yapısını bozmamasını sağla. (26) Özet üretiminde okunan rapor baytlarını tekrar doğrula. (27) İnceleme komutunda boşluklu ve özel karakterli yolları doğru aktar. (28) Dosyayı özel izinle atomik güncelle.
- [x] Sahip: Furkan — **29–32 · Operasyon kanıtı.** (29) Kaynak şablonu bulunmazsa envanter kontrolünü açıklanabilir tut. (30) Silme kuralı ve soft delete ölçümünü eksik metadata durumunda ayır. (31) Kural ve kanal eşleşmesinin yanlış olumlu sonuçlarını sınamaya al. (32) Güncel canlı gözlemle operatör kararlarını ayrı kaydet.
- [x] Sahip: Furkan — **33–36 · Canlı kabul ön kontrolü.** (33) Depolanan kota sayacı ile uygulama kotasının eşliğini kontrol et. (34) Aktif sağlayıcı beklemesini yeni kabul hesabından önce kontrol et. (35) Okuma hatası ve eksik kayıt durumlarını ayrı doğrula. (36) Ön kontrolün modele veya yeni hesaba geçmediğini regresyonla kanıtla.
- [x] Sahip: Furkan — **37–38 · Aday ve worker kaynak kanıtı.** Önceki aday `1f1420d` dört dal, beş kapalı Functions ucu, Cloud Run ve 85 dosyalı Netlify manifestinde eşleşti. [Quality](https://github.com/tarik-taskin/Incagen/actions/runs/46960413270). Yeni worker kaynak arşivi ve yerel izole CSV/XLSX kabulü doğrulandı.
- [x] Sahip: Furkan — **39–40 · Kapalı yayın.** Cloud Build gerçek CSV/XLSX kabulü geçti. Worker `incagen-extract-00004-gx5`, Netlify paketindeki 86 dosya ve yedi rota ile beş kapalı Firebase ucu `be00910` adayı için doğrulandı.
- [x] Sahip: Furkan — **41–43 · Yerel kalite.** Lint ve iki derleme, 327 ön yüz, 215 Functions, 126 script, 57 Python ve 9 Python-rapor testi ile 19 Firebase entegrasyonu geçti.
- [x] Sahip: Furkan — **44 · Tarayıcı kabulü.** 107 masaüstü/mobil Chromium testi geçti, üç platform senaryosu atlandı.
- [x] Sahip: Furkan — **45–48 · Git ve üretim kanıtı.** 414 dosyada sır bulgusu yok. `34e67ee`, `a77d5a2` ve `be00910` dört dala eşitlendi. [GitHub Quality](https://github.com/tarik-taskin/Incagen/actions/runs/47139020314) 4/4. Kapalı CSV/XLSX provası kaynak satırlarını, tarayıcıyı, sıfır model çağrısını ve temizliği doğruladı.
- [!] Sahip: Furkan — **49 · Altı dil kabulü.** `be00910` Türkçe gerçek prova 84.298 ms ve 926 token ile geçti. Tam koşuda TR geçti, EN XLSX `translated-worksheet` doğrulamasında reddedildi. İlk redde duruldu ve üç geçici hesabın temizliği doğrulandı. EN XLSX engeli TASK-0029’da canlı olarak giderildi. Altı dilin kalan kabulü TASK-0029 görev 43’te izleniyor.
- [x] Sahip: Furkan — **50 · Beta çıkış engelleri.** Kapalı yayın doğrulandı. Tam altı dilli koşu, insan incelemesi, izleme/bildirim teslimi, saklama ve ilk kohort onayı bekliyor. Gerçek sentetik Türkçe raporun inceleme dosyası ve red kaydı özel kabul dosyalarında saklandı.

### 2026-12-02 — Furkan / Codex: TASK-0027, sabit CSV/XLSX beta adayı

- [x] Sahip: Furkan — 1–10. `2c1a8ef` için dört dal, Quality, 86 Netlify dosyası, 7 rota, kapalı 5 Firebase ucu ve worker doğrulandı. Tarihsel `c3666cf` tam kanıtı 6/6. Worker son CSV değişikliklerinden eski, canlı operasyon envanteri boş.
- [x] Sahip: Furkan — 11–21. Boşluklu CSV, BOM, CRLF, ayraç ve fiziksel kaynak satırları TypeScript hazırlığı, önizleme ve Python kabulünde eşleşti. Gerçek sütun hataları reddediliyor. XLSX kapsamı ve mevcut CSV regresyonları geçti.
- [x] Sahip: Furkan — 23–33. CSV’de görülen çalışma sayfası iddiası altı dilde reddediliyor. Zaman aşımı, model reddi ve 5xx için üç farklı kanal bağlı koşul yerel testte doğrulandı. Bağlı dosyaları yalnız yaşa göre silebilen komut kaldırıldı. Gerçek rapor ve bildirim teslimi canlı kabulde açık.
- [~] Sahip: Furkan — 22. Yeni worker imajında boşluklu CSV ve XLSX kapsamını Cloud Build kabulüyle doğrula.
- [~] Sahip: Furkan — 34–43. Yerel kalite, GitHub Quality, sabit kapalı Netlify ve Firebase adayı, gerçek worker image kabulü ve canlı çağrısız CSV/XLSX hazırlığı.
- [~] Sahip: Furkan — 44–50. Aynı sürümde tek gerçek sentetik rapor, koşula bağlı altı dil, ölçüm, temizleme, rapor inceleme paketi ve gerçek açılış engelleri.

### 2026-12-02 — Furkan / Antigravity: TASK-0026 üretim güvenlik başlıkları, GCP operasyon şablonları, M3-B çoklu belge hazırlık/bütçeleme hattı ve geliştirilmiş çalışma alanı deneyimi

- [x] Sahip: Furkan — A (1–10) Üretim güvenlik başlıkları ve gerçek GCP operasyon şablonları: `netlify.toml` içine `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` ve `/assets/*` değişmez önbellek başlıkları eklendi; `ops/monitoring/{functions-5xx-alert,functions-latency-alert,python-worker-alert}.json`, `ops/storage/lifecycle-delete.example.json` ve `ops/README.md` kurulum rehberi oluşturuldu; `scripts/check-beta-operations.mjs --plan` ve testleri gerçek şablon dosyalarına bağlanarak doğrulandı.
- [x] Sahip: Furkan — B (11–20) M3-B çoklu belge hazırlık ve bayt bütçeli bölüm seçicisi: `functions/src/analysis/document-readiness.ts` & `document-readiness.test.ts` ile PDF/DOCX/PPTX/CSV/XLSX/görsel paketleri için deterministik `assessDocumentReadiness` (tablo/metin/OCR adayı sınıflaması + tek paket bütçe denetimi) ve 6 dil Unicode uyumlu `selectBudgetedChunks` (hedefe göre puanlı, her belgeden dengeli, dışlanan her konumu açıkça sınırlamalara yazan ve `buildAnalysisPacket` ile doğrudan uyumlu) eklendi.
- [x] Sahip: Furkan — C (21–30) Hazırlanan belgeler gezgini, özet dışa aktarma ve canlı kenar çubuğu kotası: `src/features/reports/prepared-summary.ts` + `src/components/prepared-documents.tsx` içine 4 kartlı özet, okuma notu sayacı, kategori filtreleri, belge adı araması, SHA-256 parmak izi ve yerel `.md` indirme / pano kopyalama eklendi; `src/components/layout/app-shell.tsx` kenar çubuğu plan kartına canlı günlük kota ilerleme çubuğu ve yazdırma (`print:hidden`) uyumu eklendi.
- [x] Sahip: Furkan — D (31–40) İlk kullanım hızlı başlangıç, Landing şeffaflığı, Python CSV boş satır ayraç düzeltmesi ve 6 dil: `NewAnalysisPage` içine `Taslağı temizle` ve sıfır dosyada sentetik örnek CSV indirme / örnek rapor başlangıç kartı eklendi; `LandingPage` içine iki canlı örnek kartı ve desteklenen 4 format grubu + Free sınırları özeti eklendi; `python/src/incagen_extract/extract.py` boşluklu ön satırda `;` ayraç tespiti düzeltildi; 24 yeni arayüz metni 6 dile (o tarihteki dil kapsamı) eklendi.
- [~] Sahip: Furkan — E (41–50) Tam yerel kalite kapıları, paketli Git teslimi, GitHub `Quality`, kapalı Netlify + güvenlik başlıkları ve kapalı 5 Firebase ucu canlı doğrulaması.

### 2026-12-02 — Furkan / Antigravity: TASK-0025 canlı kota takibi, kapsam tekrarı, grafik SVG/yazdırma dışa aktarma, inceleme dosyası ve operasyon planı

- [x] Sahip: Furkan — A (1–10) Canlı kota ve çalışma alanı verimliliği: `useDailyQuota` (`Europe/Istanbul` takvim günü, `users/{uid}/quotas/{day}` salt okunur canlı dinleme) `PlanPage` ve `NewAnalysisPage` ekranlarına eklendi; `WorkspaceProvider.reuseSetup` ile `AnalysisPage` (`Bu kapsamla yeni analiz`) ve `HistoryPage` (`Yeni analizde kullan`) üzerinden işletme/hedef tek tıkla yeni taslağa aktarıldı; `NewAnalysisPage` içine `Maliyet ve kârlılık` ve `Operasyon performansı` şablonları eklendi; `HistoryPage` içine formül enjeksiyonu korumalı UTF-8 BOM `.csv` arşiv indirme (`buildHistoryCsv`) ve `/` hızlı arama kısayolu eklendi.
- [x] Sahip: Furkan — B (11–20) Rapor dışa aktarma, sıralanabilir veri tablosu ve çalışma alanı özeti: `ReportChart` + `AdaptiveReport` içine canlı ECharts vektör `SVG indir` eylemi, eksik değerleri sonda tutan `aria-sort` destekli sıralanabilir grafik veri tablosu ve doğrulanmış canlı rapor bölüm geçiş çubuğu (`Metrikler · Özet · Grafikler · Bulgular · Kapsam`) eklendi; `LiveAnalysisReport` ve `ExampleReportHeader` içine `Yazdır / PDF` eylemi ile `src/index.css` `@media print` kuralları eklendi; `SettingsPage` içine canlı `Veri ve kota durumu` kartı eklendi.
- [x] Sahip: Furkan — C (21–30) Beta inceleme dosyası, operasyon kurulum planı ve Python işçisi sertleştirmesi: `scripts/render-beta-review-pack.mjs` (`npm run acceptance:dossier`) ve testleri eklendi; `c3666cf` altı dilli canlı kabul kanıtı için `human-review-dossier.md` üretildi; `scripts/check-beta-operations.mjs --plan` salt okunur parametreli `gcloud` kurulum şablonu ve testleri eklendi; `python/src/incagen_extract/analyze.py` içine kısa/uzun satır (`inconsistent-columns`) ve `NaN`/`Inf` float koruması + pytest regresyonları eklendi.
- [x] Sahip: Furkan — D (31–38) Altı dil tam eşliği (30 yeni metin), başlangıç JS bütçesi (`345.610` / `cloud-preview` `353.644` <= `409.600` gzip bayt), `check:secrets` (`0` bulgu), `npm audit --omit=dev` (kök & `functions/` `0` bulgu), `lint`, `vitest` (`43` dosya, `326/326`), `test:functions` (`18` dosya, `199/199`), `test:scripts` (`123/123`), `test:python` (`54+9`), `test:integration` (`19/19`) ve `browser --tabular` (`14/14`) doğrulandı.
- [x] Sahip: Furkan — E (39–45) `bd3b37d` (`561ebb5`, `20f533c`, `bd3b37d`) 4 dalda eşitlendi; GitHub `Quality` (`46851120769` 4/4 yeşil), kapalı Netlify (`6b0fe9c77867b6919632d5f0` 83 dosya / 7 rota), kapalı 5 Firebase ucu, `--preflight-synthetic` (`ready`) ve `--verify-closed` doğrulandı.

### 2026-12-02 — Furkan / Antigravity: TASK-0024 altı dil anlatı sertleştirmesi, rapor dışa aktarma, çalışma alanı UX/a11y ve kapalı yayın

- [x] Sahip: Furkan — A (1–10) Altı dil anlatı doğrulayıcı ve red izlenebilirliği: İspanyolca/Almanca genel çalışma sayfası kelimeleri yanlış pozitifleri düzeltildi; İspanyolca çevrilmiş sayfa adı (`hoja de trabajo`), İspanyolca/Arapça tamlık iddiaları + İspanyolca olumsuzlama ve İspanyolca/Almanca sıralı grup yer tutucuları kapsandı; reddedilen model çıktılarında ham metin sızdırmadan sabit 13 kodluk `validationReason` enum’u Firestore iş kaydına ve `runs.json`/`acceptance.json` çıktısına bağlandı.
- [x] Sahip: Furkan — B (11–20) Rapor dışa aktarma, kopyalama ve erişilebilir görünüm: `LiveAnalysisReport` + `AdaptiveReport` içinde `.md` indirme, doğrulanmış **Özeti kopyala** (oturum ve pano izin kontrollü) ve `.csv` hesap indirme tek uyumlu eylem çubuğunda birleştirildi; Markdown kapsam bölümüne kaynak, hesaplama/birim, boş satır etkisi ve kayıtlı dil eklendi; `AdaptiveReportProps.onDownloadSource` `AbortSignal` imzası, grafik veri tablosu yatay kaydırma/`<bdi dir="auto">` koruması ve `SourceDialog` sayfa geçişinde kaydırma sıfırlaması tamamlandı.
- [x] Sahip: Furkan — C (21–28) Çalışma alanı erişilebilirlik, filtreleme ve altı dil tutarlılığı: `NewAnalysisPage` ölü `aria-describedby="preparation-help"` bağlantısı ve hedef karakter sayacı erişilebilir adı düzeltildi; `HistoryPage` arşiv özeti kartları `aria-pressed` destekli tek tık durum filtresine ve `<bdi dir="auto">` korumasına kavuşturuldu; `PlanPage` karşılaştırma satırlarındaki dinamik Türkçe sızıntısı (`t("{0} analiz")`, `t("{0} dosya")`, yerel rakamlar) giderildi; `SettingsPage` hesap silme diyaloğunda işlem kilidi ve odak dönüşü eklendi; `PreparedDocuments` `<bdi dir="auto">` hizalandı.
- [x] Sahip: Furkan — D (29–35) Python sayısal doğruluk, altı dil ve yerel kalite kapıları: `python/src/incagen_extract/analyze.py` içinde `-0.0` sıfır normalizasyonu eklendi; 8 yeni arayüz metni altı dil sözlüğüne işlendi; `check:secrets` (399 dosya, 0 bulgu), `lint`, `vitest` (41 dosya, 319/319), `test:functions` (18 dosya, 199/199), `test:scripts` (120/120), `test:python` (53+9), `build` (`341.328` / `cloud-preview` `349.375` <= `409.600` gzip bayt), `test:integration` (19/19) ve masaüstü/mobil `test:local` + `browser --tabular` (14/14) doğrulandı.
- [x] Sahip: Furkan — E (36–45) Git teslimi (`39bce55`, `fd81043`, `24d599c`, `c3666cf`), GitHub Quality (`46837584122` 4/4), kapalı Netlify (`6b0fd2fa1a30ffd86c575bef`) ve 5 Firebase ucu yayını, `--preflight-synthetic` (`ready`), `--verify-closed` ve **`TASK-0023` canlı 6/6 Gemini 3.8 Flash CSV/XLSX kabulü** (`tr`, `en`, `de`, `es`, `ar` tamamı geçti; medyan `24.096 ms`, `892,5` token, `7` hesap temizliği doğrulandı; 6 inceleme taslağı hazırlandı).

### Furkan / Codex — TASK-0023, sabit adayda gerçek sağlayıcı kabulü

- [x] Sahip: Furkan — 1–12. Bütçe alarmı, Billing API çağrısı ve ilişkili onay beta denetiminden ve açık iş listesinden çıkarıldı. Eski karar dosyasındaki bütçe reddi ile Billing 403 birlikte varken kalan koşullar geçtiğinde açılış denetimi hazır dönüyor. Canlı envanter çağrısı başarıyla tamamlandı.
- [x] Sahip: Furkan — 13–23. Üretimdeki `dba5b85` yalıtıldı. Türkçe gerçek Gemini CSV provasında hesap, kaynak/görsel arayüz, Markdown, sıfır ek çağrı, erişim izolasyonu ve temizlik doğrulandı. 52.423 ms ve 881 token ölçüldü.
- [x] Sahip: Furkan — 24–42. `c3666cf` üzerinde İspanyolca yanlış pozitif doğrulama reddi düzeltildikten sonra canlı sentetik smoke (`tr` CSV `17.178 ms`, `855` token) ve altı dilli tam CSV/XLSX kabul (`tr`, `en`, `de`, `es`, `ar` **6/6** geçti; medyan `24.096 ms`, `892,5` token, CSV/XLSX tarayıcı yenileme `0` ek model isteği, `7` geçici hesap temizliği doğrulandı; `acceptance:check --launch` üzerinde `full-run-required` engeli kalktı).
- [x] Sahip: Furkan — 43–50. `c3666cf` üzerinde yerel kalite, GitHub Quality (`46837584122`), kapalı Netlify/Firebase eşliği ve altı dilli kanıt + inceleme taslakları korundu; kalan 4 açılış engeli (`pending-human-review`, `monitoring-unverified`, `retention-unverified`, `launch-decision-missing`) `TASK-0013` altında proje sahibi kararındadır.
- [x] Sahip: Furkan — React Router 7.18.5 ve Functions geçişli `cross-spawn` 7.1.2 kilitlendi. İki üretim denetiminde yüksek ve kritik bulgu kalmadı. Lint, 316 ön yüz, 199 Functions, 119 script, 61 Python, 19 entegrasyon ve 107 Chromium testi geçti. Üç mevcut platform atlaması var.
- [x] Sahip: Furkan — Model doğrulama reddi, dil ve sabit neden koduyla kaydediliyor. Ham yanıt kaydedilmediğini ve neden ayrımını doğrulayan regresyonlar geçti. `c3666cf` üzerinde ES kabulü doğrulandı.

### Furkan / Codex — TASK-0022, davetli beta açılış kanıtı

- [x] Sahip: Furkan — 1–12. `924a17f` dal ve kapalı yayın kanıtı doğrulandı. Canlı envanter faturalama bağlantısı, bütçe HTTP 403, sıfır izleme politikası ve kanalı, TTL/lifecycle yokluğu ve yedi günlük soft delete durumunu gösterdi. Önceki altı dilli koşunun kabul ve ölçüm durumu güncel SHA’dan ayrı tutuldu.
- [x] Sahip: Furkan — 13–26. `acceptance:check --launch` mekanik, insan, canlı eşlik, operasyon envanteri ve proje sahibinin kararını birlikte değerlendirir. Karar proje, SHA ve kabul manifestinin baytlarına bağlı. Eksik, kısmi, bekleyen, reddedilen ve hazır durumlar sınandı.
- [x] Sahip: Furkan — 27–37. `--draft-all` altı vaka için onaysız özel taslak çıkarır. Mevcut kararlar ve düzenlemeler korunur. Eski SHA, hatalı taslak ve ölçümsüz vaka ayrı görünür. Yalıtılmış eski gerçek koşu kopyasında altı taslak doğrulandı.
- [x] Sahip: Furkan — 38–44. Rapor provası Markdown biçimini, kayıtlı dili, hesap/birimi, fiziksel satırları ve XLSX sayfasını sınar. Bu kontrol iki Chromium görünümünde gerçek dosya indirmesiyle çalıştı. Excel prova amacı tarif edilen satır ve grup ortalamalarına eşlendi.
- [x] Sahip: Furkan — 45. Lint, ön yüz/Functions ve script testleri, Python, iki derleme, 19 Firebase entegrasyonu, 107 Chromium testi ve üç mevcut platform atlaması doğrulandı.
- [~] Sahip: Furkan — 46–50. Sır taraması, dal eşliği, GitHub Quality, kapalı yayın kanıtı ve güncel açılış engelleri.
- [!] Sahip: Furkan — Gerçek sağlayıcı kabulü ve davetli açılış TASK-0013 kapsamında. Beklenen karar ve kanıt hata bildirimi teslimi, saklama ve kohort.

### Furkan / Codex — TASK-0021, kesintiden dönüş ve kaynaklı rapor paylaşımı

- [x] Sahip: Furkan — 1–8. Ortak hazırlık süresi ve sınır anı birim testlerinde doğrulandı. Aktif işin tekrar ve silme kuralları, aynı gün ve eski gün kota rezervasyonu Firebase emülatöründe geçti. Eski denemenin terminal yanıtı yalnız işlemi kendisi kaydettiğinde yayınlanır.
- [x] Sahip: Furkan — 9–16. Geçmiş kartı, filtre ve sayaç aynı kurala bağlı. İki süre sınırı açık ekranda snapshot olmadan işlendi. Bekleme ve tekrar metinleri altı dilde. Başarı yalnız kayda bağlı değişmemiş taslağı temizler.
- [x] Sahip: Furkan — 17–24. CSV/XLSX ile aynı kayıttan elle kurtarma, kısmi belge onayı ve ayrı taslak izolasyonu masaüstü/mobil senaryolarında geçti. Eşzamanlı tekrar emülatörde tek kota tüketti.
- [x] Sahip: Furkan — 25–33. Markdown raporu amaç, kapsam, özet, metrik ve yöntem, bulgulara bağlı öneriler, sınırlamalar ve kaynakları içerir. Sıfır ve eksik değer ayrı kalır. CSV/XLSX indirmeleri iki Chromium görünümünde geçti.
- [x] Sahip: Furkan — 34–42. Raporun kayıtlı dili, fiziksel satırlar, XLSX çalışma sayfası, eski CSV kayıt sırası, tekrar etmeyen dayanaklar ve metin kaçışı doğrulandı. Oturum veya rota uyuşmazlığında indirme engellenir. Kaynak doğrulaması başarısızsa kontrollü hata görünür.
- [x] Sahip: Furkan — 43–47. Lint, 316 ön yüz, 198 Functions, 116 script, 52 Python ve 9 rapor testi geçti. İki derleme başarılı. Firebase entegrasyonu 19/19, Chromium 107 başarılı ve üç mevcut platform atlaması. Bağımsız Vite önbellekleri paralel tarayıcı koşularının birbirini etkilemesini engeller.
- [x] Sahip: Furkan — 48–50. `924a17f` üzerinde 398 dosyada sır bulgusu yok. Canlı Netlify 80 dosya ve yedi rota, aynı SHA’da beş Firebase ucu ve kapalı CSV/XLSX sentetik kabul doğrulandı. [Quality](https://github.com/tarik-taskin/Incagen/actions/runs/46458643941)

### Furkan / Codex — TASK-0020, hazırlık takibi ve GitHub kalite kapısı

- [x] Sahip: Furkan — 1–12. `31c7973` mobil CI hatası incelendi. Tek canlı abonelik, önbellek ve metadata ayrımı, gerçek tamamlanma ve terminal durumlar, geç callback, oturum ve taslak koruması bileşen testlerinde doğrulandı.
- [x] Sahip: Furkan — 13–23. Takip, izleme hatası ve rapor gezinmesi ayrıldı. Gerçek `ready: false`, tamamlatma ve taslak davranışı üç senaryoda masaüstü ve mobilde ikişer kez geçti. Metinler altı dilde.
- [x] Sahip: Furkan — 24–35. GitHub yapılandırmasında bağımsız masaüstü, mobil ve çekirdek iş, aynı adlı kalite kapısı, güvenli hata özeti, süre sınırı ve sabit yerel komutlar doğrulandı. Canlı Quality sonucu aşağıdaki teslim maddesinde.
- [x] Sahip: Furkan — 36–42. Aynı SHA’nın doğrulanmış kanıtına salt okunur operasyon gözlemi eklenir. Tarihsel sentetik kanıtta mekanik kabul, bekleyen insan incelemesi ve bütçe 403 ayrı gösterildi. Yanlış SHA bulut okumasından önce reddedilir. Sıfır veya eksik ölçüm taslak özetine alınmaz.
- [x] Sahip: Furkan — 43–50. `f42b01c` yerel kalite, GitHub Quality ve kapalı Netlify/Firebase yayın doğrulamasından geçti. 80 dosya ve yedi rota canlı paketle eşleşti. [Quality koşusu](https://github.com/tarik-taskin/Incagen/actions/runs/46405062189)

### Furkan / Codex — TASK-0019, beta kanıtı ve dayanıklı yayın

- [x] Sahip: Furkan — 1–10. Netlify canlı doğrulamasının bağlantı, gövde, geçici HTTP durumu, hash, yönlendirme ve HTML türü davranışı test edildi. Geçici GET bir kez yinelenir. Hata dosya/rota bağlamıyla görünür.
- [x] Sahip: Furkan — 11–22. Salt okunur beta operasyon aracı ve sayfalama/yetki ayrımı test edildi. Canlıda faturalama etkin, bütçe sorgusu HTTP 403, Monitoring politika/kanal, TTL ve lifecycle sayıları 0. Soft delete yedi gün. [Beta operasyon durumu](docs/BETA-ACCEPTANCE.md#sınırlı-beta-operasyon-durumu-ve-ekip-karar-matrisi)
- [x] Sahip: Furkan — 23–32. Doğrulanmış vaka için özel onaysız karar taslağı, rapor/commit eşliği, çakışma koruması, kabul ölçütleri, ölçüm özeti ve kullanım rehberi doğrulandı.
- [x] Sahip: Furkan — 33–42. Unicode ondalıklar, para ölçeği ve ölçüm sınırı TypeScript/Python regresyonlarıyla sınandı. Kırpma ve eski katalog davranışı, sayım, boş değer ve altı dil korundu. Masaüstünde gerçek CSV, XLSX ve 320 px RTL regresyonları geçti.
- [x] Sahip: Furkan — 43–50. `31c7973` mobil takip hatası TASK-0020'de giderildi. Kapalı yayın ve sentetik hazırlık `f42b01c` üzerinde doğrulandı.

### Furkan / Codex — TASK-0018, tablo ön kontrolü ve insan incelemesi

- [x] Sahip: Furkan — 1–4. CSV ve XLSX örneklerinde kısaltılan hücreler işaretlenir. Daralan UTF-8 bütçesi işaretleri ve kaynak satırlarını korur. Eski kataloglar okunabilir.
- [x] Sahip: Furkan — 5–12. Örnek ölçüm, biçim, gruplama ve parasal hassasiyet uyarıları kaynak konumuyla güncellenir. Boş satır, sayım ve kısaltılmış hücreler sınandı. Masaüstü CSV uyarı/sayım ve çok sayfalı XLSX tarayıcı akışı geçti.
- [x] Sahip: Furkan — 13–18. Örnek uyarısı ve dayanak sayfası kontrolleri altı dilde. Uzak dayanak sayfaları arasında doğrudan geçiş, düğme odağı ve arama etkileşimi bileşen testinde doğrulandı.
- [x] Sahip: Furkan — 19–25. `acceptance:review` insan kararını doğrulanmış koşu, SHA ve rapora bağlar. Yanlış kanıt, eşzamanlı yazım, tamamlanmış karar ve özel veri denetimleri geçti. [İnceleme komutları](docs/TESTING.md)
- [x] Sahip: Furkan — 26–32. `e71b262` için tam kalite kapıları, paket bütçesi, GitHub dal eşliği, Netlify, kapalı Firebase ve çağrısız canlı ön kontrol doğrulandı. [Quality koşusu](https://github.com/tarik-taskin/Incagen/actions/runs/46159843403)

### Furkan / Codex — TASK-0017, beta adayının ürün ve yayın kabulü

- [x] Sahip: Furkan — 1–4. TASK-0014–0016 teslimi devralındı. Eksik Firebase uç kümesi, kısmi geri kapatma özeti ve aynı SHA’da doğrulanmış smoke ön koşulu test edildi. Yanlış smoke girdisi canlı ön kontrolden önce reddediliyor.
- [x] Sahip: Furkan — 5–8. Çevrimdışı kabul sayı, toplam/ortalama, grup, grafik ve fiziksel dayanağı canlı koşunun sentetik cevap anahtarına bağladı. Özeti yeniden hesaplanmış tutarsız kanıt reddediliyor. Eski `6e972d8` altı vakasının mekanik kanıtı okunabiliyor.
- [x] Sahip: Furkan — 9–12. Ağ hatası gerçek kapalı moddan ayrıldı, seçim korunuyor ve geçersiz yenilenme zamanı kota uyarısını gizlemiyor. Ölçüm açıklaması altı dilde Python davranışını anlatıyor.
- [x] Sahip: Furkan — 13–16. Kaynak aramasını klavye veya düğmeyle temizlemek fiziksel dayanak sayfasına dönüyor. Odak geri dönüşü doğrulandı. Python/rapor testleri, kaynak sır taraması ve derleme bütçesi geçti.
- [x] Sahip: Furkan — 17. Firebase emülatöründe 17 entegrasyon testi geçti.
- [x] Sahip: Furkan — 18–22. `05206b5` masaüstü/mobil tarayıcı, iki Git dalı ve Quality, Netlify kapalı paket, kapalı Functions ve sıfır model çağrılı canlı ön kontrol doğrulandı. [Quality koşusu](https://github.com/tarik-taskin/Incagen/actions/runs/46144177857)
- [!] Sahip: Furkan — TASK-0013. Mevcut anahtarla tek sabit Gemini 3.8 Flash bağlantısı ve test hesabı temizliği geçti. Monitoring uyarı politikası ve bildirim kanalı görünmüyor. Gerçek rapor kabulü, insan incelemesi, saklama süresi ve ilk kohort kararı açık.

### 2026-11-28 — Furkan / Antigravity: TASK-0016 üç P1/P2 kapatma, CSV/XLSX akış sertleştirmesi ve tam yerel kabul

- [x] Sahip: Furkan — TASK-0015 inceleme düzeltmeleri (2 P1 + 1 P2): sentetik `full` koşusu ilk hesap/yükleme/model çağrısından önce `--smoke-evidence` / `INCAGEN_SMOKE_EVIDENCE_DIR` üzerinden aynı tam SHA + `synthetic-report` + doğrulanmış temizlik smoke kanıtına bağlandı; `verifySyntheticRelease` dört benzersiz analiz ucu kümesini zorunlu kılıp herhangi bir `checks.*.ok === false` durumunda kesin `failed` + fırlatma garantisi verdi; kısmi geri kapatmada Cloud Run worker okuması başarısız olsa da uçların `rollbackSummary` çıktısı ve `workerStatus: "unreadable"` / `"endpoint-read-failed"` ayrımı ek retry olmadan korundu.
- [x] Sahip: Furkan — A (1–6) Tablo ayarı ve ilk kullanım: boş katalogda erişim bandı gizlenerek başlangıç durumları ayrıldı; `recheckAccess` monoton istek kimliğiyle geciken ilk katalog yanıtı yarışına karşı korundu; ölçüm/gruplama/sayı biçimi/birim doğrulaması `aria-invalid` ve `aria-describedby` ile ilgili alana ve düğmeye bağlandı; katalog yenilemesinde kaybolan tablo/değişen şema sütunları temizlenirken geçerli seçimler korundu; kapsam özeti `truncate` olmadan `<bdi dir="auto">` ve tek sütunlu dar ekran kırılımıyla okunur yapıldı; `sum`/`mean` ve `count` sayı/ayraç açıklaması hizalandı.
- [x] Sahip: Furkan — B (7–11) İş ilerlemesi ve kesintiden dönme: başarısız eski `job.stage` yeniden denemede gizlenip yeni iş gelene kadar `"Analiz isteği gönderiliyor…"` gösterildi; aktif aşama `aria-current="step"` ile işaretlendi; `startAnalysis` ağ kesintisi sonrası tamamlanan işin otomatik tekrar yapmadan okunması doğrulandı; kota ve sağlayıcı bekleme süreleri kullanıcının yerel saat diliminde gösterilip süre dolumunda yalnız düğme açıldı; Geçmiş/detay durum eşliği ve hazırlık özeti erişimi korundu.
- [x] Sahip: Furkan — C (12–16) Rapor, kaynak ve dışa aktarma: doğrulanmış Python/AI ayrımı, sabit rapor dili ve kaynak odak/eksik kaynak/indirme tekilleştirme korumaları doğrulandı; `SourceDialog` içinde `"Tüm kaynak satırları"` açıldığında veya arama temizlendiğinde 1. sayfaya sıfırlamak yerine dayanağın fiziksel sayfasına atlama eklendi.
- [x] Sahip: Furkan — D (17–19) Dar ekran, altı dil, JS bütçesi ve tam yerel test: 320 px TR/AR RTL + açık/koyu tema E2E testi eklendi; dört yeni metin altı dil sözlüğüne işlendi; ilk açılış JS bütçesi (`338.685` / `cloud-preview` `346.714` <= `409.600` gzip bayt) ve tüm yerel kalite kapıları (`check:secrets`, `lint`, `vitest` 294/294, `test:functions` 197/197, `test:scripts` 106/106, `test:python` 51+9, iki build, `test:integration` 17/17, tam `test:local` 107 geçti / 3 atlandı) doğrulandı.
- [!] Sahip: Furkan — D (20) İzlenebilir teslim, yayın ve TASK-0013 kapıları: `gemini.md` içinde `TASK-0016` -> `REVIEW_NEEDED` kaydedildi; `git commit`/`git push`, GitHub `Quality`, kapalı Netlify/Firebase dağıtımları, canlı sentetik smoke/full kabul ve `TASK-0013` operasyon/açılış kararları açık kullanıcı izni bekler.

### 2026-11-28 — Furkan / Antigravity: TASK-0015 geri kapatma yolu, beş uç ön kontrol ve beta açılış hazırlığı

- [x] Sahip: Furkan — A (1–6): TASK-0014 8 dosyalık düzeltme sertleştirildi (yan yana olumsuzlama+tamlık ayrımı, yalnız ölçüm sütununa bağlı performans kuralı + istem eşliği, reddedilen yanıtın emülatör iş akışı/v1 koruması, `closedBackendPlan` CLI SHA testleri).
- [x] Sahip: Furkan — B (7–12): Açık davetli veya kısmi karışık moddan güvenli acil geri kapatma (`--rollback-closed`), kısmi hata durum özeti (`closedEndpoints`/`pendingEndpoints`), `--diagnostic-only` ayrımı ve emülatörde geri kapatma sonrası mevcut v1 rapor/belge hazırlığı koruması doğrulandı.
- [x] Sahip: Furkan — C (13–18): Masrafsız beş uç + worker + Netlify ön kontrolü (`--preflight-synthetic`), ayrıştırılmış uyuşmazlık özeti, ücretli moda örtük geçiş koruması, `1 + 6 = 7 <= 12` sentetik kota planı ve günlük temizlik sınırı doğrulandı.
- [x] Sahip: Furkan — D–E (19–30): Eski `6e972d8` kanıt ayrımı, üç bağımsız kabul kapısı (`gates.mechanical`, `gates.humanReview`, `gates.operations`), davet iptalinde diğer claim koruması + önceden verilmiş belirteç/anında kapatma sınırı ve [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) operasyon/uyarı/saklama planı doğrulandı.
- [!] Sahip: Furkan — F (31–36): Yerel kalite kapıları (`check:secrets`, `lint`, `vitest`, `test:functions`, `test:scripts`, `test:python`, iki build, `test:integration`, `browser --tabular`) geçti; commit/push, kapalı Netlify/Firebase dağıtımları, canlı sentetik smoke/full kabul ve TASK-0013 bulut operasyon onayları kullanıcı yetkisi/kararı bekler.

### 2026-11-27 — Furkan / Antigravity: TASK-0014 rapor kanıt bağı, davetli beta doğrulayıcı ve yayın adayı

- [x] Sahip: Furkan — A (1–6): Altı dilli `6e972d8` canlı rapor JSON’larını ve Claude incelemesini fiziksel kaynak satırlarıyla doğrula; doğrulanan anlam kaymalarına başarısız regresyon testleri ekle.
- [x] Sahip: Furkan — B (7–16): Model istemini ve sunucu doğrulamasını ölçüme bağla (EN performans çıkarımı, AR grup kimlikleri `Cloud`/`Consulting`/`A`/`B`, `Services` sayfa adı, rakam/RTL/noktalama etiketleri, ES/XLSX satır ağırlıklı ortalama, CSV tutarları, v1 kayıt bütünlüğü).
- [x] Sahip: Furkan — C (17–24): `codex/invite-beta-readiness` açık/kapalı doğrulayıcı diff’ini entegre et; CSV/XLSX emülatör E2E, farklı arayüz/rapor dili + RTL, oturumsuz/davetsiz/davetli erişim, geri kapatma ve kota/tekrar testlerini doğrula.
- [x] Sahip: Furkan — D (25–30): Kapalı/davetli aday kanıtını, geri kapatma adımlarını, bütçe/izleme/saklama durumunu, `acceptance:check`/`usage:summarize` çıktılarını ve yeni aday SHA–eski kanıt ilişkisini [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) içinde hizala.
- [~] Sahip: Furkan — E (31–36): Tam yerel kalite kapıları (`lint`, `test:run`, `test:functions`, `test:scripts`, `test:python`, `build`, `build:functions`, `test:integration`, `test:local` / `tabular-analysis`, `check:secrets`) geçti; GitHub `Quality`, kapalı Netlify `cloud-preview` yayını, `verify:release` ve `gemini.md` (`REVIEW_NEEDED`) devir kanıtı bu paketin yayın adımında tutulur. Yeni aday SHA için canlı Gemini kabulü, altı dilli insan incelemesi ve kapalı backend yayını `TASK-0013` altında açıktır.
- [x] Sahip: Furkan — 28 Kasım Codex incelemesi (3 P1): geçerli önceki dil kapsamı kabulü ve benzer etiket ayrımı, kullanıcı amacından bağımsız kanıt sınırı + tek grup + genel sayfa adı koruması, `backend:check -- --live --expected-commit <tam-SHA>` kesin SHA doğrulaması ve `checkGemini --diagnostic-only` rehber eşliği (yerel doğrulama geçti; commit/push/yayın kullanıcı onayına bağlı).

### 2026-11-27 — Furkan / Codex: kapalı üretimde kaynaklı kullanıcı raporu provası

- [x] Sahip: Furkan — 1. Geliştirici callable girişine yalnız iç kabul kapsamındaki rapor provası seçeneğini ekle.
- [x] Sahip: Furkan — 2. Normal geliştirici claim’iyle rapor provası başlamasın.
- [x] Sahip: Furkan — 3. Geçici kabul kapsamını tek analiz UUID’si, dosya SHA’sı, dil, biçim ve süreye bağla.
- [x] Sahip: Furkan — 4. Geçerli ve süresi dolmuş grant’leri sabit şemayla ayır.
- [x] Sahip: Furkan — 5. Farklı kullanıcı veya analiz kimliğiyle çalışmayı reddet.
- [x] Sahip: Furkan — 6. CSV ve Excel için kabul başlığını, hedefini, kaynak adını ve açık tablo seçimini sunucuda sabitle.
- [x] Sahip: Furkan — 7. Prova hesabında bir dosyalık hazırlanmış sentetik kaynak şartını uygula.
- [x] Sahip: Furkan — 8. Kapalı genel kullanıcı kapısını ve mevcut beta davetini koru.
- [x] Sahip: Furkan — 9. Sentetik deneme için mevcut üretim analiz hesabı, kaynak okuma, Gemini ve kaydetme hattını kullan.
- [x] Sahip: Furkan — 10. Prova rezervasyonunu mevcut kullanıcı ve proje bütçesine dahil et.
- [x] Sahip: Furkan — 11. Başarısız aynı prova için ikinci ücretli denemeyi atomik olarak engelle.
- [x] Sahip: Furkan — 12. Geçerli çalışan veya tamamlanmış provayı aynı kapsamda tekrar kullan.
- [x] Sahip: Furkan — 13. Prova geçerlilik süresini rezervasyon transaction’ında tekrar denetle.
- [x] Sahip: Furkan — 14. CSV’nin gerçek hesap, grup ve fiziksel kaynak sonuçlarını modele gitmeden eşleştir.
- [x] Sahip: Furkan — 15. Excel’de seçilen sayfanın satır ağırlıklı ortalamasını ve gruplarını doğrula.
- [x] Sahip: Furkan — 16. Modele giden hedef ve tablo özetini sabit sentetik kapsam içinde tut.
- [x] Sahip: Furkan — 17. Kabul aracında yeni prova yolunu açık opt-in ile seç; eski kapalı ve davetli yolları koru.
- [x] Sahip: Furkan — 18. Sentetik hesap ve provaya ait tek analiz kaydı doğrulanmadan geçici claim üretme.
- [x] Sahip: Furkan — 19. Sentetik grant için yalnız bilinen yönetim çağrılarını ve UID’yi kullan.
- [~] Sahip: Furkan — 20. Geçici claim yenilendikten sonra üretim kullanıcı kapısının hâlâ kapalı olduğunu doğrula.
- [x] Sahip: Furkan — 21. Gerçek yükleme, hazırlık ve kaynak satırı eşliğini vaka başına doğrula.
- [x] Sahip: Furkan — 22. Kaydedilen sonucu ortak rapor okuma ucundan doğrula.
- [x] Sahip: Furkan — 23. Saklanan rapora aynı kapsamla dönmenin yeni model çağrısı doğurmadığını kanıtla.
- [x] Sahip: Furkan — 24. Başka sentetik hesabın sonuç okumasının reddedildiğini doğrula.
- [~] Sahip: Furkan — 25. Kapalı üretim arayüzünde kaydedilen raporu aç, yenile ve kaynağı denetle.
- [x] Sahip: Furkan — 26. Vaka başına ölçümlü kaynak ve rapor kanıtını mevcut kabul formatına bağla.
- [~] Sahip: Furkan — 27. Geçici hesap, claim, Firestore ve Storage temizliğini birlikte doğrula.
- [x] Sahip: Furkan — 28. Yetki, süre, kaynak bağı ve tek rezervasyon için olumsuz regresyonları çalıştır.
- [~] Sahip: Furkan — 29. Türkçe tek CSV gerçek uçtan uca prova koşusunu tamamla.
- [~] Sahip: Furkan — 30. Altı dilde CSV/XLSX gerçek mekanik kalite ve kullanım kanıtını al.
- [~] Sahip: Furkan — 31. İnsan incelemesini bekleyen karar olarak kaydet ve açık genel yayını engelle.
- [~] Sahip: Furkan — 32. Aynı SHA’da GitHub Quality, Firebase ve Netlify kapalı yayın eşliğini doğrula.

### 2026-11-27 — Furkan / Codex: canlı sentetik tablo kabulü ve çalışma sınırları

- [x] Sahip: Furkan — 1. Yeni Secret Manager sürümüyle gerçek 3.8 Flash bağlantısını doğrula ve geçici hesabı temizle. 27 Kasım’da callable 21.717 ms içinde beklenen sabit JSON’u döndürdü. Temizlik doğrulandı.
- [x] Sahip: Furkan — 2. Geliştirici callable'ına yalnız sabit CSV veya XLSX seçen, diğer teşhis modlarıyla birleşmeyen giriş ekle.
- [x] Sahip: Furkan — 3. Sabit CSV ile ondalık, negatif değer ve fiziksel kaynak satırı hesabını sına.
- [x] Sahip: Furkan — 4. İki sayfalı sabit Excel'de seçilen sayfayı ve satır ağırlıklı ortalamayı sına.
- [x] Sahip: Furkan — 5. İşçi dosya kimliği, SHA, seçim ve grup sonuçlarını bağımsız beklenenlerle eşleştir.
- [x] Sahip: Furkan — 6. Fiziksel kaynak satırı yanlışsa modele gitmeden sentetik vakayı reddet.
- [x] Sahip: Furkan — 7. Aynı gerçek Gemini yorum adaptörünü kullan ve doğrulanmış rapor sözleşmesini uygula.
- [x] Sahip: Furkan — 8. Sentetik çağrı sonucunu yalnız ölçümlü ve izinli JSON kanıtına indir.
- [x] Sahip: Furkan — 9. Yeni teşhis biçimini CLI'da tek istekle ve açık biçim seçimiyle çalıştır.
- [x] Sahip: Furkan — 10. CLI eksik, uyuşmayan veya sıfır ölçümlü sentetik cevabı kabul etmesin.
- [x] Sahip: Furkan — 11. Sağlayıcı kimlik/yetki reddini kapasite ve genel servis hatasından ayır.
- [x] Sahip: Furkan — 12. Sağlayıcı hatasında filtrelenmiş sınıflamayı doğrula ve ham istisna dışarı çıkmasın.
- [x] Sahip: Furkan — 13. Python süresine kimlik alma ve gövdeyi okuma aşamasını dahil et.
- [x] Sahip: Furkan — 14. Kaynak işinde sabit yayın süresinden kalan bütçeyi worker ve Gemini çağrılarına uygula.
- [x] Sahip: Furkan — 15. Kaynak okumayı baştaki Storage nesil bilgisine ve gerçek okuma boyutuna bağla.
- [x] Sahip: Furkan — 16. Hatalı analiz işletim kaydına güvenli aşama, süre ve sonuç kodu ekle.
- [x] Sahip: Furkan — 17. Yeni teşhis revizyonunun özel worker ve kapalı backend ile eşliğini yayın metadata'sından doğrula.
- [x] Sahip: Furkan — 18. Değişikliği model taklidi, gerçek Python, Firebase emülatörü ve mevcut tarayıcı yollarıyla regresyona al.
- [x] Sahip: Furkan — 19. GitHub Quality ve Netlify eşliğini aynı SHA üzerinde doğrula.
- [x] Sahip: Furkan — 20. Kapalı üretimde canlı sentetik tablo hattını ve temizliği doğrula. Tam kullanıcı/altı dil kabulünü ayrı tut.
- [x] Sahip: Furkan — 21. Yerel kalite koşusunda doğrulanmış alternatif port bloğu seç.
- [x] Sahip: Furkan — 22. Firebase test konfigürasyonunu yalnız o koşuya ait geçici dosyada hazırla.
- [x] Sahip: Furkan — 23. Varsayılan Firebase ve Vite portlarıyla mevcut geliştirme akışını koru.
- [x] Sahip: Furkan — 24. Firebase Hub ve günlük emülatörünü seçilen porta taşı.
- [x] Sahip: Furkan — 25. Auth, Firestore, Storage ve Functions entegrasyon istemcilerini aynı port bloğuna bağla.
- [x] Sahip: Furkan — 26. Demo tarayıcının Firebase servis adreslerini test koşusuyla eşleştir.
- [x] Sahip: Furkan — 27. Playwright web sunucusunu seçilen portta kesin olarak bağla.
- [x] Sahip: Furkan — 28. Ağ yakalama ve Firestore yaşam döngüsü senaryolarını seçilen portlarla çalıştır.
- [x] Sahip: Furkan — 29. Alternatif portları yalnız demo modunda kullan ve geçersiz girişte dur.
- [x] Sahip: Furkan — 30. Koşuya ait geçici konfigürasyonu başarı ve hata sonrasında kaldır.
- [x] Sahip: Furkan — 31. Meşgul varsayılan portlara dokunmadan entegrasyon ve masaüstü/mobil koşularını doğrula.
- [x] Sahip: Furkan — 32. Alternatif port komutunu ve beklenen erişim sınırını test rehberine ekle.

32 işin canlı kanıtı `f76962e` üzerinde geçti. CSV 31 EUR ve Excel 40 EUR doğru kaynak satırlarına bağlandı. [GitHub Quality](https://github.com/tarik-taskin/Incagen/actions/runs/46024687702) ve Netlify yayın eşliği doğrulandı.

Ödeme/domain dışındaki ilk beta kapsamı, çıkış kanıtları ve sonraki işler [beta kabul planında](docs/BETA-ACCEPTANCE.md) ayrılmıştır.

### 2026-11-27 — Furkan / Codex: beta kapasitesi, hata kanıtı ve kaynak erişimi

- [x] Sahip: Furkan — 1. İlk beta için proje analiz bütçesini günde 12 denemeyle sınırla.
- [x] Sahip: Furkan — 2. Proje sayacını Pasifik, kişisel sayacı İstanbul takviminde tut.
- [x] Sahip: Furkan — 3. Geçişte iki takvim günündeki eski proje kullanımını say.
- [x] Sahip: Furkan — 4. Eşzamanlı son rezervasyon ve bozuk sayaçta bütçe sınırını koru.
- [x] Sahip: Furkan — 5. Sağlayıcı hız veya kapasite hatasını proje genelindeki kısa beklemeye bağla.
- [x] Sahip: Furkan — 6. Farklı hesapların bekleme sırasında iş veya kota tüketmesini engelle.
- [x] Sahip: Furkan — 7. Eski başarısız yanıtın geçerli denemeyi veya daha uzun beklemeyi ezmesini engelle.
- [x] Sahip: Furkan — 8. Tamamlanan raporları ve süresi dolan bekleme sonrası manuel başlatmayı koru.
- [x] Sahip: Furkan — 9. Kullanıcı kotası, proje bütçesi ve kayıt deneme sınırını ayrı kodlarla döndür.
- [x] Sahip: Furkan — 10. Kota hatalarını altı dilde kullanıcının atabileceği adımlarla açıkla.
- [x] Sahip: Furkan — 11. Kota reddinden sonra yeniden tıklamanın aynı reddi döngüye sokmasını önle.
- [x] Sahip: Furkan — 12. Analiz sürerken ve erişim yenilenirken çelişkili hazır mesajını kaldır.
- [x] Sahip: Furkan — 13. Rapor indirmesinde render edilen hesap ile gerçek Firebase oturumunu ağdan önce eşleştir.
- [x] Sahip: Furkan — 14. İndirilecek dosyanın kimliğini ve hash’ini mevcut rapor kaynağıyla bağla.
- [x] Sahip: Furkan — 15. İndirme dosya adını doğrulanmış rapor kaynağından al.
- [x] Sahip: Furkan — 16. Eski oturum ve kopan kaynak bağında Storage isteği oluşmadığını regresyonla doğrula.
- [x] Sahip: Furkan — 17. Hatalı Python veya model aşamasının gerçek süresini iş kaydında koru.
- [x] Sahip: Furkan — 18. Geçersiz model yanıtında sağlayıcının ölçtüğü geçerli token kullanımını kaybetme.
- [x] Sahip: Furkan — 19. Model çağrısı yapılmadığında model süresi ve istem baytı kaydetme.
- [~] Sahip: Furkan — 20. Başarısız sentetik kabul özetine ölçüm ekle ve GitHub/Netlify ile kapalı Firebase paketini doğrula.

Emülatör ve hedefli regresyon doğrulandı. Son sürümün GitHub, Netlify ve Firebase yayın kanıtı TASK-0010 devir kaydında tutulur. [Beta kabulü](docs/BETA-ACCEPTANCE.md).

### 2026-11-27 — Furkan / Codex: beta iş kabulü ve servis sınırları

- [x] Sahip: Furkan — 1. Teşhis gününü Gemini kota takvimiyle eşleştir.
- [x] Sahip: Furkan — 2. Eski UTC sayacı geçiş sırasında ikinci bir günlük hak açmadan taşı.
- [x] Sahip: Furkan — 3. Sınırlı geliştirici teşhisi için proje genelinde günlük istek bütçesini düşür.
- [x] Sahip: Furkan — 4. Yeni sentetik hesaplar arasında proje genelinde bir dakikalık teşhis aralığını atomik uygula.
- [x] Sahip: Furkan — 5. Gemini 429 hız sınırını 503 kapasite ve 504 zaman aşımından ayır.
- [x] Sahip: Furkan — 6. Hız sınırı sonucunu geliştirici teşhisinden güvenli CLI kanıtına taşı.
- [x] Sahip: Furkan — 7. Analiz işinde sağlayıcı hız sınırı için ayrı kod ve sunucu bekleme süresi kullan.
- [x] Sahip: Furkan — 8. Hız sınırını altı dilde anlaşılır göster ve kayıt dinleyicisi gecikse de sunucu beklemesini uygula.
- [x] Sahip: Furkan — 9. Yeni ücretli işten önce hazırlanmış tablonun sayfa ve sütun geçerliliğini doğrula.
- [x] Sahip: Furkan — 10. Kapsam ön kontrolünü rezervasyonda aynı hazırlık sürümüne bağla.
- [x] Sahip: Furkan — 11. Tamamlanan veya çalışan aynı kapsamı hazırlık artefaktına tekrar erişmeden kullan.
- [x] Sahip: Furkan — 12. Geçersiz kapsam ve değişen hazırlığın kota ve iş bırakmadığını emülatörde doğrula.
- [x] Sahip: Furkan — 13. Yerel Python çıktı bütçesi aşıldığında kontrollü kapsam hatası üret.
- [x] Sahip: Furkan — 14. Yerel Python süre aşımını hatalı belge sonucundan ayır.
- [x] Sahip: Furkan — 15. Özel Cloud Run çağrısında ağ süre aşımını yapılandırma hatasından ayır.
- [x] Sahip: Furkan — 16. İşçi isteğinin yönlendirme izlemesini engelle ve boyut aşımını aynı hata ailesine bağla.
- [x] Sahip: Furkan — 17. Rapor yazma ve okuma için tek işlenmiş artefakt boyut sözleşmesi kullan.
- [x] Sahip: Furkan — 18. Rapor bütçesine sığmayacak kaynağı Gemini çağrısından önce reddet.
- [x] Sahip: Furkan — 19. Yazılacak gzip ve gerçek indirilen baytları aynı sınırda doğrula.
- [x] Sahip: Furkan — 20. Eski v1 raporlarını ve çok baytlı sınırları doğrula, kapalı paketin yayın kanıtını kaydet (`9f63f8b`).

Yerel kabul ve Firebase entegrasyonu geçti. Son canlı GitHub/Netlify ile kapalı Firebase kanıtı TASK-0009 devir kaydında tamamlanır. [Analiz sözleşmesi](docs/TABULAR-ANALYSIS.md).

### 2026-11-27 — Furkan / Codex: model veri sınırı ve tablo ön kontrolü

- [x] Sahip: Furkan — 1. Gemini tablo isteminden ham hücreleri ve kaynak satırlarının içeriğini çıkar.
- [x] Sahip: Furkan — 2. Dosya adı, kullanıcı çalışma kimliği, kaynak özeti ve dayanak konumlarını sunucu tarafında tut.
- [x] Sahip: Furkan — 3. Altı rapor dili için modele açık dil adı ve seçili ölçüm kapsamı ver.
- [x] Sahip: Furkan — 4. Modele gönderilen JSON’un UTF-8 boyutunu ölç ve kaydet.
- [x] Sahip: Furkan — 5. Yanıt şemasını doğrulanmış metrik kimlikleriyle ve en fazla üç model bulgusuyla sınırla.
- [x] Sahip: Furkan — 6. Davetli checkOnly isteğinde hazırlanan kaynakta gerçek sayfayı ve sütunları doğrula.
- [x] Sahip: Furkan — 7. Eksik sayfa, geçersiz sütun ve okunamayan kaynak için güvenli, ayrıştırılabilir ön kontrol sonucu döndür.
- [x] Sahip: Furkan — 8. Geçersiz ve yetkisiz ön kontrollerde Python, Gemini, iş ve kota oluşmadığını entegrasyonda doğrula.
- [x] Sahip: Furkan — 9. Ham tablo büyük olsa bile kısa model isteminden kaynaklı rapor üretildiğini regresyonla doğrula.
- [x] Sahip: Furkan — 10. Model veri sınırını belgele, GitHub/Netlify paketini ve kapalı Firebase yayınını doğrula (`84846a2`).

Yerel veri sınırı ve ön kontrol testleri geçti. Bu paketin kesin SHA’sı ve GitHub, Netlify ve kapalı Firebase yayın kanıtları TASK-0008 devir kaydında takip edilir. [Tablo analizi sözleşmesi](docs/TABULAR-ANALYSIS.md).

### 2026-11-26 — Furkan / Codex: beta erişim ve kabul kanıtı

- [x] Sahip: Furkan — 1. Kapalı canlı Functions ve worker sürümünü sağlayıcı denemesi öncesinde doğrula.
- [x] Sahip: Furkan — 2. Canlı Gemini 3.8 Flash yanıtı ve süreyi doğrula. 27 Kasım’da yeni Secret Manager sürümüyle Standard `generateContent` sabit JSON’u 21.717 ms içinde döndürdü. Geçici kaynak ve claim temizliği doğrulandı. [Teşhis kaydı](docs/GEMINI.md).
- [x] Sahip: Furkan — 3. Teşhis hesabı, geçici claim ve kaynak günlüğü temizliğini doğrula.
- [x] Sahip: Furkan — 4. Bulut bütçe, alarm ve saklama durumunu salt okunur veriyle yeniden değerlendir.
- [x] Sahip: Furkan — 5. Canlı kabulün oluşturduğu e-posta ile sentetik davet doğrulayıcısının sözleşmesini birleştir.
- [x] Sahip: Furkan — 6. Sentetik davet öncesinde Auth kimliği, hesap durumu ve önceki claim’leri doğrulamayı koru.
- [x] Sahip: Furkan — 7. Canlı kabul ortamında emülatör ve güvenli olmayan önizleme URL’lerini reddet.
- [x] Sahip: Furkan — 8. Canlı model koşusunun ön kontrolünü ve yerel sentetik bağlam regresyonunu doğrula.
- [x] Sahip: Furkan — 9. Kapalı kabulde aynı sentetik hesapla CSV ve çok sayfalı XLSX hazırlığını denetle.
- [x] Sahip: Furkan — 10. Seçili sayfa, sütunlar ve örneklerin fiziksel kaynak satırlarını doğrula.
- [x] Sahip: Furkan — 11. Her iki formatta checkOnly reddini, iş rezervasyonu olmamasını ve kapsamlı sentetik temizliği doğrula.
- [x] Sahip: Furkan — 12. Kapalı koşunun makine kanıtına doğrulanmış vaka sayısı, format ve güvenli durumları bağla.
- [x] Sahip: Furkan — 13. Çevrimdışı rapor dayanaklarını canlı koşuda sabit örneğe bağlanan kaynak SHA’sı, sayfa ve fiziksel satırlarla eşleştir.
- [x] Sahip: Furkan — 14. Rapor kabulünde ölçüm durumunu dosya ve vaka kimliğine bağla.
- [x] Sahip: Furkan — 15. Kanıt dosyalarına boyut sınırı ve geçerli UTF-8 kontrolü uygula.
- [x] Sahip: Furkan — 16. Önceki kanıt sürümlerini ve bekleyen insan kararlarını güvenli biçimde okunabilir tut.
- [x] Sahip: Furkan — 17. Kullanım özetinin fiyat tarifesinde gerçek takvim tarihini doğrula.
- [x] Sahip: Furkan — 18. Geçersiz CLI argümanlarının eksik veya yanıltıcı kullanım özeti üretmesini engelle.
- [x] Sahip: Furkan — 19. CSV/XLSX ve dil bazlı eksik ölçüm nedenlerini beta denetiminde görünür kıl.
- [x] Sahip: Furkan — 20. Canlı kapalı kabulü yeni sürümde çalıştır ve kanıt dosyasını çevrimdışı yeniden doğrula.
- [x] Sahip: Furkan — 21. Kalite kapıları ile aynı GitHub ve Netlify üretim paketini doğrula (`582fcb3`).
- [x] Sahip: Furkan — 22. Kapanan operasyon kanıtını, model kalite kabulünü ve ekip kararlarını yol haritasında güncelle.

Canlı kapalı kabul, CSV ve iki sayfalı XLSX için `5346048` üzerinde geçti. İki hazırlık tarayıcıda açıldı, sıfır ücretli iş ve sıfır model çağrısı kaydedildi. Son GitHub/Netlify yayın kanıtı TASK-0007 devir kaydında sonuçlandırılır. [Operasyon durumu](docs/BETA-ACCEPTANCE.md#sınırlı-beta-operasyon-durumu-ve-ekip-karar-matrisi).

### 2026-11-26 — Furkan / Codex: kapalı backend yayını ve analiz iş güvenilirliği

- [x] Sahip: Furkan — 1. Temiz Git revizyonuna bağlı, sır yazdırmayan kapalı backend yayın planı oluştur.
- [x] Sahip: Furkan — 2. Canlı Functions kapısını, runtime ortamında doğrudan Gemini anahtarı olmadığını ve worker adresini doğrula.
- [x] Sahip: Furkan — 3. Cloud Run çalışma kimliği, digest, kaynak sınırları ve hazır revizyonu doğrula.
- [x] Sahip: Furkan — 4. Worker servis ve proje IAM durumunu salt okunur denetle, eksik kanıtı kabul etme.
- [x] Sahip: Furkan — 5. Cloud Run yenilemesini mevcut kaynaklara ve açık komut kapsamına sınırla.
- [x] Sahip: Furkan — 6. Python build arşivini temiz Git ağacındaki izinli kaynaklardan tekrarlanabilir üret.
- [x] Sahip: Furkan — 7. Cloud Build çıktısını arşiv kaynağı, build kimliği ve image digest ile bağla.
- [x] Sahip: Furkan — 8. Yenilemede IAM, servis hesabı ve yerel ortam dosyası değişikliğini engelle.
- [x] Sahip: Furkan — 9. Cloud Build Linux kabulüne gerçek CSV ondalık toplamı ve fiziksel satır kontrolleri ekle.
- [x] Sahip: Furkan — 10. Aynı Linux imajında seçili Excel sayfası ve doğrulanmış hesap için sentetik kontrol ekle.
- [x] Sahip: Furkan — 11. Cloud Run yenilemesinde önceki revizyonu ve yeni trafik hedefini kaydet.
- [x] Sahip: Furkan — 12. Worker güncellemesi için önceki digest ve revizyonla geri dönüş yolunu tanımla.
- [x] Sahip: Furkan — 13. Süresi dolan analiz denemesinin sonraki aşamaya geçmesini veya sonucu kaydetmesini engelle.
- [x] Sahip: Furkan — 14. Eski ve yeni analiz denemelerini aynı lease kuralıyla ayır.
- [x] Sahip: Furkan — 15. Geç gelen sonucun özgün hatasını, geçici artefakt temizliği hatasıyla ezme.
- [x] Sahip: Furkan — 16. Lease, deneme değişimi ve artefakt temizliği davranışını regresyonlarla doğrula.
- [x] Sahip: Furkan — 17. Emülatörde kapalı analiz ve mevcut belge hazırlığını son paketle doğrula.
- [x] Sahip: Furkan — 18. Güncel özel Python işçisini kontrollü Cloud Build ve Cloud Run hattından geçir.
- [x] Sahip: Furkan — 19. Güncel tablo Functions uçlarını analiz kapalıyken dar kapsamda dağıt.
- [x] Sahip: Furkan — 20. Canlı sentetik hazırlık, kapalı analiz ve kaynak temizliğini doğrula.
- [x] Sahip: Furkan — 21. Yerel kalite kapılarını ve sır taramasını son paket üzerinde tamamla.
- [x] Sahip: Furkan — 22. GitHub Quality sonucuyla main ve furkan için aynı commit’i doğrula.
- [x] Sahip: Furkan — 23. Aynı kapalı analiz paketini Netlify’a yükle ve canlı dosya eşliğini doğrula.
- [x] Sahip: Furkan — 24. Canlı backend, sağlayıcı kabulü ve operasyon kararları için ayrı kanıt yolunu belgeye bağla.

Dağıtım kapsamı ve geri dönüş adımları [geliştirme rehberinde](docs/DEVELOPMENT.md#kapalı-analiz-backend-yayını). 18–23 numaralı canlı uygulama ve yayın kanıtları TASK-0006 devir kaydında doğrulandı.

### 2026-11-25 — Furkan / Codex: kaynaklı metrik CSV dışa aktarımı

- [x] Sahip: Furkan — 1. Doğrulanmış rapor metriklerini tek satır/tek metrik sözleşmesiyle CSV’ye aktar.
- [x] Sahip: Furkan — 2. UTF-8, satır sonu, tırnak ve ayraç karakterlerinin taşınmasını doğrula.
- [x] Sahip: Furkan — 3. Metin alanlarının hesap tablosunda formül olarak değerlendirilmesini engelle.
- [x] Sahip: Furkan — 4. Metriğin dosya, sayfa ve özgün satır kanıtını mevcut kaynak doğrulamasına bağla.
- [x] Sahip: Furkan — 5. Eksik değeri sıfıra çevirmeden durum ve açıklamasını, geçerli değeri yerelleştirmeden dışa aktar.
- [x] Sahip: Furkan — 6. Tamamlanmış gerçek raporda yalnız etkin sahibi için CSV indirme eylemi sun.
- [x] Sahip: Furkan — 7. Müşteri deneyimi örneğinde ham yorum indirmesine ek olarak hesap CSV’sini göster.
- [x] Sahip: Furkan — 8. İki rapor görünümünde eylemi ve güvenli indirme hatasını altı dilde erişilebilir sun.
- [x] Sahip: Furkan — 9. Özgün kaynak ve metrik indirmesinde tarayıcı dosya URL’sini ortak yardımcıyla temizle.
- [x] Sahip: Furkan — 10. Gerçek dosyanın içeriğini masaüstü/mobil tarayıcıda ve rapor regresyonlarında doğrula.
- [x] Sahip: Furkan — 11. CSV kapsamını, dışa aktarım sözleşmesini ve yayın doğrulamasını belgeye bağla.

CSV sözleşmesi ve test kapsamı [test rehberinde](docs/TESTING.md#rapor-metriklerini-csv-olarak-indirme). İzole emülatörle masaüstü CSV sonucu, mobil XLSX sonucu ve herkese açık müşteri deneyimi örneğinin gerçek indirme içerikleri doğrulandı. GitHub ve Netlify kanıtı TASK-0005 devir kaydında tutulur.

### 2026-11-25 — Furkan / Codex: davetli beta ve çağrısız canlı ön kontrol

- [x] Sahip: Furkan — 1. Genel kapatma bayrağı ile davetli hesap claim’ini sunucuda birlikte zorunlu tut.
- [x] Sahip: Furkan — 2. İzole demo akışını koru ve gerçek projedeki emülatör bayrağı sızıntısını reddet.
- [x] Sahip: Furkan — 3. Davet reddini ücretli rezervasyon, kota ve model sınırından önce uygula.
- [x] Sahip: Furkan — 4. Tablo kataloğunda yetkili hesaba başlangıç durumunu dön ve yanıt bütçesine dahil et.
- [x] Sahip: Furkan — 5. Kapalı ve davetsiz hesaplara altı dilde ayrı erişim durumu göster.
- [x] Sahip: Furkan — 6. Erişim yanıtı eksik/eski olduğunda yeni analizi engelle, hazırlanan tabloyu göster.
- [x] Sahip: Furkan — 7. Başlatma anındaki erişim değişikliğini yakala ve tekrar ücretli isteği durdur.
- [x] Sahip: Furkan — 8. Erişim kontrolünü, alınmış sonuçları okuma ve yeniden açma akışından bağımsız tut.
- [x] Sahip: Furkan — 9. Analiz callable’ına yalnızca başlangıç şartlarını okuyan kontrol ekle.
- [x] Sahip: Furkan — 10. Kapalı canlı kabulü yanlış yapılandırmada bile çağrı başlatamayacak kontrole geçir.
- [x] Sahip: Furkan — 11. Gerçek smoke/tam kabulden önce kapı ve kapsamın doğrulanmasını zorunlu tut.
- [x] Sahip: Furkan — 12. Davetli kabul için claim’i yalnız koşuda oluşturulmuş ve doğrulanmış sentetik hesaba ver.
- [x] Sahip: Furkan — 13. Sentetik hesap claim yenilemesini ve hata halinde temizliği mevcut günlüğe bağla.
- [x] Sahip: Furkan — 14. Sunucu kapısı, kabul modu ve claim işlemlerini çağrısız regresyon testleriyle doğrula.
- [x] Sahip: Furkan — 15. Yerel entegrasyonda davetsiz istek ve davetli ön kontrolün iş/kota/dosya oluşturmadığını doğrula.
- [x] Sahip: Furkan — 16. Beta işletim adımlarını, kapatma yolunu ve yayın kabul ölçütlerini güncelle.

Davet ve canlı ön kontrol adımları [analiz rehberinde](docs/TABULAR-ANALYSIS.md#yayın-kapısı-ve-canlı-kabul). Davetsiz istek ve davetli ön kontrol emülatörde yeni iş, kota, model çağrısı veya sonuç dosyası üretmedi. GitHub ve Netlify sürüm kanıtı TASK-0004 devir kaydında tutulur. Canlı Firebase/Cloud Run dağıtımı, gerçek sağlayıcı ve kohort onayı açık.

### 2026-11-25 — Furkan / Codex: beta kanıtı ve insan incelemesi

- [x] Sahip: Furkan — 1. Bozuk veya eksik kanıt JSON’u için kontrollü doğrulama sonucu döndür.
- [x] Sahip: Furkan — 2. Kanıt biçimini ve koşu moduna göre zorunlu dosyaları doğrula.
- [x] Sahip: Furkan — 3. Rapor özeti, rapor kimliği ve kanıt dosyalarının tekilliğini doğrula.
- [x] Sahip: Furkan — 4. Koşu kaydını beklenen Gemini modeliyle eşleştir.
- [x] Sahip: Furkan — 5. İnsan kararının şema sürümünü ve ölçütlerini doğrula.
- [x] Sahip: Furkan — 6. Ret kararını tamamlanmış ölçütler, açıklama ve geçerli tarihle bağla.
- [x] Sahip: Furkan — 7. Altı dil için inceleme durumunu güvenli ve okunabilir bir liste olarak sun.
- [x] Sahip: Furkan — 8. Beklenen Git SHA’yı aynı komutla zorunlu tutabilen çevrimdışı denetim ekle.
- [x] Sahip: Furkan — 9. Kapalı, smoke ve tam koşu kanıtlarının hazır olma anlamını ayır.
- [x] Sahip: Furkan — 10. Süre ve token kullanımını doğrulanmış koşuların her birinde denetle.
- [x] Sahip: Furkan — 11. Tek komutta paket kabul durumunu hesapla ve yayıma otomatik müdahale etme.
- [x] Sahip: Furkan — 12. Bozuk kanıt, eksik ölçüm, yanlış Git revizyonu ve altı geçerli insan kararı için yerel CLI regresyonlarını doğrula.
- [x] Sahip: Furkan — 13. Canlı kabulün kaynağını, koşu başlamadan temiz Git revizyonuna bağla.

Komut ve kabul koşulları [test rehberinde](docs/TESTING.md#yerel-beta-kanıtını-kontrol-etme). GitHub ve Netlify yayın kanıtı yerel TASK-0003 devir kaydında tutulur. Gerçek Gemini kabulü ve backend dağıtımı [beta planında](docs/BETA-ACCEPTANCE.md#ilk-beta-için-kalan-kabul) açık.

### 2026-11-23 — Furkan / Codex: tablo hazırlığı ve kaynak doğruluğu

- [x] Sahip: Furkan — 1. Hazırlık, önizleme ve Python için ilk anlamlı CSV başlığından aynı ayraç seçimini uygula.
- [x] Sahip: Furkan — 2. Fiziksel satır önizlemesinde hazırlığın kullandığı CSV ayrıştırıcısını kullan ve tırnaklı yeni satırları koru.
- [x] Sahip: Furkan — 3. Önizlemede kayıt uzunluğu, sütun genişliği, satır ve hücre sınırlarını uygula.
- [x] Sahip: Furkan — 4. CSV ve Excel sütun adlarını boş/yinelenen başlıklar ve mevcut soneklerde tutarlı ve benzersiz yap.
- [x] Sahip: Furkan — 5. Eski CSV önizlemesinde fiziksel numara yerine gerçek veri kaydı sırasını göster.
- [x] Sahip: Furkan — 6. 512 KiB bütçesine katalog yanıtının tamamını dahil et.
- [x] Sahip: Furkan — 7. Boş, okunamayan ve tutarsız tabloların kullanıcıya doğru nedenle sunulduğunu doğrula.
- [x] Sahip: Furkan — 8. Geniş tablo önizlemesini klavye ile kaydırılabilir yap.
- [x] Sahip: Furkan — 9. Uzun dosya ve sütun adlarını mobilde önizleme içinde tut.
- [x] Sahip: Furkan — 10. GitHub Quality, Netlify ve canlı paket eşliğini doğrula. CSV/XLSX masaüstü ve mobil hedefli kabul, lint, 257 arayüz / 153 Functions / 66 script testi, 51 pytest + 3 Python-rapor testi, derlemeler ve 13 entegrasyon testi geçti. Son yayın kanıtı yerel TASK-0002 handoff kaydında tutulur.
- [x] Sahip: Furkan — 11. Saklanan raporun dolu/boş satır adetlerini kayıtlı kaynakla doğrula.
- [x] Sahip: Furkan — 12. Saklanan rapordaki ölçüm ve gruplama adlarını seçilen kaynak sütunlarına bağla.
- [x] Sahip: Furkan — 13. Tablo kataloğu ve rapor yeniden yüklenirken çift isteği önle ve bekleme durumunu göster.

### 2026-11-22 — Furkan / Antigravity: 8589c2b kapanış paketi (4 iş)

- [x] Sahip: Furkan — Kapanış 1 (CSV önizleme ve gerçek rapor satır tutarlılığı): Önce mevcut `8589c2b` üzerinde boş satırlı CSV’nin Python’da `Inconsistent table row width` hatası verdiği ve düz CSV önizlemesinin `1–2` vs Python `2–3` ayrıştığı yakalandı; [extract.py](python/src/incagen_extract/extract.py) (`_detect_csv_delimiter`, `_parse_csv_with_lines`, `table_chunks_with_lines`) ve [tabular-storage.ts](functions/src/analysis/tabular-storage.ts) (`parseCsvTablePreview`, `verifiedRawCsv`) ile düz CSV, arada boş satır ve tırnak içinde satır sonu vakalarında gerçek 1-tabanlı dosya satırı korundu; fiziksel konumu belirlenemeyen eski kayıtlarda [tabular-analysis-panel.tsx](src/features/reports/tabular-analysis-panel.tsx) altı dilde açıkça `Kayıt sırası` gösterdi; eski raporlar ve XLSX sayfa/satır eşliği masaüstü/mobilde doğrulandı (`51` pytest + `2` Python-rapor, `101` tarayıcı / `3` mevcut platform atlaması).
- [x] Sahip: Furkan — Kapanış 2 (Önizleme 512 KiB bütçe koruması): Önce mevcut `8589c2b` üzerinde 5 geniş geçerli CSV’nin `637.551 > 524.288` baytla 512 KiB sınırını aştığı yakalandı; [tabular-storage.ts](functions/src/analysis/tabular-storage.ts) (`fitAnalysisTablesBudget`, `truncateUtf8`) mevcut `512 KiB` sınırını koruyarak örnek satır sayısını/hücre baytını daralttı, sığmadığında örnekleri kaldırıp tablo ve sütun bilgilerini döndürdü; çok baytlı UTF-8 gerçek JSON bayt boyutu doğrulandı (Python/Gemini/rezervasyon başlatmadan).
- [x] Sahip: Furkan — Kapanış 3 (Saklanan rapor kaynak bağı bütünlüğü): [tabular-storage.ts](functions/src/analysis/tabular-storage.ts) (`validateStoredArtifact`) mevcut [validateAiResult](functions/src/analysis/result-contract.ts) doğrulayıcısını bağlayarak dayanak sayfa/satır aralığı sınırlarını ve grafik/veri kümesi referanslarını arayüze dönmeden denetledi; geçerli eski v1 raporu (fingerprint olmadan, grafikli/grafiksiz) korundu, tutarsız kayıtta kullanıcı kontrollü hata ve yeniden yükleme düğmesi gördü (yapısal bütünlük kontrolüdür; gerçek model kalite kabulü sayılmaz).
- [x] Sahip: Furkan — Kapanış 4 (Gerçek komut ve model eşliği + tek paket teslim): [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) ve [FLOW.md](FLOW.md) kodda sabit `gemini-3.8-flash`, `validateHumanReviewDecision`, `scripts/accept-tabular-cloud.mjs` (`--verify-closed` / `--smoke` / bayraksız) ve `npm run usage:summarize` komutlarıyla eşlendi; model ayarı değiştirilmedi, gerçek Gemini kabulü ve backend dağıtımı açık tutuldu; tam kapılar (`lint`, `38` arayüz/`257`, `15` Functions/`150`, `66` script, `51` pytest + `2` Python-rapor, `build`, `build:functions`, `13` entegrasyon, `101` tarayıcı / `3` mevcut platform atlaması, `check:secrets`) geçti ve tek paket commit’i + GitHub `Quality` + Netlify `--no-build` + canlı `verify:release` ile kapatılıyor.

### 2026-11-22 — Furkan: commit düzeni

- [x] Sahip: Furkan — [Commit düzeni](AGENTS.md#commit-ve-ekip-düzeni) aynı amaca hizmet eden 3–4 anlamlı işi kapsayan teslim paketlerine bağlandı. [Geliştirme rehberi](docs/DEVELOPMENT.md#değişiklik-disiplini) kuralın asıl kaynağına yönlendiriyor.

### 2026-11-22 — Furkan / Antigravity: 22 Kasım çalışma paketi (12 iş)

- [x] Sahip: Furkan — İş 1 (Paketli commit düzeni teslimi): Yerel [AGENTS.md](AGENTS.md#commit-ve-ekip-düzeni), [GOAL.md](GOAL.md) ve [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#değişiklik-disiplini) değişiklikleri tek kaynak kuralıyla doğrulandı ve Paket 1 commit’ine dahil edildi.
- [x] Sahip: Furkan — İş 2 (Dünkü taslak düzeltmesini devral): `0784251`’deki iki bekleyen rapor açma senaryosu, Geçmiş canlı bildirim güncellemesi ve birebir aynı içerikle yeniden oluşturulan taslağın korunması masaüstü ve mobil Firebase emülatöründe (`8/8` geçti) değişiklik gerektirmeden doğrulandı.
- [x] Sahip: Furkan — İş 3 (Örnek rapordan ilk çalışmaya somut yol): [example-report-page.tsx](src/pages/example-report-page.tsx) kurumsal örnekte kullanılan sentetik satış CSV’sini (`atlas-satis-2025.csv`) ZIP açmayı gerektirmeden doğrudan indirilebilir yaptı ve mevcut `/app/new-analysis` yoluyla bağlamsal deneme yönlendirmesi ekledi (otomatik yükleme/iş yok; her iki örnek raporun kaynak ve indirme akışları `4/4` tarayıcı testiyle doğrulandı).
- [x] Sahip: Furkan — İş 4 (Yeni Analiz’de belge hazırlama ve tablo analizi farkı): [file-rules.ts](src/features/files/file-rules.ts), [preparation-summary.tsx](src/components/upload/preparation-summary.tsx) ve [selected-file-list.tsx](src/components/upload/selected-file-list.tsx) üzerinden PDF/DOCX/PPTX/TSV hazırlığı ile ilk tablo analizi (CSV/XLSX) adayları tek kapsam alanında ve seçili dosya satırlarında altı dilde ayrıştırıldı (TSV belge hazırlığında korunur; `new-analysis-page.test.tsx` `23/23` ve `runtime.test.ts` `4/4` geçti).
- [x] Sahip: Furkan — İş 5 (Hesaplamadan önce seçilen tabloyu inceleme): [tabular-storage.ts](functions/src/analysis/tabular-storage.ts) (`buildAnalysisTables`) mevcut yetkili hazırlık kaynağından en fazla 5 satırlık örnek döndürdü; [tabular-analysis-panel.tsx](src/features/reports/tabular-analysis-panel.tsx) (`TablePreview`) dosya, Excel sayfası, sütun başlıkları ve satır örneğini tam doğrulama yerine geçmediği uyarısıyla ve Python/model/rezervasyon başlatmadan sundu.
- [x] Sahip: Furkan — İş 6 (Kararlı ve açıklayıcı tablo seçimi): [tabular-analysis-panel.tsx](src/features/reports/tabular-analysis-panel.tsx) ve [tabular-storage.ts](functions/src/analysis/tabular-storage.ts) aynı adlı dosyaları (`Belge {0}`) ve çok sayfalı Excel çalışma sayfalarını ayırt etti, tablo değişiminde geçersiz ölçüm/gruplama sütununu temizledi (`reconcileSelectionForTable`), boş/okunamayan/tutarsız/satır sınırı aşan tablolarda gerçek nedeni gösterdi ve kayıt sayımında kapalı kontrollerle gönderilen ayarları (`normalizeSelectionForSubmit`) eşledi.
- [x] Sahip: Furkan — İş 7 (Python veri hatalarında uygulanabilir yönlendirme): [tabular-contract.ts](functions/src/analysis/tabular-contract.ts), [python-worker.ts](functions/src/analysis/python-worker.ts) (`mapWorkerFailure`), [worker_cli.py](python/src/incagen_extract/worker_cli.py) ve [tabular-analysis-panel.tsx](src/features/reports/tabular-analysis-panel.tsx) sayı biçimi, parasal hassasiyet, geçersiz ölçüm/grup, boş tablo ve grup/satır sınırı için sabit güvenli kodlarla yönlendirme sağladı; ham hücre/stack trace sızdırmadan eski/bilinmeyen kodlarda genel açıklamayı ve kota/deneme/bekleme sınırlarını korudu.
- [x] Sahip: Furkan — İş 8 (Excel için tarayıcıdan uçtan uca kabul): [tabular-analysis.spec.ts](e2e/tabular-analysis.spec.ts) ve [source-dialog.tsx](src/features/reports/source-dialog.tsx) üzerinde mevcut CSV senaryoları korunarak iki sayfalı XLSX (`Kapsam Dışı` dışarıda, `Hizmetler` satır ağırlıklı ortalama `40,00 EUR`), önizleme, sayfa/fiziksel satır kaynağı ve yenileme/Geçmiş dönüşü masaüstü ve mobilde (`8/8` geçti) doğrulandı.
- [x] Sahip: Furkan — İş 9 (Denetlenebilir rapor kapsamı): [live-analysis-report.tsx](src/features/reports/live-analysis-report.tsx) ve [result-sections.tsx](src/features/reports/result-sections.tsx) işlem ayrıntılarına seçilen dosya/sayfa, hesaplama, ölçüm, birim, gruplama, sayı biçimi, boş satır etkisi ve kayıtlı rapor dilini ekledi, `Kapsam kaynağını incele` eylemiyle [SourceDialog](src/features/reports/source-dialog.tsx) bağlantısını kurdu, doğrulanmış hesapları model yorumundan ayrıştırdı, eksik eski metrikleri uydurmadan gösterdi ve arayüz dili değiştiğinde kayıtlı rapor dilini korudu ([live-analysis-download.test.tsx](src/features/reports/live-analysis-download.test.tsx)).
- [x] Sahip: Furkan — İş 10 (Saklanan raporu okurken bütünlük bağı): [tabular-storage.ts](functions/src/analysis/tabular-storage.ts) (`validateStoredArtifact` + `getAnalysisResult`) ve [tabular-result.ts](functions/src/analysis/tabular-result.ts) artefakt sürümü, dil, kapsam, seçim, kaynak kimliği/hash’i/adı/sayfası, isteğe bağlı parmak izi ve kanıt bağlarını doğruladı; eski geçerli v1 kaydı olumlu testi ve uyuşmayan kayıt retleri ([tabular-jobs-lifecycle.test.ts](functions/src/analysis/tabular-jobs-lifecycle.test.ts), [integration/tabular.test.mjs](integration/tabular.test.mjs)) ile emülatörde doğrulandı.
- [x] Sahip: Furkan — İş 11 (Beta kabulünü sonraki gerçek sağlayıcı oturumuna hazırlama): [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) ve [FLOW.md](FLOW.md) bugünkü yerel/emülatör kanıtları ile açık canlı kabul maddelerini, sahiplerini ve gerekli araç/kanıtları netleştirerek güncellendi; canlı Gemini kalitesi ve operasyon kalemleri kapalı sayılmadı.
- [x] Sahip: Furkan — İş 12 (Tam kalite ve yayın): Yerel ve emülatör kapıları (`lint`, `38` arayüz/`256`, `15` Functions/`148`, `50` pytest + `2` Python-rapor, `66` script, `build`, `build:functions`, `13` entegrasyon, `101` tarayıcı / `3` mevcut platform atlaması, `check:secrets`) geçti; değişen backend kodu yalnız Firebase emülatöründe doğrulandı; `main`/`furkan` eşitliği, GitHub `Quality`, `cloud-preview` + Netlify `--no-build` ve canlı `verify:release` adımları bu paketle tamamlanıyor.

### 2026-11-21 — Furkan / Antigravity: 10adc93 son kapanış düzeltmesi

- [x] Sahip: Furkan — Bekleyen rapor açıldığında (`dismissOutcome`) Firestore tamamlama takibinin kopmasını önle: [workspace-provider.tsx](src/components/workspace-provider.tsx), [workspace-context.ts](src/lib/workspace-context.ts) ve [preparation-progress.tsx](src/components/upload/preparation-progress.tsx) içinde bildirim görünürlüğü (`outcome`) ile arka plan Firestore tamamlama takibi (`pendingJob` + `jobSeqRef`) ayrıştırıldı; rapor açıldığında (`dismissOutcome`) yalnız bildirim gizlenip `completed` durumunda iş kimliği/taslak örneği/imza eşleşmesiyle dosya, başlık ve hedef bir kez temizlenip işletme korundu; açık `Kapat` düğmesi (`closeOutcome`) bildirimi ve dinleyiciyi durdurdu; eski iş güncellemelerinin daha yeni işin bildirimini ezmesi engellendi. Düzeltme öncesi `desktop-chromium` ve `mobile-chromium` üzerinde yakalanan 4 yeni kabul vakası düzeltme sonrası geçti (`lint`, `38` arayüz/`246`, `15` Functions/`144`, `66` script, `build`, `13` entegrasyon, `97` tarayıcı / `3` mevcut platform atlaması).

### 2026-11-21 — Furkan / Antigravity: fe9d33f inceleme regresyonları

- [x] Sahip: Furkan — Regresyon 1 (Eski onay yeni taslağı temizleyemesin): [workspace-provider.tsx](src/components/workspace-provider.tsx) içinde taslak temizliği iş kimliği, taslak örneği kimliği (`draftInstanceRef`) ve içerik imzasının (`latestSignatureRef`) birlikte eşleşmesine bağlandı; `Tümünü temizle` veya yeni gönderimle önceki örnekler geçersiz kılınarak B hazırlama hatası sonrası aynı başlık, hedef ve özgün dosyalarla kurulan yeni taslağın eski A kısmi onayıyla silinmesi önlendi (mevcut A/B yarış testiyle birlikte masaüstü/mobil emülatörde doğrulandı).
- [x] Sahip: Furkan — Regresyon 2 (Bekleme bildirimi gerçek kayıtla güncellensin): [workspace-provider.tsx](src/components/workspace-provider.tsx) `ready: false` ve `needsReview` yokken açılan bekleme bildirimi (`processingOutcomeId`) için mevcut Firestore `onSnapshot` dinleyicisini bağladı; kayıt emülatörde tamamlandığında Geçmiş kartıyla birlikte üst bildirim de `"Belgeleriniz hazır"` / `"Hazırlık özetini aç"` durumuna geçti, sonuç/silinme/kapatma/oturum değişiminde dinleyici kapatıldı (polling ve otomatik retry eklenmeden).
- [x] Sahip: Furkan — Regresyon 3 (`BETA-ACCEPTANCE.md` ön koşulu ve tam yayın): [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) ön koşul maddesinde `verify:release`’in canlı ön yüzü ve paket eşliğini doğruladığı, sunucu kapısının ise ayrı backend kabulü (`tabular-rollout.test.ts`, `integration/tabular.test.mjs`, `functions/.env.incagen-eeef4` / `accept-tabular-cloud` kapalı mod) ile doğrulandığı yazıldı. Kontroller (`check:secrets`, `lint`, `38` arayüz/`245`, `15` Functions/`144`, `66` script, `49` pytest + `2` Python-rapor, `13` entegrasyon, `93` tarayıcı / `3` mevcut platform atlaması) geçti.

### 2026-11-21 — Furkan / Antigravity: 22282cf inceleme regresyonları

- [x] Sahip: Furkan — Regresyon 1 (Kısmi onayı doğru iş ve taslakla eşleştir): [analysis-page.tsx](src/pages/analysis-page.tsx) ve [workspace-provider.tsx](src/components/workspace-provider.tsx) içinde temizleme ve düzenleme sahipliği değişebilen `activeId` / son `request` yerine iş kimliğinin kendi gönderilmiş taslak imzasına (`jobDraftSignaturesRef`) bağlandı; A taslağı temizlenip B oluşturulurken `B.createAnalysis` beklerken/hata verdiğinde ve A onaylandığında B’nin dosyası/başlığı/hedefi/`requestId`’si korundu, A’nın sahipliği geri gelmedi, eşleşen A taslağı en fazla bir kez temizlendi ve masaüstü/mobil emülatörde doğrulandı.
- [x] Sahip: Furkan — Regresyon 2 (Arka plan bildirimini gerçek sunucu durumuna bağla): [workspace-provider.tsx](src/components/workspace-provider.tsx), [workspace-context.ts](src/lib/workspace-context.ts) ve [preparation-progress.tsx](src/components/upload/preparation-progress.tsx) `ready: false` yanıtı açık `needsReview: true` taşımıyorsa mevcut iş kaydının gerçek sunucu durumunu tek kez okuyarak `processing` / `review` / `failed` / `completed` ayrımını korudu (otomatik retry veya polling eklenmeden).
- [x] Sahip: Furkan — Regresyon 3 (Kaynak penceresinin odak dönüşünü düzelt): [source-dialog.tsx](src/features/reports/source-dialog.tsx) Kapat/`Escape`/dış tıklamada açıcının yalnız bağlı ve disabled olmayan değil CSS/DOM açısından görünür (`isElementVisible`) olmasını doğruladı; gizli veya devre dışı açıcıda anlamlı rapor başlığına odaklandı ve rota değişimiyle unmount’ta eski odak taşınmadığı masaüstü/mobil gerçek tarayıcıda doğrulandı.
- [x] Sahip: Furkan — Regresyon 4 (Destek SSS ve beta kapanış kanıt metinleri): [support-dialog.tsx](src/components/support-dialog.tsx) ve altı dil kataloğunda destek yanıtı `TSV` kapsamını içerecek şekilde hizalandı; [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) içinde `verify:release`’in canlı ön yüz bayraklarını/paket eşliğini, sunucu kapısının ise ayrı backend kabul adımını kanıtladığı ayrıştırıldı.
- [x] Sahip: Furkan — Regresyon 5 (Teslim ve kontroller): Yeni regresyonların önce `22282cf` üzerinde hata yakaladığı ve düzeltme sonrasında geçtiği (`check:secrets`, `lint`, `38` arayüz/`243`, `15` Functions/`144`, `66` script, `build`, `build:functions`, `49` pytest + `2` Python-rapor, `13` entegrasyon, `89` tarayıcı / `3` mevcut platform atlaması) doğrulandı.

### 2026-11-21 — Furkan / Antigravity: 21 Kasım çalışma paketi

- [x] Sahip: Furkan — Görev 1 (Hazırlık tamamlandığında kullanıcının bulunduğu ekranı koru): [new-analysis-page.tsx](src/pages/new-analysis-page.tsx) ve [workspace-provider.tsx](src/components/workspace-provider.tsx) içinde hazırlığı başlatıp aynı ekranda bekleyen kullanıcının sonuç ekranına gitmesi; Geçmiş/Ayarlar/başka rapora geçilip geç yanıt gelirse ve ayrılıp Yeni Analiz’e dönülürse zorla yönlendirme olmaması; başarılı hazırlıkta yalnızca gönderilen ve hâlâ eşleşen taslağın temizlenip işletmenin korunması doğrulandı.
- [x] Sahip: Furkan — Görev 2 (Arka planda sonuçlanan hazırlığı kullanıcıya göster): [PreparationProgress](src/components/upload/preparation-progress.tsx) ve [AppShell](src/components/layout/app-shell.tsx) içinde başka ekrana geçmiş kullanıcıya gerçek duruma göre sonuç bildirimi (`Hazırlık özetini aç`, `İncelemeyi aç`, `Yeni analize dön`, inceleme/hata/iptal ayrımı), çift duyurusuz ve oturum/kayıt bağlı temizlik doğrulandı.
- [x] Sahip: Furkan — Görev 3 (Dosya formatı rehberini gerçek dosya seçiciyle eşleştir): [FileDropzone](src/components/upload/file-dropzone.tsx) format rehberinin `TSV` dahil [SUPPORTED_FILE_FORMATS](functions/src/contracts.ts) ve [SUPPORTED_FILE_ACCEPT](src/features/files/file-rules.ts) sözleşmesinden okunabilir gruplarla türetilmesi ve altı dil/mobil/RTL/klavye ile doğrulandı.
- [x] Sahip: Furkan — Görev 4 (Kısmi hazırlıktan devam etmeyi ve dosya düzenlemeyi netleştir): [analysis-page.tsx](src/pages/analysis-page.tsx) `review` durumunda `Dosyaları düzenle` eyleminin yalnızca taslak gerçekten bu kayda aitse gösterilmesi, yerel taslak yoksa `Belgeleri yeniden seç` eylemi ve açıklaması sunulması, bütün dosyalar geçersizse devam düğmesinin gizlenmesi ve emülatörde kısmi akış doğrulandı.
- [x] Sahip: Furkan — Görev 5 (Rapordan Geçmiş’e dönerken kullanıcının aramasını koru): [history-page.tsx](src/pages/history-page.tsx) ve [analysis-page.tsx](src/pages/analysis-page.tsx) arasında `parseHistoryView`/`serializeHistoryView` ile yalnız doğrulanmış filtre değerlerinin sabit `/app/history` dönüş hedefine taşınması; kart/menü açılışı, geri/ileri, doğrudan URL ve silinen/bulunamayan rapor dönüşleri doğrulandı.
- [x] Sahip: Furkan — Görev 6 (Kaynak inceleme penceresinin klavye davranışını doğrula ve eksikleri gider): [source-dialog.tsx](src/features/reports/source-dialog.tsx) içinde Kapat/Escape/dış tıklama sonrası odağın açıcıya veya açıcı yoksa anlamlı rapor başlığı/bölümüne dönmesi, başka rapora geçişte eski pencerenin odağı çalmaması doğrulandı.
- [x] Sahip: Furkan — Görev 7 (Beta açılışındaki ekip kararlarını uygulanabilir bir listeye çevir): [BETA-ACCEPTANCE.md](docs/BETA-ACCEPTANCE.md) içinde beta erişimi, veri saklama/silme kapsamı, bütçe alarmı ve hata izleme için karar, sorumlu ekip ve kabul kanıtı tablosuyla ilk oturum sentetik doğrulama sırası yazıldı (`beklemede`/`doğrulanamadı` ayrımı ve 19 Kasım canlı kontrolü korunarak).
- [x] Sahip: Furkan — Görev 8 (Kalite kapılarını tamamla ve aynı sürümü yayınla): Yerel kapılar (`lint`, `37` arayüz/`240`, `15` Functions/`144`, `66` script, `build`, `build:functions`, `49` pytest + `2` Python-rapor, `13` entegrasyon, `87` tarayıcı testi / `3` mevcut platform atlaması, `check:secrets`) geçti; push, GitHub `Quality`, `cloud-preview` + Netlify dağıtımı ve canlı `verify:release` adımları izleniyor.

### 2026-11-20 — Belge seçim geri bildirimi

- [x] Sahip: Furkan — [Belge seçimi](src/pages/new-analysis-page.tsx) geçici kabul sayacı, seçilen dosyaları düzenleme yönlendirmesi, kapasite ve hazırlık sırasında anlaşılır seçim durumu, odak korunumu ve alan dışı dosya bırakma korumasıyla doğrulandı. Altı dil, açık/koyu klasik ve Glass görünümleri, gerçek emülatör aktarımı ve taslak korunumu test edildi. Yerelde 229 arayüz, 144 Functions, 66 script, 13 entegrasyon ve 11 ilgili tarayıcı testi geçti (1 mevcut platform atlaması).

- [x] Sahip: Furkan — [Yeni analizde](src/pages/new-analysis-page.tsx) dosya bırakma ve seçme sonrasında yalnız taslağa kabul edilen belge sayısı kısa bir pota animasyonuyla gösteriliyor. Reddedilen ve yinelenen dosyalar, iç sayfadan dönüş, klavye, mobil, hareket azaltma ve altı dil doğrulandı. Yerel kontrollerde 228 arayüz, 144 Functions, 66 script, 13 entegrasyon ve 4 ilgili tarayıcı testi geçti.

### 2026-11-19 — Furkan / Antigravity: 2873da1 silme inceleme bulguları

- [x] Sahip: Furkan — Firestore dinleyici hatası veya yükleme durumunda [AnalysisPage](src/pages/analysis-page.tsx) içinde silme diyaloğunun yeniden bağlanmaması, bekleme kilidinin korunup aynı başarılı yanıtın Geçmiş’e dönmesi; `Vazgeç`, `Escape` ve dış tıklama sonrasında odağın pencereyi açan kontrole (açıcı yoksa anlamlı hedefe) geri verilmesi ve regresyon testleriyle doğrulanması (`37` arayüz/`226`, `15` Functions/`144`, `66` script, `13` entegrasyon, `83` tarayıcı testi geçti, `3` mevcut platform atlaması).

### 2026-11-19 — Furkan / Antigravity: analiz silme onay ve ilerleme deneyimi

- [x] Sahip: Furkan — Geçmiş tekli/toplu silme ve rapor ekranı tekli silmede onay penceresinin işlem tamamlanana kadar açık kalması, düğmede spinner ve gerçek ilerleme (`Siliniyor…` / `Siliniyor… 1/3`) gösterilmesi, işlem sırasında Escape/dış tıklama/arka plan kontrollerinin ve çift tıklamanın engellenmesi, Firestore kaydı erken kalksa da sonucun beklenmesi, hata/kısmi başarıda yalnızca başarısız kayıtların yeniden denenebilmesi, altı dil / Arapça RTL / mobil / hareket azaltma / ekran okuyucu erişilebilirliği ve belgeler ile testlerin ([FLOW.md](FLOW.md), [docs/LOCALIZATION.md](docs/LOCALIZATION.md), [e2e/report.spec.ts](e2e/report.spec.ts)) güncellenmesi (`37` arayüz/`221`, `15` Functions/`144`, `66` script, `13` entegrasyon, `83` tarayıcı testi geçti, `3` mevcut platform atlaması).

### 2026-11-19 — Furkan / Antigravity: c271c55 inceleme bulguları düzeltmesi

- [x] Sahip: Furkan — İnceleme Bulgusu 1 (Kabul doğrulayıcısı mod/vaka bağlamı ve insan inceleme kanıtı): `scripts/accept-tabular-cloud.mjs` içinde `expectedAcceptanceCases` ile `full` modu altı beklenen benzersiz vakaya, `smoke` tek beklenen vakaya ve `closed` sıfır model sonucuna bağlandı; sıfır rapor, yinelenen vaka ve uyuşmayan `runs.json` testleri eklendi; `finalizeAcceptanceEvidence` ile `verifyAcceptanceEvidence` normal kabul akışına bağlandı ve başarılı raporların bekleyen insan incelemesi kaydı (`human-review-*.json`) özel kanıt dizinine yazıldı ([testler](scripts/accept-tabular-cloud.test.mjs)).
- [x] Sahip: Furkan — İnceleme Bulgusu 2 (İnsan onayı commit/dil/tarih doğrulaması): `validateHumanReviewDecision` rapor/kaynak SHA-256 hash’ine ek olarak `gitCommit`, `locale` ve takvim sınırlı geçerli ISO inceleme tarihini (`reviewedAt`) zorunlu kılacak şekilde güncellendi ve negatif/pozitif testlerle doğrulandı.
- [x] Sahip: Furkan — İnceleme Bulgusu 3 (Kullanım özetinde ölçülmüş örneklem yeterliliği): `scripts/summarize-usage-acceptance.mjs` örneklem yeterliliğini (`measuredSampleCount`, `sampleConfidence`, `byFormat.*.smallSample`) yalnız süresi ve token’ları gerçekten ölçülmüş (`measurementStatus === "measured"`) koşulardan hesaplayacak şekilde güncellendi; ölçümsüz altı koşunun yeterli sayılmadığı test edildi ([testler](scripts/summarize-usage-acceptance.test.mjs)).

### 2026-11-19 — Furkan / Antigravity: 19 Kasım çalışma paketi

- [!] Sahip: Furkan — Görev 1 (Gemini bağlantısının güncel durumunu doğrula): `2026-11-19T07:43:08Z` anında tek sabit sentetik kontrol (`INCAGEN_CLOUD_DIAGNOSTIC=1 node scripts/check-gemini-cloud.mjs`) çalıştırıldı; `configuration` (`1.532 ms`) ve `clientAuth` (`1.925 ms`) geçti, `callable` (`checkGemini`) `94.849 ms` içinde `functions/unavailable / timeout` döndürdü (`callAttempted: true`, toplam `109.768 ms`) ve `cleanup` (`11.461 ms`, `temporaryClaimRemoved: true`, `syntheticAccountDeleted: true`, `journalVerifiedClean: true`, `cleaned: true`) tamamlandı. Engel: sağlayıcı yanıtı (`timeout`); ek çağrı yapılmadı, `--smoke` çalıştırılmadı ve yayın kapıları kapalı tutuldu ([Gemini rehberi](docs/GEMINI.md)).
- [x] Sahip: Furkan — Görev 2 (Gerçek Python’dan rapora kadar testi kalıcı hale getir): Sentetik CSV (`19.000,50 USD`) ve çok sayfalı XLSX (`Services` seçili / `Out of scope` `999999` dışarıda, `40 EUR`) vakalarını gerçek `python/.venv` `incagen_extract.worker_cli`, `createTabularPacket`/`interpretTable` ve ön yüz üretim biçimleyicisinden (`AdaptiveReport`/`reportNumber`) altı dilde geçiren [kalıcı test](scripts/python-to-report.test.ts) oluşturuldu ve [package.json](package.json) `test:python` / Quality Python adımına bağlandı (`49` pytest + `2` uçtan uca test geçti).
- [x] Sahip: Furkan — Görev 3 (Gerçek kabul kayıtlarını doğrulanabilir yap): [accept-tabular-cloud.mjs](scripts/accept-tabular-cloud.mjs) `schemaVersion: 2`, `gitCommit`, `caseId`, `sourceSha256`, `reportFile` ve `reportSha256` bağlarını `acceptance.json`, `runs.json` ve rapor dosyalarına ekledi; `verifyAcceptanceEvidence` tam/yarım/değişmiş-eksik/doğrulanmamış temizlik, gizli veri reddi ve eski kayıt salt okuma ayrımını [testleriyle](scripts/accept-tabular-cloud.test.mjs) (`5/5`) doğruladı.
- [x] Sahip: Furkan — Görev 4 (Gerçek rapor için insan incelemesi hazırlığını tamamla): [analiz rehberi](docs/TABULAR-ANALYSIS.md#gerçek-rapor-insan-incelemesi-tablosu) ve [beta kabul planı](docs/BETA-ACCEPTANCE.md#insan-incelemesi-kabul-tablosu-ve-karar-kaydı) içinde altı ölçütlü kabul tablosu eklendi; `createHumanReviewRecord` ve `validateHumanReviewDecision` mekanik doğrulamadan ayrı, `reportId`/`reportSha256` bağıyla ve gerçek model sonucu olmadan `pending` (`beklemede`) durumunda kalacak şekilde test edildi.
- [x] Sahip: Furkan — Görev 5 (Sınırlı beta için operasyon durumunu kanıtla): Salt okunur kod ve CLI (`firebase functions:list --project incagen-eeef4`) incelemeleriyle hata izleme/kısmi günlük, süre/token altyapısı, sunucu kota kilidi ve çift kapatma anahtarı (`INCAGEN_TABULAR_ANALYSIS_ENABLED=false`, `VITE_TABULAR_ANALYSIS_ENABLED=false`) kanıtlandı; erişilemeyen Cloud Monitoring politikası, bütçe alarmı ve depolama TTL/saklama ayarı **`doğrulanamadı`**, beta kohort erişimi ve saklama süresi ise **açık ekip kararı** olarak [beta kabul planında](docs/BETA-ACCEPTANCE.md#sınırlı-beta-operasyon-durumu-19-kasım-salt-okunur-kontrolü) kaydedildi (bulut/IAM/bütçe/kota değiştirilmedi).
- [x] Sahip: Furkan — Görev 6 (Analiz kapalıyken belge hazırlamanın çalıştığını kanıtla): [integration/tabular.test.mjs](integration/tabular.test.mjs) (`executeStartAnalysis` kapalı rollout ile sentetik CSV hazırlama, yeniden açma, `ai === undefined`, sıfır kota/Storage artifi ve `modelCalls === 0`) ve [analysis-page.lifecycle.test.tsx](src/pages/analysis-page.lifecycle.test.tsx) (`VITE_TABULAR_ANALYSIS_ENABLED=false` altında kaynak görünümü ve pasif/bozuk analiz düğmesi olmaması) ile kanıtlandı.
- [x] Sahip: Furkan — Görev 7 (Süre ve maliyet özetini beta kararında kullanılabilir yap): [summarize-usage-acceptance.mjs](scripts/summarize-usage-acceptance.mjs) geçerli başarılı CSV ve XLSX için ayrı örnek sayısı, tipik süre, `medians`, `maxima` ve `smallSample` bilgisini ekledi, yinelenen `runId` çift sayımını (`duplicateRunIds`) engelledi ve eski/eksik/negatif/karışık testlerle [doğrulandı](scripts/summarize-usage-acceptance.test.mjs) (`6/6`).
- [x] Sahip: Furkan — Görev 8 (Gemini yoğunken kullanıcının toparlanma akışını doğrula): `provider-busy` ve `timeout` bekleme/toparlanma akışı gerçek emülatörde ([integration/tabular.test.mjs](integration/tabular.test.mjs) `executeStartAnalysis` + `30s` `retryAfter` öncesi/sonrası ve korunan belge) ve arayüzde ([tabular-retry.test.tsx](src/features/reports/tabular-retry.test.tsx) `8/8`, `timeout` beklemesi, gezinme, otomatik tekrar yokluğu ve başka analize geçtikten sonra gelen geç `provider-busy` yanıtının yeni ekranı bozmaması) doğrulandı.

Kabul (19 Kasım): `check:secrets` (`359` dosya, `0` bulgu), `lint`, `build:functions`, `test:python` (`49` pytest + `2` Python→rapor), `test:run` (`215` arayüz + `144` Functions + `65` script), `test:integration` (`13` geçti) ve retry kapalı `test:local` (`81` geçti, `3` mevcut platform atlaması) tamamlandı. Sağlayıcı (`timeout`) ve gerçek altı dilli model kalite engeli sürer; yayın anahtarları kapalıdır.

### 2026-11-18 — Furkan / Codex: canlı tablo kabulünün hazırlığı

- [x] Sahip: Furkan — Canlı CSV/XLSX kabulünde seçilen sayfa, ölçüm, kaynak kimliği ve sayısal sonuçları bağımsız sentetik beklentiyle karşılaştır.
- [x] Sahip: Furkan — İlk bağlantı sonrası bir ücretli CSV denemesiyle durabilen kabul modu ekle. Kapalı ve altı dilli kabul akışları ayrı kalır.
- [x] Sahip: Furkan — Kabul çıktısını ve temizlik günlüğünü koşuya özel, Git dışı alana bağla. Başarı ve başarısızlık kayıtları kullanım özetiyle uyumlu olsun.
- [x] Sahip: Furkan — Kullanım özetinde başarılı, hatalı ve eksik koşuların kabul kararını ve ortalamalarını doğrula.

Yerel kabul: lint, 213 arayüz, 144 Functions, 62 script ve 49 Python testi geçti. Python hesaplayıcısı ile üretim rapor biçimleyicisi, CSV/XLSX vakalarını altı dilde sentetik anlatımla geçti. Gerçek Gemini isteği yapılmadı. Son canlı kontrolün sağlayıcı engeli ile genel analiz kapısı [beta kabul planında](docs/BETA-ACCEPTANCE.md) izlenir.

### 2026-11-18 — Furkan / Codex: işlemler sırasında gezinme

- [x] Sahip: Furkan — Geçmişte tekli ve toplu silme onayı kapanır. Çalışma alanında tamamlanan istekler ve kısmi hata sonucu görünür. Kullanıcının bu sırada değiştirdiği filtre veya seçim korunur.
- [x] Sahip: Furkan — Rapor silme aynı oturum kuyruğunu kullanır. Geç yanıt başka bir rapora geçilmişse rotayı değiştirmez. Oturum değişince gönderilmemiş istekler durur.
- [x] Sahip: Furkan — Hesap doğrulaması iptal edilebilir. Onaylı sunucu isteğinin ilerlemesi gezinmede görünür kalır ve tek istek gönderilir. Çıkış düğmesi kendi bekleme durumunu gösterir.
- [x] Sahip: Furkan — Belge hazırlamada oluşturma, gerçek aktarım, sunucu hazırlığı ve yeniden deneme durumları ayrı görünür. Çalışma alanı gezinmesi ve altı dil korunur.
- [x] Sahip: Furkan — Antigravity değişiklikleri bağımsız doğrulandı. Çevrimdışı grafik denetimi referans serisinin tamamını ister. CI kanıtı ham hata değerlerini taşımaz ve boş koşu dizinine yazar. Kullanım muhasebesi ve bulut tanılaması temizlik testleri geçti.

Yerel kabul: lint, 213 arayüz / 144 Functions / 58 script / 49 Python / 11 entegrasyon testi ve üretim derlemesi geçti. Tarayıcı paketi retry kapalı 81 geçti ve üç mevcut platform atlamasıyla tamamlandı. Geciktirilmiş analiz ve hesap silme isteklerinde gezinme masaüstü ve mobilde sınandı. Son commit için GitHub Quality ve Netlify dosya/rota eşliği ayrıca doğrulanır.

### 2026-11-17 — Furkan / Antigravity: Gemini kanıt daraltma, çevrimdışı değerlendirici, doğrulama kabulü ve CI kanıt paketi

- [!] Sahip: Furkan — Görev 1 (Gemini engelini kanıta dayalı daralt): `scripts/check-gemini-cloud.mjs` aşamalı çıktı (`configuration`, `clientAuth`, `callable`, `cleanup`), izinli sabit alan sözleşmesi ve `cleaned: false` yarım kayıt korumasıyla güncellendi; `check-gemini-cloud.test.mjs` (6/6) geçti. Tek sabit sentetik canlı kontrol (`21.684 ms` toplam) `configuration` (`2.110 ms`) ve `clientAuth` (`3.358 ms`) aşamalarını geçti; `callable` (`checkGemini`) `6.631 ms` içinde `functions/unavailable / busy` döndürdü (`callAttempted: true`), `cleanup` (`9.583 ms`, `verified-clean`) doğrulandı. Engel: sağlayıcı yanıtı (`busy`); gerçek analiz kalitesi kabulü bekler, iki yayın kapısı kapalı kalır.
- [x] Sahip: Furkan — Görev 2 (Tekrarlanabilir çevrimdışı analiz değerlendiricisi): `scripts/evaluate-analysis-offline.mjs` ile ağ/model çağrısı olmadan aday sonuçları `fixtures/analysis-reference`, `evaluation-policy.json` ve üretim `validateAiResult` doğrulayıcısıyla değerlendiren araç oluşturuldu (`pass`/`fail`/`needs-review`/`not-run`; semantik/öneri kapıları `needs-review` kalır, model öz-puanı ve cevap sızıntısı reddedilir); `evaluate-analysis-offline.test.mjs` (4/4) geçti.
- [x] Sahip: Furkan — Görev 3 (Python hesapları için bağımsız referans vakaları): `python/tests/test_analyze.py` içine eşit gruplarda kararlı sıralama, parasal `ROUND_HALF_EVEN` ve 3 ondalık reddi, gerçek sıfır/negatif payda ayrımı ve çok sayfalı XLSX (`sum`/`count`/`mean`, seçilmeyen bozuk sayfanın dışlanması, `sheet`/`row` bağları) eklendi; `npm run test:python` (49/49) geçti.
- [x] Sahip: Furkan — Görev 4 (Sonuç doğrulama kapılarının negatif kabulü): `functions/src/analysis/result-gates-negative.test.ts` içinde 13 tek kusurlu vaka her biri tam sorumlu kapı hatasıyla doğrulandı ve kaynak hücresindeki talimat benzeri metnin `data-only` taşınıp güvenilir defteri değiştirmediği test edildi (15 dosya / 144 Functions testi geçti).
- [x] Sahip: Furkan — Görev 5 (AI iş yaşam döngüsünde hata ve yarış matrisi): `tabular-jobs-lifecycle.test.ts` hata/kapı sınıflaması ve `integration/tabular.test.mjs` üzerinde lease dolumu sonrası kontrollü tekrar/eski denemenin ezme reddi/aynı gün kota kuralı ile aktif AI işinde silme/hesap silme kilidi ve `derived` Storage izolasyonu eklendi; `npm run test:integration` (11/11) geçti.
- [x] Sahip: Furkan — Görev 6 (Süre/kullanım kabul özeti): `scripts/summarize-usage-acceptance.mjs` ile hesaplama/model/toplam süre, token kullanımı, hata türü ve ölçülmeyen alanları gerçek sıfırdan ayıran, açık fiyat yoksa `"hesaplanamadı"` raporlayan ve tutarsız ölçümleri başarısız sayan araç ve `summarize-usage-acceptance.test.mjs` (3/3) tamamlandı.
- [x] Sahip: Furkan — Görev 7 (CI hatalarında incelenebilir, güvenli kanıt): `.github/workflows/quality.yml` içine yalnız `if: ${{ !cancelled() && failure() }}` durumunda çalışan `scripts/collect-ci-evidence.mjs` adımı ve `quality-failure-evidence` (7 gün saklama, token/anahtar/e-posta sansürü, public spec allowlist görselleri) eklendi; `collect-ci-evidence.test.mjs` (2/2) geçti.
- [x] Sahip: Furkan — Görev 8 (Son kabul, GitHub eşitliği ve Netlify yayını): `check:secrets` (345 dosya, 0 bulgu), `lint`, `test:run` (212 arayüz + 144 Functions + 52 script testi), `build` (`319.891` gzip bayt), `build:functions`, `test:python` (49/49), `test:integration` (11/11), `test:local` (81 geçti, mevcut 3 platform atlaması, 0 retry), üretim `audit` (kök 0, Functions mevcut 4 orta + 1 düşük; yüksek/kritik 0) geçti; GitHub Quality ve Netlify yayını son commit ile doğrulanır.

Kabul: sekiz görevin tamamı bağımsız kanıt, negatif/pozitif test ve ilgili belgelerle doğrulanır; sahte sağlayıcı ve çevrimdışı değerlendirme gerçek model kalite kabulü yerine konmaz. Genel analiz yayın kapıları kapalı kalır (`VITE_TABULAR_ANALYSIS_ENABLED=false`, `INCAGEN_TABULAR_ANALYSIS_ENABLED=false`); canlı kabul son commit CI sonrası aynı paketten `verify:release` ve örnek rapor tarayıcı doğrulamasıyla tamamlanır.

### 2026-11-17 — Furkan / Antigravity: bağımsız inceleme bulguları düzeltmesi

- [x] Sahip: Furkan — Bulgu 1 (Çevrimdışı değerlendirici güven sınırı): `scripts/evaluate-analysis-offline.mjs` içindeki `trustedContext` artık aday çıktısından kopyalanmaz; CSV `parseDelimitedDocument` ile bağımsız doğrulanıp `buildExpectedMetricCatalog` ile kurulur, tüm aday metrikleri/grafikleri, açık birim sözleşmesi (`%`, `TRY`, `adet`, `yorum`) ve TRY kuruş altı duyarlık (`2550.004`) denetlenir; `source-grounding` yapısal geçtiğinde `structuralStatus: "pass"`, `semanticStatus: "needs-review"`, `status: "needs-review"` alır ve erken hatada incelenmemiş kapılar `not-run` kalır (`evaluate-analysis-offline.test.mjs` 5/5).
- [x] Sahip: Furkan — Bulgu 2 (CI kanıt toplayıcısı public sınırı ve tam redaksiyon): `scripts/collect-ci-evidence.mjs` ve `.github/workflows/quality.yml` birebir `(file, title)` `PUBLIC_SCREENSHOT_ALLOWLIST` uygular (`report.spec.ts` ve karma dosyalardaki oturum senaryoları çıkarıldı), `realpathSync` ile sonuç kökü dışı symlink/traversal ve `rm -rf ci-evidence` ile eski dosyaları engeller, JSON/tırnaklı/çok satırlı gizli verileri `title`/`file`/`projectName`/`failedStep`/`safeError` alanlarında sansürler ve ham opak hataları genel mesaja indirger (`collect-ci-evidence.test.mjs` 3/3).
- [x] Sahip: Furkan — Bulgu 3 (Kullanım/maliyet özetinde eksik/açıklanamayan ölçüm ve geçersiz ortalama ayrımı): `scripts/summarize-usage-acceptance.mjs` `promptTokens + outputTokens !== totalTokens` dahil açıklanamayan token farklarını `invalid-measurement` ve `estimatedCost: "hesaplanamadı"` işaretler, geçersiz koşuları `averages`/`measuredCounts` dışına çıkarıp `excludedInvalidRunIds` ile raporlar (`summarize-usage-acceptance.test.mjs` 4/4).
- [x] Sahip: Furkan — Bulgu 4 (Temizlik doğrulama işareti sırası ve atomik durum dosyası): `scripts/check-gemini-cloud.mjs` durum dosyasını `0600` atomik temp+rename ile yazar; `cleaned: true` yalnız `journal.verifyClean` dahil tüm temizlik doğrulamaları geçtikten sonra yazılır ve tam temiz/doğrulanmış olmayan önceki kayıtlar korunur (ek gerçek Gemini çağrısı yapılmadan `check-gemini-cloud.test.mjs` 8/8 ile doğrulandı; canlı sağlayıcı engeli `[!]` kalır).

### 2026-11-16 — Furkan / Codex: kaynak inceleme ve etkileşim dayanıklılığı

- [!] Sahip: Furkan — 16 Kasım tek sabit sentetik Gemini bağlantı kontrolü 95.680 ms içinde `functions/unavailable / timeout` verdi. Tekrar çağrı yapılmadı; geçici claim, sentetik hesap ve kaynak günlüğü temizliği doğrulandı. Engel: sağlayıcıdan geçerli yanıt ve ardından gerçek analiz kalite kabulü. Yayın kapıları kapalı kalır; anahtar/model/şema değiştirilmedi.
- [x] Sahip: Furkan — Rapor bağlantısı kopyalamada çift tıklama, görünüm değişimi, geç sonuç ve unmount yaşam döngüsünü yönet; eski işlem fallback/prompt veya yeni görünümde başarı üretmesin, geçici DOM ve odak temizlensin.
- [x] Sahip: Furkan — Uzun metin kaynaklarını sınırlı bölümlerle sayfala; arama tüm ilgili kaynak bölümlerini tarasın, arama/kaynak değişimi sayfayı sıfırlasın, özgün sayfa/slayt/bölüm kimlikleri ve altı dil/RTL korunsun.
- [x] Sahip: Furkan — Dosya alanında yalnız dosya sürüklemelerini vurgula; dışarıda bırakma veya sürükleme iptalinde vurguyu temizle. Gerçek dosya seçimi, tekrar seçim ve disabled davranışı korunsun.

- [x] Sahip: Furkan — İlk `7f5e8af` Linux CI koşusunda gerçek Web Crypto işlemi tamamlanmadan indirme yan etkisini bekleyen test yarışı doğrulandı. Başarı testi gerçek native hash’i kontrollü Promise ile bekletir: hash öncesinde indirme yokluğu, tamamlanınca URL/tıklama ve butonun yeniden kullanılabilirliği birlikte doğrulanır. Hash beklerken oturum/panel değişimi testleri de hash’in başladığını açıkça bekler. Lint, 210 arayüz + 141 Functions ve destekleyici testler ile derleme yeniden geçti. Test atlama/retry/zaman aşımı veya uygulama güvenlik kapısı değiştirilmedi; yeni son commit CI ayrıca izlenir.

- [x] Sahip: Furkan — `a225f8c` Linux tarayıcı kabulünde aktif bölüm anahtarı pano oturumunu erken kapattı; ilk anahtar düzeltmesi kontrollü senaryoyu geçse de `8d17612` gerçek pano kabulünü geçemedi. CPU 6× yavaşlatılmış yerel tarayıcıda kalan hata altı kez yeniden üretildi: adres değişmişken React eski düğmeyi gösteriyor, gerçek pano yazımı başlayıp tamamlandıktan sonra yeni adres anahtarı düğmeyi kaldırıyordu. Düğme yeniden kurulmaz; bekleme/başarı ve işlem kimliği tıklama anındaki gerçek URL’ye bağlanır, görünür rota yalnız kendi bildirimini sunar. Adres/görünüm gecikmesi ve eski istek sürerken yeni adresin kopyalanması için iki birim regresyon eklendi. Eski hata 6/6 negatif, düzeltilmiş kaynak aynı özel denemede 6/6 pozitif; kalıcı gerçek pano/kaydırma/yavaş görünüm senaryoları masaüstü/mobil üçer turda 24/24, sıfır retry geçti. Lint, 212 arayüz + 141 Functions ve destekleyici testler ile derleme geçti; uygulama bütünlük/erişim kapıları ve test timeout/skip/retry ayarları gevşetilmedi. Son tam Linux CI ve canlı kabul ayrıca izlenir.

Kabul: davranışa yönelik regresyonlar, lint, birim/Functions ve üretim derlemesi; ilgili kullanıcı akışı için entegrasyon ve retry kapalı tam tarayıcı paketi. Stage sonrası secret kontrolü, son commit Quality, dört dal eşitliği/temiz ağaç ve Netlify dosya/rota eşliğiyle teslim. Plan limitleri, tema ve analiz açılış kararı bu kapsamda değiştirilmez.

Yerel kabul: lint, 210 arayüz + 141 Functions ve yayın/kaynak koruması/süreç testleri, derleme ve 9 entegrasyon testi geçti. Tam tarayıcı paketi tek worker/sıfır retry ile 77 geçti; mevcut üç platform atlaması korundu. PDF kaynak ve pano yaşam döngüsü mobil/masaüstü senaryolarıyla, kaynak görünümü ekran görüntüleriyle doğrulandı. Üretim audit kökte 0, Functions tarafında dört orta/bir düşük; yüksek/kritik yok. Gerçek Gemini bağlantısı başarısızdır; sağlayıcı/kalite engeli açık, kapılar kapalı kalır. Son commit CI ve aynı commit canlı paket kabulü ayrıca tamamlanır.

### 2026-11-14 — Furkan / Codex: plan açıklığı ve profesyonel yardım metinleri

- [x] Sahip: Furkan — Plan sınırlarını kullanıcıyla netleştir: Free plan günde 2 çalışma, çalışma başına en fazla 5 dosya ve toplam 25 MB. Kullanıcı mevcut değerlerin doğru olduğunu onayladı; limitler ve backend kuralları değiştirilmedi.
- [x] Sahip: Furkan — Beş yardım sorusunu belge hazırlığı, analiz hedefi, rapor inceleme, çalışma yönetimi ve kaynak doğrulama etrafında yeniden yaz; kullanıcıya teknik uygulama ayrıntısı yüklemeden gerçek davranışı açıkla ve altı dilde doğal ifadeleri koru.
- [x] Sahip: Furkan — İlgili ekranları mobil/masaüstü, tema/Glass, RTL, klavye, yardım formu ve kapasite tutarlılığı açısından tara. İlgili kabul senaryolarında yeni hata bulunmadı; plan ve iş akışı değişikliği yapılmadı.

Yerel kabul: lint, 203 arayüz + 141 Functions ve yayın/kaynak koruması/süreç testleri, üretim derlemesi ve tek worker/sıfır retry ile 75 tarayıcı testi geçti. Üç mevcut platform atlaması korundu; yardımın mobil/masaüstü ekran görüntüleri incelendi. Yayın kabulü ayrıca son commit CI, stage sonrası secret kontrolü, dört dal eşitliği/temiz ağaç ve aynı commit Netlify dosya/rota eşliği gerektirir.

### 2026-11-12 — Furkan / Codex: dil uyumlu arama ve sıralama

- [x] Sahip: Furkan — Kaynak aramasında seçili dilin harf kurallarını kullan; Unicode birleşik karakter/case dönüşümünde özgün metni değiştirmeden doğru bölümü vurgula. Literal arama ve güvenli React metin gösterimi korunsun. Grapheme API’si olmayan eski tarayıcıda arama sürer; birleşik karakterde yanlış vurgu üretmek yerine metin özgün ve vurgusuz gösterilir.
- [x] Sahip: Furkan — Rapor ve arşiv başlık sıralamasını seçili dilin karşılaştırıcısına bağla; sayısal değerler ham sayıyla, eşit değerler kararlı ve kaynak sırası geri alınabilir kalsın.
- [x] Sahip: Furkan — Arşiv aramasına hazırlık incelemesi, hata veren ve kapsam dışında bırakılan belge adlarını ekle; mevcut başlık/hedef/işletme/kaynak araması ile tarih/durum filtreleri bozulmasın.

Kabul: ilgili negatif/pozitif regresyonlar ve dil değişimi; lint, birim/Functions/Python, derleme, entegrasyon ve retry kapalı tarayıcı kabulü. Son commit CI, secret kontrolü, dört dal eşitliği/temiz ağaç ve Netlify manifest/dosya/rota eşliği doğrulanır. Backend, veri saklama sözleşmesi, model ve analiz yayın kapıları değiştirilmez.

Yerel kabul: lint, 203 arayüz + 141 Functions, 45 Python, 15 yayın + 11 kaynak koruması + 5 günlük + 6 süreç ve 9 entegrasyon testi geçti. Tam tarayıcı paketi tek worker/sıfır retry ile 75 geçti; mevcut üç platform atlaması korundu. Önceki `cca6247` GitHub Quality koşusu 75 ilk geçişle başarılı ve bekleyen Netlify paketi 73 dosya/yedi rota üzerinden doğrulandı. Son yeni commit CI ve yeni paketin canlı eşliği teslimde ayrıca doğrulanır. Gerçek model kalite kabulü önceki sağlayıcı engeli nedeniyle kapalı kalır.

### 2026-11-12 — Furkan / Codex: kaynak inceleme doğruluğu ve tekrarlanabilir kabul

- [x] Sahip: Furkan — Kaynak penceresini sonuç/dayanak kimliğine bağla; eksik veya hash/konum eşleşmesi bozuk kaynakta çökmek ya da başka belgeyi dayanak göstermek yerine açıklayıcı durum sun. Kaynak değişiminde arama/sayfa/indirme işlemlerini izole et.
- [x] Sahip: Furkan — Çok sayfalı Excel kaynaklarını çalışma sayfası ve tablo şemasına göre ayır; farklı başlıklar altındaki satırları birleştirme. Dayanak sayfası varsayılan olsun; diğer tablolar açık seçimle, özgün satır kimlikleri ve altı dil/RTL ile incelenebilsin.
- [x] Sahip: Furkan — Yerel/CI Firebase test başlatıcısını kısa, koşuya özel geçici dizinle standartlaştır; alt süreç kodu/sinyali korunsun, temizlik yalnız sahip olunan dizine uygulansın. Başarı, hata ve kesilme testleriyle doğrula.
- [!] Sahip: Furkan — 12 Kasım tek sentetik backend kontrolü 93.359 ms içinde `timeout` (`functions/unavailable`) verdi; tekrar çağrı yapılmadı, geçici claim/hesap temizlendi. Engel: geçerli sağlayıcı yanıtı ve gerçek altı dilli kalite kabulü. Mevcut backend/Secret Manager hattını koru; ilk hatada dur, geçici kaynakları temizle. Sonuca göre gerçek kalite kabulünü açık tut ve ödeme/domain dışındaki ilk beta ile sonraki kapsamın kabul planını ayrı belgele; kapılar otomatik açılmasın.

Kabul: ilgili davranış regresyonları, lint/birim/Functions/Python/derleme, entegrasyon ve retry kapalı tarayıcı paketi; stage sonrası credential kontrolü, son commit CI, dört dal eşitliği/temiz ağaç ve canlı Netlify dosya/manifest/rota eşliği. Önceki günün son commit CI'ı 75 ilk geçiş ve üç mevcut platform atlamasıyla doğrulandı; bekleyen üretim yayını da dosya/rota eşliğiyle tamamlandı.

Yerel kabul: lint; 191 arayüz + 141 Functions, 45 Python, 15 yayın + 11 kaynak koruması + 5 günlük + 6 süreç testi; 9 entegrasyon ve tek worker/sıfır retry ile 75 tarayıcı testi geçti. Üç mevcut platform atlaması korundu. Canlı backend analiz kapısı salt okunur metadata ile `false` doğrulandı; yeni backend dağıtımı veya kapı değişikliği yapılmadı. Son commit CI ve aynı paketin canlı dosya/rota eşliği teslimde ayrıca doğrulanır. Üretim denetimi kökte 0, Functions tarafında 4 orta + 1 düşük; yüksek/kritik yok. Gerçek model kalite kabulü açık engeldir.

### 2026-11-11 — Furkan / Codex: rapor yaşam döngüsü ve gösterim doğruluğu

- [x] Sahip: Furkan — Tekil rapor ekranını kullanıcı/kayıt kimliğine bağla; silme/hazırlama yanıtı sayfa veya oturum değişince yeni ekranı yönlendirmesin, taslağı temizlemesin veya eski hata göstermesin. Aynı bağlamda çift işlem engellensin; sunucuda başlayan işin fiziksel iptali vaat edilmesin.
- [x] Sahip: Furkan — Rapor başlığının AI lease durumunu ortak hedefli saatle güncelle; süresi geçmiş yeni snapshot, sekmeye dönüş, yeni lease ve unmount senaryolarını sınayıp otomatik çağrı oluşmadığını doğrula.
- [x] Sahip: Furkan — Analiz tablosu seçimini kaynak/sayfa kimliğine bağla; yenilenen liste sırası seçimi değiştirmesin, kaldırılmış kaynak veya artık bulunmayan sütun gönderilmesin. Kullanıcı/kayıt ve deneme değişiminde eski form/sonuç korunmasın; başarısız işte izin verilen kapsam değişimi devam etsin.
- [x] Sahip: Furkan — Kaynak tablosunda eksik/geçersiz tutarı sıfır veya NaN'a çevirmeden göster; ölçülmemiş işlem süresini sıfır sayma, mevcut sayfa/satır sayaçlarını seçili dilde sun. Özgün kaynak değerleri ve hash/indirme yolu değişmesin.

Kabul: davranışa yönelik negatif/pozitif regresyonlar, altı dil/RTL/tema ve ilgili tarayıcı akışları; lint, birim/Functions, derleme ve kullanıcı akışı için entegrasyon/tam yerel paket geçer. Stage sonrası kaynak credential kontrolü, son commit CI'ı, dört dal eşitliği/temiz ağaç ve Netlify manifest/dosya/rota eşliği doğrulanır. Backend/model veya yayın kapıları bu kapsamda değiştirilmez; mevcut Gemini sağlayıcı engeli açık kalır.

Yerel kabul: lint, 181 arayüz + 141 Functions, 45 Python, 15 yayın + 11 kaynak koruması + 5 günlük ve 9 entegrasyon testi geçti; normal derleme başarılı. Son sabit tarayıcı koşusu tek worker/sıfır retry ile 75 geçti, 0 hata ve üç mevcut platform atlaması verdi. İlk koşunun satır kimliği binlik gruplaması uygulamada düzeltildi; test beklentisi gevşetilmedi. Storage geçici dizin kaybı ve uzun macOS Unix socket yolu yüzünden kesilen koşular kabul sayılmadı; son koşu kısa, özel geçici dizinde tamamlandı ve dizin temizlendi. Gemini/model çağrısı, backend dağıtımı ve yayın kapısı değişikliği yapılmadı. Son commit CI ve Netlify dosya/manifest/rota eşliği teslim aşamasında ayrıca doğrulanır.

### 2026-11-10 — Furkan / Codex: analiz kabulü ve teslim korumaları

- [!] Sahip: Furkan — Gemini'yi mevcut backend/Secret Manager hattından tek sabit sentetik çağrıyla yeniden sına. 10 Kasım tek kontrol 7.458 ms'de `busy` (`functions/unavailable`) döndü; tekrar çağrı yapılmadı, geçici claim ve hesap temizlendi. Engel: sağlayıcının geçerli yanıtı ve altı dilli gerçek kalite kabulü. İki yayın kapısı kapalı kalır; anahtar değiştirmek, model/şema kontrolünü gevşetmek veya otomatik tekrar yapmak çözüm sayılmaz.
- [x] Sahip: Furkan — Kökte ve Functions'ta bağımlılık uyarılarını uyumlu sürüm sınırları içinde azalt; zorlayıcı major/downgrade yapma, kalan uyarıların kapsamını açık kaydet ve temiz kurulumu/testleri doğrula.
- [x] Sahip: Furkan — Takip edilen kaynaklarda gerçek anahtar/token ve private-key materyali kalıplarını değer göstermeden reddeden yerel/CI kontrolü ekle; sentetik negatif testler, Git dışı ortam dosyaları ve build kontrolünün ayrı sorumluluğunu koru. Git alt süreçlerinin stderr'i açık pipe ile yakalanır; CLI seviyesinde sentetik bozuk Git yolu regresyonları bunu sınar. Operasyonel Git/dosya erişim hataları da credential biçimli dosya adlarını üst çağrıya taşımaz; okunamayan dosya ve kirli ağaç senaryoları sentetik regresyonla doğrulandı. Eski GitHub alert'inin yönetici erişimi gerektiren durumunu kapandı sayma.
- [x] Sahip: Furkan — Analiz ekranında lease/yeniden deneme süresini hedefli zamanlayıcıyla güncelle; yeni snapshot, sekmeye dönüş ve unmount davranışını doğrula. Süre dolunca otomatik model çağrısı yapılmasın veya gereksiz polling sürmesin.
- [x] Sahip: Furkan — Arşivde açık tarih filtresinin kayıt sınırı geçildiğinde snapshot beklemeden yenilenmesini sağla; boş sonuç ve toplam sayaç kapsamını koru.
- [x] Sahip: Furkan — Python için bağımsız, sabit tohumlu parasal/toplam/ortalama ve kaynak satırı regresyon setini genişlet; hesap doğrulamasını model çağrısından ayır.
- [x] Sahip: Furkan — Destek gönderiminde e-posta/mesaj sınırlarını servis sınırında doğrula; iptal edilmiş/geç tamamlanan isteğin yanlış başarı üretmesini önle ve test et.
- [x] Sahip: Furkan — Canlı kabul hesap/analiz kimliklerini her oluşturma adımından sonra Git dışı, özel izinli, atomik ve koşuya özel günlükte sakla; şifre/token kaydetme, eski yarım koşuyu yeni koşuyla ezme, temizliği yalnız doğrulanmış sonuçla işaretle. Beş negatif/pozitif günlük testi ve canlı kabul geçti; connectivity/preparation/tabular günlüklerindeki toplam dört sentetik hesap için Auth/Firestore/Storage yokluğu doğrulandı.
- [x] Sahip: Furkan — Kararsız tarayıcı kabulünü hata kanıtıyla ayır: sabit kaynaklarla yerel seri/retry kapalı tam koşuda 75 geçti, 0 hata ve üç mevcut platform atlaması vardı. İlk iki Linux CI, kopyalama testinde birer retry ile yeşil oldu; bunlar hatasız ilk geçiş sayılmaz. İkinci koşunun boş duyuru kaydı sonrasında canlı örneğin lazy modülü kontrollü tutuldu: URL yeni rotadayken eski rapor ve kopyalama düğmesi hâlâ görünürdü. Test artık URL yanında yeni rapora özgü başlığı/aktif sekmeyi bekler; aynı gecikme regresyonu, gerçek pano, URL/geçmiş ve kısa canlı bölgenin kaybolması korunur. Kontrollü modül gecikmesiyle masaüstü/mobil üçer tekrar retry kapalı geçti (6/6); bu düzeltmeyi içeren Linux tam koşusu da 75 ilk geçiş, 0 retry ve üç mevcut platform atlamasıyla tamamlandı. Timeout veya atlama gevşetilmedi; son teslim commit'inin CI'ı ayrıca izlenir.
- [x] Sahip: Furkan — Son uygulama kaynağında lint, 149 arayüz + 141 Functions, 45 Python, 15 yayın + 11 kaynak koruması + 5 günlük, 9 entegrasyon ve 75 tarayıcı kontrolü geçti; mevcut üç platform atlaması korundu. GitHub Quality başarılı, dört dal eşit ve ağaç temiz doğrulandı. Netlify'da 73 dosya/yedi rota eşliği ve canlı PDF/Word/Excel → geçmiş → izolasyon → kaynak silme kabulü geçti. Kapalı analiz ücretli iş ayırmadı ve model çağrısı yapmadı. Son kontrol betikleri ve kapanış notları aynı uygulama dosyalarıyla yeniden yayımlanır; son commit ve manifest eşliği teslimde doğrulanır.

Kabul: lint, kaynak koruması, birim/Functions/Python, derlemeler, ilgili tarayıcı/entegrasyon ve canlı hazırlık/kapalı-yayın kabulü geçer. Son commit GitHub Quality kontrolünden geçer; local/remote main/furkan eşit ve ağaç temiz olur. Netlify'da aynı build manifesti ve bütün dosyalar/rotalar doğrulanır. Provider, yönetici yetkisi veya sürüm geçişi bekleyen işler tamamlandı sayılmaz.

### 2026-11-09 — Furkan / Codex: bağımsız teslim incelemesi ve yayın kabulü

- [x] Sahip: Furkan — Mailleri commit/saat sırasıyla gerçek CI sonucu ile eşleştir; testlerdeki gerçek public Firebase yapılandırmasını sentetik veriyle değiştir. Üç eski hata pending Promise, son eski hata olmayan dist fixture'ıydı; sonraki `1a708e9` Quality koşusu 22:37'de başarılı tamamlandı. GitHub alert API erişimi 404; uyarı değeri public web yapılandırmasıyla eşleşir. Salt okunur API kısıtlama metadata'sında doğrudan Gemini API izni yok; backend Gemini sırrı sızıntısı doğrulanmadı. Alert'in kapandığı iddia edilmez, geçmiş force-push ile değiştirilmez.
- [x] Sahip: Furkan — Yayın paketine build sırasında commit/ağaç/etkin yapılandırma ve tüm dosya hash'lerini ekle; eski paket, açık kapı, eksik varlık, yanlış SPA içeriği ve geniş HTML normalizasyonunu reddeden salt okunur kabulü tamamla. 13 yerel yayın testi geçti; gerçek socket ile başlık/gövde timeout'u sınandı, manifest kendini hash'lemez ve provider sırrı içermez.
- [x] Sahip: Furkan — Geçmiş saatinin yeni snapshot sonrasında lease'i geciktirmemesini düzelt; indirme/hash/iptal davranışını ve bugünkü tüm arayüz değişikliklerini incele. Hash beklerken hesap değişimi/panel kapanması indirme yan etkisi oluşturmaz; ağ veya crypto fiziksel iptali garanti edilmez. 134 frontend + 141 Functions, 39 Python, 75 tarayıcı kontrolü geçti; mevcut 3 platform atlaması korundu. Gemini'ye yeni çağrı yapılmadı, backend analiz kapısı salt okunur metadata ile kapalı doğrulandı.

Kabul: final kaynakla yerel kalite kapıları, son commit'in GitHub Quality sonucu, yerel/uzak main/furkan eşitliği ve temiz ağaç doğrulanır; exact paket Netlify'da tüm sunulan dosyalar/yedi rota üzerinden karşılaştırılır. Secret değeri veya gerçek kullanıcı verisi kaydedilmez. Test temizliği metadata ile doğrulanır. Eski mailler son başarılı koşunun yerine değerlendirilmez.

### 2026-11-09 — Furkan / Antigravity: tablo analiz ayarları, kaynak indirme bütünlüğü, geçmiş tutarlılığı ve yayın doğrulaması

- [!] Sahip: Furkan — Sınırlı Gemini bulut bağlantı kontrolü: scripts/check-gemini-cloud.mjs ile tek sentetik kontrol yapıldı (95.690 ms); sağlayıcı `timeout` (`functions/unavailable`) yanıtı verdi. Tekrar deneme yapılmadı, geçici hesap ve geliştirici claim'i temizlendi (`cleaned: true`). Engel: sağlayıcı zaman aşımı ve gerçek model kalite kabulü; analiz kapıları kapalı tutuldu.
- [x] Sahip: Furkan — Analiz ayarlarını daha anlaşılır hale getir: tabular-analysis-panel.tsx içindeki seçimleri (dosya/sayfa, hesaplama konusu, ölçüm/kapsam) kısa dinamik kapsam özeti ve 3 mantıksal bölümle sun; wizard kurma, sayı biçimi/birimi gizleme, kullanıcı seçimini ezme, 6 dilde yerelleştir. Kapsam özeti kontrastı (text-foreground/85 ile >10:1, WCAG AA 4.5:1 üzerinde), taşma dayanıklılığı (min-w-0, truncate) ve sayım açıklaması (Python analizcisiyle uyumlu boş olmayan dolu satırlar) doğrulandı.
- [x] Sahip: Furkan — Özgün dosya indirmesinde içerik bütünlüğü: indirme öncesi indirilen baytların SHA-256 değerini Web Crypto API ile hesaplayıp rapor kaynağı hash'i ile doğrula; eşleşmeyen dosyayı indirme, güvenli yerelleştirilmiş hata göster, oturum (auth.currentUser) ve kaynak değişiminde unmount durumunda indirmeyi AbortController ile anında iptal et ve izole et, nesne URL'lerini temizle, tipli DownloadError sınıfı ve regresyon testleri doğrulandı.
- [x] Sahip: Furkan — Geçmişte etiket, filtre ve sayaç tutarlılığı: analysisDisplayStatus ve history-view arasındaki uyumsuzluğu gider; etiket, renk, filtre ve sayaç için tek durum türetme mantığı (`resolveAnalysisState`) kur, süresi dolmuş lease ve deneme hakkı tükenmiş (attempts >= maxAttempts) işleri doğru sınıflandır, geçerli çalışan işi son denemesinde erken başarısız gösterme, açık geçmiş ekranında lease dolumunu tek zamanlayıcı ve visibilitychange ile reaktif güncelle, regresyon testleri doğrulandı.
- [x] Sahip: Furkan — Tekrarlanabilir yayın ve yayın doğrulama: doğrulanmış commit/dist ilişkisi, build provenance/manifest, eksiksiz public Firebase ayarları, backend secret sızıntı taraması, kapalı analiz kapısı kontrolü ve canlı asset SHA-256 karşılaştırması ile 7 SPA rotası (/, /ornek-rapor, /ornek-rapor/musteri-deneyimi, /app/new-analysis, /app/history, /app/settings, /app/plan) doğrulamasını scripts/verify-release.mjs betiğiyle standart, kirli ağaçta reddeden bir kabul kapısına dönüştür. Negatif test paketi (scripts/verify-release.test.mjs) ile doğrulandı.

Kabul: Gemini bağlantısı tek sentetik çağrıyla denenmeli, ilk hatada durdurulup hata kategorisi belgelenmeli ve analiz kapıları kapalı kalmalı. Analiz ayarları wizard olmadan kapsam özeti sunmalı; sayı biçimi/birim görünür kalmalı, 6 dilde çalışmalı. İndirme işlemi SHA-256 bütünlüğü sağlamalı, oturum ve kaynak değişimine dayanıklı olmalı. Geçmişteki etiket, filtre ve sayaçlar tekil mantıkla eşleşmeli, süresi dolmuş lease ve başarısız işler doğru ayrılmalı. Yayın doğrulama akışı doğrulanmış commit ve dist eşliğini, secret sızıntısızlığını ve Netlify SPA rotalarını kanıtlamalı. Lint, birim, Functions, Python, entegrasyon ve yerel testler geçmeli; main/furkan eşitlenip Netlify yayını tamamlanmalı.

### 2026-11-06 — Furkan / Codex: canlı analiz kabulü ve hata dayanıklılığı

- [!] Sahip: Furkan — Mevcut Secret Manager akışıyla sınırlı sentetik Gemini bağlantısını ve altı dilli CSV/XLSX kabulünü yeniden dene; kaynak/sayı ve insan kalite kapısı geçerse backend/arayüz analiz kapılarını aç. 6 Kasım kontrolleri `timeout` ve son LOW/90 saniyelik denemede `busy` verdi. Hesap/claim temizliği doğrulandı. Engel: sağlayıcının yanıt vermesi ve gerçek model kalite kabulünün geçmesi; açılış kapıları kapalı.
- [x] Sahip: Furkan — Geçici sağlayıcı yoğunluğu ile zaman aşımını güvenli hata türlerine ayır; kısa manuel yeniden deneme beklemesini sunucuda uygula, otomatik ücretli tekrar yapma. Altı dil ve önceki kayıtlar korundu; 30 saniye dolmadan rezervasyon oluşmadığı ve süre dolunca otomatik model çağrısı yapılmadığı doğrulandı. İş oluşmadan reddedilen çağrının sessiz kalması da düzeltildi.
- [x] Sahip: Furkan — Kaynak panelindeki oturumlu özgün belge indirmesinde bekleme, tekrar tıklama ve hata/yeniden deneme deneyimini tamamla; Kaynak değişiminde eski yanıt yalıtıldı; hızlı çift tıklama, güvenli hata, açık tekrar ve İngilizce eylem testleri geçti.

Kabul: ham sağlayıcı hatası/anahtar/belge metni loglanmaz. Bekleme sırasında deneme ve kota rezervasyonu oluşmaz; sağlayıcı dışındaki kalıcı hatalar yoğunluk gibi sınıflanmaz. İndirme klavye, tema ve azaltılmış hareketle çalışır; başarısızlık sessiz kalmaz, kapatılmış panelde geç yanıt state yazmaz. Lint, birim, Functions/frontend derlemeleri, ilgili entegrasyon/tarayıcı ve canlı hazırlık kabulü geçer; main/furkan yerel/uzak eşitlenir, GitHub Quality ve Netlify son sürümü doğrulanır.

Yerel doğrulama: 111 frontend + 141 Functions, 39 Python, 9 entegrasyon ve 75 tarayıcı kontrolü geçti; mevcut 3 platform atlaması korundu. Son hata gösterimi değişikliğinden sonra ilgili tablo/rapor paketi masaüstü/mobil 6/6 tekrar geçti. Kapalı canlı derlemede ilk açılış 324.010 gzip bayt; 409.600 bayt bütçesinin altında. Model değişimi, otomatik ücretli tekrar veya secret taşıma yapılmadı.

### 2026-11-05 — Furkan / Codex: ilk gerçek tablo analizi

- [!] Sahip: Furkan — CSV/XLSX için kullanıcı tarafından seçilen tablo, ölçüm, toplama yöntemi ve sayı biçimiyle Python hesaplarını ve kaynaklı Gemini yorumunu bağla. Kod, Linux worker ve yerel hesap kabulü geçti; gerçek Gemini `503 / capacity` döndüğünden canlı yorum kalitesi doğrulanamadı. Beklenen: sağlayıcının yanıt vermesi, altı dilli sentetik kabul ve insan değerlendirmesi.
- [~] Sahip: Furkan — Gerçek sonucu ortak rapor bileşenleri, kaynak incelemesi ve özel geçmiş kaydıyla birleştir. Demo kabulü ve tam tutar/indirme kontrolleri geçti; gerçek model raporuyla browser kabulü yukarıdaki dış servis engeline bağlı. İki örneğe altı dilde sade, açılır keşif rehberi eklendi.
- [x] Sahip: Furkan — Atomik tekilleştirme, kullanıcı/proje deneme sınırları, süre bütçeleri, açık hata/manuel tekrar ve silme yarışı korumalarını ekle. Kapalı backend, ücretli iş rezerve etmeden reddeder; arayüz hazırlık raporunu korur. Demo yaşam döngüsü ve gerçek kapalı-yayın kabulü doğrulandı.
- [!] Sahip: Furkan — Yerel kalite kapıları, GitHub main/furkan eşitliği ve Netlify sürümünü doğrula; tam analiz kabulü sağlayıcı kapasitesi ve yukarıdaki canlı kalite kapısına bağlıdır. Onaylı özel Cloud Run/Functions dağıtıldı. Yayın gerçek analizi kapalı tutar; gerçek model kalite kabulü tamamlanmış sayılmaz.

Kabul: Python işçisi yalnız IAM ile çağrılmalı; Gemini anahtarı yalnız backend Secret Manager'da kalmalı. Sayısal alan/birim tahmin edilmez; eksik/bozuk ölçüm sıfır yapılmaz. Model metrikleri ve bilinmeyen kaynaklar reddedilir. Yenileme, tekrar çağrı, kullanıcı izolasyonu, hata ve silme yarışı test edilir. Gerçek müşteri verisi kullanılmaz. İlk kapsam CSV/XLSX'tir; diğer biçimlerin hazırlığı korunur. Gerçek Gemini yanıtları hesap/kaynak ve insan kalite kapısından geçmeden genel analiz açılışı yapılmaz; örnek rapor bu kabulün yerine geçmez.

Doğrulama: lint, frontend/Functions derlemeleri, 106 arayüz + 134 Functions testi, 39 Python testi ve 8 demo entegrasyon kontrolü geçti. Son dondurulmuş tarayıcı paketinde 75 senaryo geçti; mevcut 3 platform senaryosu atlandı. Masaüstü/mobil, altı dil, tema/Glass, RTL, erişilebilirlik, kaynak/indirme ve azaltılmış hareket kapsandı. Demo gerçek Python kullanır; model taklidi canlı Gemini başarısı sayılmaz. Parasal kartlar tam tutarı ve kuruşları korur. Kapalı canlı derlemede ilk açılış 323.326 gzip bayt; 400 KiB bütçesinin altında. Üretim denetimi kökte 0, Functions'ta 4 orta; yüksek/kritik yok.

Bulut kabulü: kullanıcı yeni Cloud Run/build kaynakları, ayrı runtime kimliği ve kaynak bazlı IAM kapsamını açıkça onayladı. Cloud Build içinde ağsız/1 GiB/tek CPU Linux kabulü geçti; gerçek image digest, runtime hesabı, max instance/eşzamanlılık, özel IAM ve özel build bucket ayarları tekrar okundu. Python runtime hesabının proje/secret rolü yoktur. Mevcut backend hesabının önceden var olan Editor rolü değiştirilmedi; ayrı daraltma işi olarak değerlendirilmelidir. Functions kaynak arşivine `.env*`/`.secret.local` alınmadığı ve runtime ortamında Gemini anahtarı bulunmadığı doğrulandı. Canlı PDF/DOCX/XLSX hazırlığı, geçmiş/yenileme, hesap izolasyonu ve kaynak silme geçti. Gerçek model denemeleri ile minimal bağlantı kontrolü başarısız kaldı; tamamlanmış model yanıtı/kalite puanı/maliyet ölçümü raporlanmaz. Sentetik hesaplar/dosyalar silindi, geçici teşhis claim'i kaldırıldı; global maliyet sayaçları korunur.

Yayın kararı: `INCAGEN_TABULAR_ANALYSIS_ENABLED` backend'de, `VITE_TABULAR_ANALYSIS_ENABLED` arayüzde **kapalıdır**. Canlı kapalı-yayın kabulü, rezervasyon/model çağrısı oluşmadan reddi ve hazırlık ekranını doğruladı. Engelin nedeni ve sonraki kabul adımları [tablo analizi rehberinde](docs/TABULAR-ANALYSIS.md#yayın-kapısı-ve-canlı-kabul) tutulur. Kullanıcıya yeni anahtar girişi istenmez; anahtar yerel ortama indirilmedi. Mevcut belge hazırlığı ve örnek raporlar korunur.

### 2026-11-02 — Furkan / Antigravity: kimlik geçiş ekranı etkileşim ve dış tıklama düzeltmesi

- [x] Sahip: Furkan — Google veya e-posta ile giriş onaylandığında arka plandaki formu ve butonları DOM'dan kaldır; geçiş ekranında (`AuthSuccessTransition`) boş alanda fare gezinirken alttaki butonun ("Google ile giriş yap") hover olmasını ve boş alana tıklayınca dış tıklama (`useOutsideDismiss`) yüzünden modalın kapanıp ana ekrana atmasını önle. Geçiş ekranını tam ekran portala taşı; geçiş sırasında dış tıklama ve Escape ile modal kapanmasını devre dışı bırak.

Kabul: Başarılı giriş sonrasında form unmount olmalı, arka plandaki hiçbir buton veya tooltip fare etkileşimi almamalı. Geçiş ekranında boşluğa tıklamak veya Escape tuşuna basmak modalı kapatmamalı; ilerleme çubuğu ve hazırlık mesajları tamamlanınca doğrudan hedef çalışma alanına (`/app/new-analysis`) yönlenmeli. Lint, birim testleri, derleme ve CI kontrolleri geçmeli; yerel/uzak main/furkan eşitlenmeli ve Netlify yayını güncellenmeli.

Doğrulama: `AuthCard` başarılı girişte formu unmount ederek doğrudan `AuthSuccessTransition` döner. `AuthSuccessTransition` `createPortal(..., document.body)` ile tam ekrana taşındı ve olay yayılımı durduruldu. `AuthModal` geçiş durumunda `useOutsideDismiss`'i devre dışı bırakır (`open && !authenticated`). 104 frontend + 123 Functions testi geçti; `auth-modal.test.tsx` ve `auth-card.test.tsx` geçiş sırasındaki tıklama korumasını ve form unmount davranışını doğrular. Lint ve iki derleme başarılı.

### 2026-11-02 — Furkan / Codex: canlı kabul ve ilk analiz bağlantıları

- [x] Sahip: Furkan — Kullanıcının Secret Manager'a girdiği Gemini anahtarının backend servis hesabıyla erişimini ve canlı `gemini-3.8-flash` bağlantısını sabit sentetik bir çağrıyla doğrula; anahtarı Git, frontend ve Netlify'dan uzak tut, geçici test yetkilerini temizle.
- [x] Sahip: Furkan — Yerel arayüz ve gerçek Netlify yayını üzerinden sentetik PDF/DOCX/XLSX hazırlama, geçmiş/yenileme, kaynak silme ve iki hesapla izolasyon kabulü tamamlandı. Kullanıcının açık onayıyla Auth-only sınırı kaldırıldı.
- [x] Sahip: Furkan — Google girişinin normal tarayıcı kabulü kullanıcı tarafından doğrulandı. Otomasyon/hata ayıklama penceresinde dönüşün takılması ayrı sınır olarak kaydedildi; normal çalışan giriş kodu değiştirilmedi.
- [x] Sahip: Furkan — Gemini backend adaptörü ve sınırlı bağlantı kontrolünü ekle; anahtar yalnız sunucuda saklansın ve son giriş kullanıcıya kalsın. Sahte sağlayıcı testleri ile gerçek ücretli çağrı kabulü açıkça ayrılsın; kullanıcı belgeleri bağlantı kontrolünde gönderilmesin.
- [x] Sahip: Furkan — İzole Python ortamını ve PDF/Word/Excel/metin extraction temelini kur; kaynak hash/konumlarını koruyan örneklerle doğrula. Mevcut TypeScript hazırlama hattını ve sonuç sözleşmesini bozma; OCR ve üretim Python işçisi dağıtımını tamamlanmış sayma.

Kabul: Eksik anahtarda güvenli hata, yetki/maliyet sınırları, zaman aşımı ve geçersiz sağlayıcı çıktısı test edilmeli. Python bağımlılıkları yeniden kurulabilir olmalı, sentetik extraction testleri geçmeli. Lint, birim, Functions/frontend derlemesi, entegrasyon ve tarayıcı kontrolleri başarılı olmalı; doğrulanan değişiklikler commit/push, main/furkan eşitlemesi ve Netlify yayınıyla teslim edilmeli. Gerçek Google hesabı veya Gemini anahtarı bekleyen kabul açık kalmalı.

Doğrulama: 103 uygulama + 123 Functions testi, 15 Python extraction/sözleşme testi ve 5 emülatör entegrasyon kontrolü geçti. Yerel arayüzden ve sonra gerçek Netlify yayını üzerinden iki sentetik hesap ve PDF/DOCX/XLSX ile hazırlama → geçmiş/yenileme → erişim reddi → silme akışı geçti; Auth hesapları, Firestore kaydı ve ham/türetilmiş Storage artefaktlarının yokluğu metadata üzerinden doğrulandı. 69 tarayıcı senaryosu tamamlandı (bir mobil pano senaryosu tekrarda geçti), mevcut 3 platform senaryosu atlandı; ilgili pano kontrolü üç bağımsız masaüstü/mobil turda ayrıca 6/6 geçti. Standart/Functions ve canlı derlemeler başarılı; SDK/anahtar frontend paketine girmiyor. Gemini teşhisi canlıda oturumsuz ve normal kullanıcı erişimini reddetti. Kullanıcının açık onayıyla Auth-only sınırı kaldırıldı. Anahtar girilmedi; gerçek Gemini çağrısı yapılmadı.

Sonraki canlı bağlantı kabulü (2 Kasım): Kullanıcı anahtarı doğrudan Secret Manager'a girdi. Tek secret kapsamındaki okuma rolü gerçek Functions servis hesabına verildi; secret herkese açık değil. Geçici sentetik geliştirici hesabıyla gerçek backend → Secret Manager → `gemini-3.8-flash` çağrısı 200/`ok` döndü (10,3 saniye); oturumsuz 401, normal kullanıcı 403, serbest prompt 400 ve hızlı tekrar 429 doğrulandı. Anahtar değeri yerel teste indirilmedi. Test hesabı, claim, oturumlar ve kişisel teşhis kaydı temizlendi; proje günlük sayacı doğru biçimde korundu. Kullanıcı belgeleriyle otomatik AI analizi ve analiz kalitesi kabulü halen sonraki aşamadır. [Ayrıntılar](docs/GEMINI.md).

### 2026-10-30 — Furkan / Codex: özgün temaya dönüş

- [x] Sahip: Furkan — İki renk denemesini kaldır; özgün mor paleti, logo, grafik ve Klasik/Glass yüzeylerini geri getir. Kullanıcının beğendiği ortalanmış ana sayfa yerleşimi ve yatay üç adım korunmalı; ürün akışı ve iş mantığı değişmemeli.

Kabul: Ana sayfa dışındaki uygulama dosyaları ve README görselleri renk denemelerinden önceki sürümle eşleşmeli; ana sayfanın yalnız yerleşimi korunmalı. Açık/koyu, Klasik/Glass, mobil/RTL, erişilebilirlik ve geri gezinme doğrulanmalı. Lint, birim testleri, derlemeler ve ilgili tarayıcı kontrolleri geçmeli; yerel/uzak main/furkan ve Netlify son sürümle eşitlenmeli.

Doğrulama: Ana sayfa dışındaki bütün uygulama, tema ve test dosyaları ile 10 README görseli `e52b6cd` sürümüyle birebir eşleşir. Ana sayfanın olay işleyicileri ve effect'leri de değişmedi. Lint, 103 uygulama + 104 Functions testi, standart/Auth önizleme derlemeleri, 69 tarayıcı senaryosu ve 4 entegrasyon kontrolü geçti; platforma uygulanmayan mevcut 3 senaryo atlandı. Dört mod/görünüm, mobil Arapça, axe, taşma ve örnek rapordan ana sayfaya geri dönüş ayrıca doğrulandı.

### 2026-10-30 — Furkan / Codex: gece siyahı, elektrik mavisi ve turuncu arayüz denemesi (iptal)

- [x] Sahip: Furkan — Gece siyahı/elektrik mavisi/turuncu kimliğini merkezî palete uygula; ana sayfayı daha açık bir görsel hiyerarşiyle yeniden düzenle, çalışma alanı ve rapor yüzeylerini aynı kimliğe taşı. Liquid Glass, açık/koyu mod, altı dil ve erişilebilirlik korunmalı; iş mantığı ve yayın modu değişmemeli.

Kabul: Yeni ana sayfa düzeni, duyarlı yerleşim, kontrast, klavye, azaltılmış hareket/saydamlık, grafik/legend eşliği ve mevcut kullanıcı akışları doğrulanmalı. Lint, birim testleri, derlemeler ve ilgili tarayıcı kontrolleri geçmeli; README görselleri yenilenmeli. Yayın AGENTS.md içindeki Git eşitliği, temiz ağaç, GitHub Quality ve Netlify dosya eşliği kontrollerine tabidir.

Doğrulama: Lint, 103 uygulama + 104 Functions testi ve frontend/Auth önizleme derlemeleri geçti. Ana tarayıcı paketinde 77 senaryo geçti; platforma uygulanmayan mevcut 3 senaryo atlandı. Gece navigasyonuna eklenen dört görünüm kontrast kontrolü masaüstü/mobilde ayrıca 2/2 geçti; 4 entegrasyon kontrolü başarılı. Giriş/kayıt ve analiz/plan/ayarlar/geçmiş ekranları dört görünümde axe ile tarandı; mobil Arapça ve rapordan geri dönüş doğrulandı. 10 README görseli yenilendi, iki üretim bağımlılık denetimi 0 uyarı verdi. İlk açılış 308.143 gzip bayt; 400 KiB bütçesi, iş mantığı ve Auth-only yayın sınırı korundu.

### 2026-10-30 — Furkan / Codex: derin mavi, beyaz ve pembe tasarım denemesi (iptal)

- [x] Sahip: Furkan — Derin mavi/beyaz ana paleti ve ölçülü pembe vurguyu bütün ekranlara, marka işaretine ve grafiklere uygula; Liquid Glass yüzeylerini aynı kimlikle yenile. İş mantığı, veri, rotalar, kimlik doğrulama, taslak ve canlı yayın modu değişmemeli.

Kabul: Açık/koyu ve Klasik/Glass görünümleri, masaüstü/mobil, altı dil/RTL, klavye odağı, grafik/legend eşliği, azaltılmış hareket/saydamlık ve okunabilirlik doğrulanmalı. README görselleri yeni tasarımla yenilenmeli. Lint, birim, frontend derlemesi ve ilgili tarayıcı kontrolleri geçmeli. Yayın, AGENTS.md içindeki branch eşitliği ve temiz çalışma ağacı kuralına, GitHub Quality kapısına ve Netlify dosya eşliği kontrolüne tabidir.

Doğrulama: Lint, 103 uygulama + 104 Functions testi, frontend/Auth önizleme derlemeleri, 4 entegrasyon ve 77 masaüstü/mobil tarayıcı senaryosu geçti; platforma uygulanmayan mevcut 3 senaryo atlandı. Marka paneli ve giriş/kayıt için dört mod/görünümde yeni axe kontrolleri eklendi; analiz, plan, ayarlar ve geçmiş de dört görünümde tarandı. Grafik/legend renkleri gerçek SVG çizimi ve mobil tema geçişinde eşleşti. README için 10 görsel yenilendi; iki üretim bağımlılık denetimi 0 uyarı verdi. İlk açılış 307.995 gzip baytla 400 KiB bütçesinin altında. İş mantığı, kaynak veriler, backend ve Auth-only yayın modu değişmedi.

### 2026-10-30 — Furkan / Antigravity: canlı belge hazırlığı, Google girişi, başlık önerisi ve rapor paylaşımı

- [x] Sahip: Furkan — Canlı belge hazırlama akışını doğrula: Canlı Firebase backend'inde (`incagen-eeef4`) sentetik PDF, DOCX ve XLSX ile doğrudan backend çağrısı akışı (giriş → çalışma oluşturma → yükleme → hazırlama → geçmiş → silme → kota/idempotency) doğrulandı; yayın arayüzü kabulü 2 Kasım teslimatında tamamlandı; kullanıcının açık onayıyla Auth-only sınırı kaldırıldı.
- [x] Sahip: Furkan — Google ile gerçek girişin canlı kabulü: Firebase Identity Toolkit REST API üzerinden Google OAuth sağlayıcısının aktifliği ve yetkili alan adları (`incagen.netlify.app`, `localhost:5173`) doğrulandı (200 OK); sağlayıcı/yapılandırma kontrolü geçti; normal tarayıcı kabulü 2 Kasım tarihinde kullanıcı tarafından doğrulandı, otomasyon sınırı ayrı kaydedildi.
- [x] Sahip: Furkan — Analiz başlığına ilk seçilen dosya adından sade, okunabilir başlık önerisi ekle: uzantı temizleme, ayraç/boşluk düzenleme, kullanıcı metnini ezmeme, tek tıkla kabul kontrolü, altı dilde doğal metinler ve birim/bileşen testleri.
- [x] Sahip: Furkan — Örnek raporun mevcut görünümünü paylaş ("Bağlantıyı kopyala"): ticari ve müşteri deneyimi raporlarında rapor türü, seçili dönem ve aktif açık bölüm çapasını URL'de koru; kopyalama geri bildirimi ve fallback sun, tarayıcı geçmişini bozma, e2e/birim testleriyle doğrula.

Kabul: Sentetik PDF, DOCX ve XLSX dosyaları gerçek backend üzerinde ayrıştırılmalı, Firestore ve Storage kaynakları doğru oluşmalı ve kaynaklarıyla silinmeli; kota ve idempotency korunmalı. Doğrudan backend çağrısı testleriyle tarayıcıdan uçtan uca kullanıcı testi ayrı tutulmalı; arayüz kabulü tamamlanana kadar Auth-only koruması korunmalı. Google sağlayıcısı canlı alan adı ve localhost'ta yetkili olmalı, ayarlarda parola bağlantısı yalnız Google kullanan hesapta gizlenmeli; gerçek hesap testi yapılmadan tam kabul verilmemeli. Başlık önerisi dosya adını harici servise göndermeden sadeleştirmeli, kullanıcı girdisini ezmemeli, 6 dilde çalışmalı. Rapor paylaşımı ana sayfa → ticari → müşteri deneyimi → geri → ana sayfa geçmişini ve dönem/bölüm adreslerini korumalı. Lint, 103 uygulama + 104 Functions testi, build (400 KB altı), Java 21 emülatör entegrasyon (4/4) ve yerel Playwright testleri (72 senaryo) geçmeli; git senkronizasyonu ve Netlify canlı yayını tamamlanmalı.

Doğrulama: Canlı Firebase (`incagen-eeef4`) üzerinde sentetik testlerle doğrudan backend hazırlığı, kaynak silimi ve 2 analizlik Free kota sınırı kanıtlandı; web arayüzü kabulü yapılmadığı için Auth-only koruması açık bırakıldı (`VITE_AUTH_ONLY_PREVIEW=true`). Google OAuth REST kontrolü 200 OK ile doğrulandı (sağlayıcı yapılandırması tamam, gerçek hesap kabulü bekliyor). Başlık önerisi için 6 birim ve 16 bileşen testi geçti. Paylaşım düğmesi için 3 birim ve tam Playwright e2e gezinme testi geçti. `npm run lint` (0 hata), `npm run test:run` (207/207 pass), `npm run build` (300 KB gzip), `npm run test:integration` (4/4 pass) ve `npm run test:local` (72/72) başarıyla tamamlandı.

### 2026-10-29 — Furkan / Codex: örnek rapordan geri dönüş

- [x] Sahip: Furkan — Örnek rapor türleri arasında geçişi aynı geçmiş kaydında tut; ana sayfadan açılan örnekte tarayıcının geri tuşu doğrudan ana sayfaya dönmeli. İleri gezinme, rapor bölüm geçmişi ve çalışma alanı gezinmesi korunmalı.

Kabul: Masaüstü ve mobilde ana sayfa → ticari örnek → müşteri deneyimi → geri → ana sayfa akışı, ileri dönüş ve tekrarlı sekme geçişi doğrulanmalı. Lint, birim testleri, derlemeler, entegrasyon ve tarayıcı kontrolleri geçmeli; yerel/uzak main/furkan ile Netlify aynı sürüme gelmeli.

Doğrulama: Lint, 93 uygulama + 104 Functions testi, frontend ve Auth önizleme derlemeleri, 4 entegrasyon ve 67 masaüstü/mobil tarayıcı senaryosu geçti; platforma uygulanmayan 3 senaryo atlandı. Yeni test gerçek tarayıcı Geri/İleri, yenileme ve tekrarlı örnek türü geçişini iki ekran boyutunda doğrular.

### 2026-10-29 — Furkan / Codex: tutarlı rapor ve çalışma alanı deneyimi

- [x] Sahip: Furkan — İki örnek raporda ortak başlık, genişlik ve hizalama kullan; ana sayfanın ekran görüntülü ürün önizlemesini kaldır, örnek rapor bağlantısını koru.
- [x] Sahip: Furkan — Liquid Glass görünümünü belirgin renk derinliği, cam kenarları ve saydam yüzeylerle ayrıştır; iki modda okunabilirliği, azaltılmış saydamlığı ve mobil performansı koru.
- [x] Sahip: Furkan — Desteğe iki odaklı konu ve iki açıklayıcı yardım sorusu ekle; altı dil, taslak, teslimat ve kişisel destek sınırını koru.
- [x] Sahip: Furkan — Ana sayfa, plan, rapor ve navigasyondan açılan analiz ekranını her zaman baştan göster; rapor bölüm adresleri, geri/ileri ve dosya taslağı korunmalı.

Kabul: Rapor genişlikleri masaüstü/mobil/RTL'de aynı olmalı; landing'de ekran görüntülü önizleme olmamalı. Glass seçimi ilk bakışta fark edilmeli, hareket zorunlu olmamalı ve erişilebilirlik taraması iki mod/görünümde geçmeli. Yardım ve konu seçenekleri beşer öğeyle sınırlı kalmalı. Kaydırma düzeltmesi hiçbir içeriği gizlememeli veya yeni analiz başlatmamalı. Lint, birim, derleme ve ilgili entegrasyon/tarayıcı kontrolleri geçmeli; local/remote main/furkan eşit, çalışma ağacı temiz, CI başarılı ve Netlify aynı sürüm olmalı.

Yerel doğrulama: Lint, 93 uygulama + 104 Functions testi, frontend/Functions ve Auth önizleme derlemeleri, 4 entegrasyon ve 65 masaüstü/mobil tarayıcı senaryosu geçti; platforma uygulanmayan 3 senaryo atlandı. Altı dil, RTL, rapor bölüm adresleri ve geri/ileri akışı mevcut paketle korundu. İki mod × iki görünümde axe ve taşma taraması, gerçek ekran görüntülerinde Glass farkı ve azaltılmış saydamlık kontrolü geçti. README için 10 görsel yeniden üretildi; iki üretim bağımlılık denetimi 0 uyarı verdi.

### 2026-10-29 — Furkan / Codex: yayın öncesi bağımlılık düzeltmesi

- [x] Sahip: Furkan — Üretim denetimindeki yeni re2js kaydını Firestore SDK'sının uyumlu alt bağımlılık düzeltmesiyle gider; Tarık'ın tamamlanan arayüzü için kalite kapısını ve yayını doğrula.

Kabul: SDK ana sürümü, ürün davranışı ve Auth önizleme sınırı değişmemeli; grafik prototipi ayrı kalmalı. Üretim denetimleri, lint, birim testleri, derlemeler ve ilgili kullanıcı akışı kontrolleri geçmeli. Yerel/uzak main ve furkan aynı commit olmalı; Netlify doğrulanmış yayınla eşleşmeli.

Doğrulama: Firestore SDK 4.17.2 korunarak re2js 2.8.6 → 2.9.1 güncellendi; ürün kodu değişmedi. İki üretim denetimi 0 uyarı verdi. Lint, 91 uygulama + 104 Functions testi, frontend/Functions ve Auth önizleme derlemeleri, 4 entegrasyon ve 59 masaüstü/mobil tarayıcı senaryosu geçti; platforma uygulanmayan 3 senaryo atlandı. Tam geliştirme denetimindeki 7 orta önem kaydı test rehberinde tarihlendi; CI eşiği değiştirilmedi.

### 2026-10-28 — Tarık / Claude: arayüz yenilemesi

- [x] Sahip: Tarık — shadcn temelini, eksik tasarım tokenlarını ve `@` yol takma adını ekle; mevcut düğme varyantlarını koru.
- [x] Sahip: Tarık — Geist ve Arapça fontu projeden sun; Türkçe, RTL yazım taşma kontrollerini koru.
- [x] Sahip: Tarık — Açık/koyu/sistem modu ile Klasik/Liquid Glass görünümünü tek tema menüsünde sun; varsayılan Klasik kalsın.
- [x] Sahip: Tarık — Dil, geçmiş filtreleri ve destek konusu seçimlerini temaya uyan erişilebilir shadcn kontrollerine taşı.
- [x] Sahip: Tarık — Panelleri ortak yüzey bileşenine topla; web-design-guidelines bulgularını landing, kimlik, ayarlar, geçmiş ve rapor ekranlarında gider.
- [!] Sahip: Tarık — Grafiklerde shadcn/Recharts prototipini ECharts ile boyut ve davranış açısından karşılaştır; geçiş Furkan'ın M4 görevi ve FLOW mimari kararı nedeniyle onayına bağlıdır. Prototip yerel `recharts-prototype` dalında hazır: dört grafik tipi, token renkleri, geç başlatma, azaltılmış hareket, veri tablosu ve kaynak tıklaması korunur; grafik paketi 189.065 → 115.913 gzip bayt, `/ornek-rapor` 433.917 → 364.685, müşteri deneyimi rotası 270.867 → 201.675; ilk açılış değişmez. Rapor/yerelleştirme tarayıcı testleri ve axe geçer. Engel: Furkan'ın ECharts kararını değiştirme onayı; onayla dal `main`e alınır, FLOW mimari bölümü güncellenir ve görseller yeniden üretilir.
- [x] Sahip: Tarık — Rapor tablolarını shadcn tablolarına taşı, gerekli yerlerde sıralama ekle; Motion hareketlerini sade ve azaltılmış harekete uyumlu tut. Aylık performans ve kanal ekonomisi tabloları shadcn Table ile `aria-sort` destekli sıralanır (12–3 satır için TanStack yerine ~1 KB yardımcı); sayfa ve geçmiş kartı girişleri yalnız opaklıkla belirir, `transition-all` kaldırıldı.
- [x] Sahip: Tarık — Sentetik örneklerden ekran görüntüsü üret; README ve giriş öncesi landing önizlemesinde kullan. `npm run screenshots` 10 README (42–61 KB) ve 6 landing (30–40 KB) webp görseli üretir; landing önizlemesi seçili moda göre tek görseli gecikmeli yükler.

Durum (2026-10-28, ilk beş görev): Radix Select/DropdownMenu/Tooltip/Checkbox, Card/Table/Badge/Skeleton ve `glass:` Tailwind varyantı eklendi; Geist, Geist Mono ve Noto Sans Arabic `unicode-range` ile yalnız gerektiğinde iner. Tema menüsü mod (açık/koyu/sistem) ve görünümü (Klasik/Liquid Glass) ayrı saklar, `theme-color`'ı günceller ve açılıştan önce uygulanır; azaltılmış saydamlıkta ve `backdrop-filter` yokken yüzeyler opaklaşır. Dil, geçmiş filtreleri, destek konusu ve seçim kutuları tema uyumlu kontrollere taşındı; açık liste varken dış tıklama ve Escape modalı/diyaloğu kapatmaz. 30 panel ortak `surface` yüzeyine bağlandı; landing'e içeriğe geç bağlantısı, ayarlara ad/yazım denetimi ve ikon gizleme, diyaloglara kaydırma sınırı eklendi; geçmiş ipucu RTL'de ortalandı. Dil ve tema menüleri lazy yüklenir: ilk açılış 292.286 → 294.096 gzip bayt (menüler ilk pakette kalsaydı 332.379). Lint, 91 uygulama + 104 Functions testi, build, Netlify derlemesi ve 53 + 4 yeni masaüstü/mobil tarayıcı senaryosu geçti; dört kombinasyonda axe ihlali yok. Yük altındaki bir yerel koşuda 3 mobil senaryo 5 saniyelik sayfa geçişi beklemesini aştı; tekrar koşuda ve yalnız mobil koşuda hepsi geçti.

Kabul: İlk açılış JS'i 400 KiB gzip bütçesinde kalmalı; rapor rotasının lazy paketleri önce/sonra ölçülmeli. İki mod × iki görünümde WCAG A/AA taraması, klavye odağı, mobil taşma, RTL ve azaltılmış hareket/saydamlık korunmalı. Mevcut kimlik, hazırlama, geçmiş, silme ve rapor davranışı değişmemeli. Lint, birim, build, Netlify derlemesi, emülatör entegrasyon ve tarayıcı testleri geçmeli; görsellerde yalnız sentetik veri olmalı.

### 2026-10-28 — Tarık / Claude: Google ile giriş

- [~] Sahip: Tarık — Giriş/kayıt modalındaki Google seçeneğini Firebase Google sağlayıcısına bağla; Apple ve Microsoft pasif kalsın. (Sağlayıcı/yapılandırma kontrolü geçti; gerçek hesap kabulü bekliyor)
- [x] Sahip: Tarık — Ayarlarda giriş yöntemini doğru göster; yalnız Google kullanan hesapta parola bağlantısını gizle, hesap silmede Google ile yeniden doğrula.

Kabul: Google ile ilk girişte hesap açılmalı, sonraki girişte aynı hesaba dönülmeli. Pencereyi kapatmak hata göstermemeli; engellenen pencere ve başka yöntemle kayıtlı e-posta anlaşılır mesaj vermeli. E-posta/parola akışı, kota, kullanıcı izolasyonu ve sunucunun 5 dakikalık yeniden doğrulama kuralı değişmemeli. Altı dil, iki tema, RTL, mobil ve klavye korunmalı. Lint, birim, build, emülatör entegrasyon ve tarayıcı testleri geçmeli; canlıda Google sağlayıcısı proje sahibi tarafından Firebase konsolunda etkinleştirilmeli.

Durum (2026-10-28): Lint, 91 uygulama + 104 Functions testi ve frontend/Functions derlemeleri geçti; ilk açılış 292.286 gzip bayt. Altı dilde 9 yeni metin eklendi. Google düğmesinin iki temada klavye odağı ve taşmasızlığı yerel tarayıcıda doğrulandı. Java 21 ile 4 entegrasyon ve 53 masaüstü/mobil tarayıcı senaryosu geçti; platforma uygulanmayan 3 senaryo önceki gerekçeleriyle atlandı. Yeni emülatör senaryosu ilk giriş → çıkış → aynı hesaba yeniden giriş → Google doğrulamalı hesap silme akışını iki projede tekrar denemesiz 4/4 geçti; ayarlarda yöntem gösterimi ve erişilebilirlik taraması dahildir. Kalan: canlıda Google sağlayıcısının Firebase konsolunda etkinleştirilmesi ve gerçek hesapla bir kez denenmesi.

### 2026-10-27 — Tarık / Claude: canlı Firebase backend kurulumu

- [x] Sahip: Tarık — `incagen-eeef4` için Blaze faturalandırmasını aç; kodun kullandığı `(default)` Firestore veritabanını europe-west1'de oluştur; Firestore/Storage kurallarını ve dört Cloud Function'ı dağıt.
- [x] Sahip: Tarık — Windows checkout'unda örnek kaynakların CRLF'e dönüşüp sabit SHA-256 değerlerini bozmasını `.gitattributes` ile önle.

Kabul: Canlı kurallar repodaki `firestore.rules` ve `storage.rules` olmalı; dört Function europe-west1'de çalışmalı ve oturumsuz çağrıyı reddetmeli; oturumsuz Firestore/Storage okuması reddedilmeli. Eski veritabanına, emülatör akışına ve Netlify'daki `VITE_AUTH_ONLY_PREVIEW=true` korumasına dokunulmamalı; repoya sır yazılmamalı. Örnek kaynaklar Windows'ta Git kaydıyla bayt bayt aynı açılmalı; lint, birim/Functions testleri ve derlemeler geçmeli.

Doğrulama: Blaze etkin ve `incagen-eeef4.firebasestorage.app` bucket'ı hazır. Projedeki tek veritabanı `default` adlı Enterprise (eur3) olduğundan kodun beklediği `(default)` Standard veritabanı europe-west1'de oluşturuldu; eski veritabanına dokunulmadı. Kurallar ve Functions tek `firebase deploy` ile yayınlandı; Storage'a çapraz servis kuralı için IAM rolü verildi, fonksiyon imajları için 1 günlük temizlik tanımlandı. `functions:list` dört v2 callable fonksiyonu (europe-west1, nodejs22, 1 GiB) gösterdi; dördü de oturumsuz çağrıda `401 UNAUTHENTICATED`, Firestore `(default)` ve Storage oturumsuz okumada `403` döndü. `.gitattributes` öncesi Windows checkout'unda 40 metin kaynağı CRLF'e dönüşüyordu; sonrasında 50/50 dosya Git kaydıyla aynı. Node 24 ile lint, 87 uygulama + 104 Functions testi ve frontend/Functions derlemeleri geçti; ilk koşuda `App.test.tsx` landing başlığı 1 saniyelik beklemeyi aşıp bir kez düştü, dosya üç tekrarda ve tüm takım yeniden çalıştırılınca geçti. Tam kullanıcı akışı canlıda henüz doğrulanmadı; Netlify yalnız Auth önizlemesinde kalıyor. CLI, `firebase-functions` paketinin güncel olmadığını uyardı; ayrı bakım işidir.

### 2026-10-26 — Furkan / Codex: yeni bağımlılık uyarılarının giderilmesi

- [x] Sahip: Furkan — GitHub Quality üretim denetimini durduran Zod ve body-parser kayıtlarını ve geliştirme araçlarının uyumlu düzeltmelerini gider; iki paket ağacını ve kullanıcı akışlarını yeniden doğrula.

Kabul: Ana sürümler ve Firebase servis ayarları değişmemeli; güvenlik kapısı gevşetilmemeli. Üretim denetimleri, lint, birim, frontend/Functions derlemeleri, entegrasyon ve tarayıcı kontrolleri geçmeli. Kalan geliştirme uyarıları açık belgelenmeli; son commit GitHub Quality ve Netlify ile doğrulanmalı.

Doğrulama: İki üretim denetimi 0 uyarıyla geçti; tüm geliştirme ağacında yüksek/kritik kayıt kalmadı, ana sürüm değişimi gerektiren 6 orta önem kaydı test rehberine işlendi. Lint, 87 uygulama + 104 Functions testi, frontend/Functions derlemeleri, 4 entegrasyon ve 51 masaüstü/mobil tarayıcı senaryosu geçti; platforma uygulanmayan 3 senaryo önceki gerekçeleriyle atlandı. Özgün satış ve geri bildirim kaynakları yeniden üretim kontrollerinde değişmedi; CI denetimi gevşetilmedi.

### 2026-10-26 — Furkan / Codex: sade ve güvenilir belge hazırlığı

- [x] Sahip: Furkan — Çalışma oluşturma, gerçek dosya yükleme ve belge hazırlama aşamalarını ayır; yüzdeyi yalnız gerçek aktarımda göster, sayfa geçişlerinde aynı işlem durumunu koru.
- [x] Sahip: Furkan — Yerel dosya veya devam eden işlem varken yenileme/sekme kapatmada native ayrılma uyarısını etkinleştir; dosyalar temizlenince/oturum kapanınca kaldır, iç gezinmeyi engelleme.
- [x] Sahip: Furkan — Hazırlık sonucunda belge kapsamını ve uyarıları öne al; MIME/parça/karakter gibi teknik bilgileri erişilebilir açılır ayrıntıda eksiksiz koru.
- [x] Sahip: Furkan — Çevrimdışı tarayıcı durumunu çalışma alanında tek, yerelleştirilmiş uyarıyla göster; bağlantı gelince kaldır, taslağı değiştirme ve otomatik yeni iş başlatma.

Kabul: İlerleme sahte süre/yüzde veya AI sonucu üretmemeli; yükleme iptali, hata/yeniden deneme, kısmi onay ve tek kota davranışı korunmalı. Ayrılma uyarısı yalnız riskli durumda bağlı olmalı; tarayıcının kendi metni/desteği geçerlidir, dosyaların diske kaydedildiği söylenmemeli. Sonuçta tüm belgeler, uyarılar ve teknik değerler erişilebilir kalmalı; altı dil, iki tema, RTL, mobil, klavye ve azaltılmış hareket doğrulanmalı. Lint, birim, build, entegrasyon/tarayıcı ve örnek kaynak kontrolleri geçmeli; main/furkan local/remote eşit, çalışma ağacı temiz, GitHub Quality başarılı ve Netlify aynı sürüm olmalı. Firebase servis/yetki ayarları, AI ve Python kapsamı değiştirilmez.

Doğrulama: Lint, 87 uygulama + 104 Functions testi, frontend/Functions ve canlı önizleme derlemeleri, 4 entegrasyon ve 51 masaüstü/mobil tarayıcı senaryosu geçti. Yalnız masaüstüne uygulanmayan 2 dar ekran ve mobilde garanti edilmeyen 1 native diyalog senaryosu atlandı. Son aktif iş bağlantısı rötuşundan sonra ilgili 5 tarayıcı senaryosu tekrar geçti; 1 mobil native kontrolü aynı gerekçeyle atlandı. Gerçek aktarım/hazırlık ayrımı, iptal ve hata sonrası dosya korunumu, aynı istek kimliği, başarılı temizlik, sekme kapatma onayı ve yeniden bağlantıda sıfır otomatik iş doğrulandı. Altı dil, iki tema, RTL, klavye, mobil taşma ve azaltılmış hareket geçti. Pasif dosya seçim alanında yakalanan açıklama kontrastı düzeltildi. Belge uyarıları açık kalırken bütün teknik değerler açılır alanda korundu; özgün örnek kaynakların yeniden üretim kontrolleri değişmedi.

### 2026-10-20 — Furkan / Codex: hafif açılış ve sade rapor akışı

- [x] Sahip: Furkan — İlk açılışta çalışma alanı ekranlarını ihtiyaç halinde yükle; yükleme görünümü, oturum, taslak ve doğrudan rota erişimini koru; önce/sonra üretim paketini ölç.
- [x] Sahip: Furkan — Hedef örneklerini seçili dilde doldur; mevcut hedefi örnekle değiştirmeyi tek adımda geri almayı sağla; kullanıcı metnini dil/rota değişiminde koru.
- [x] Sahip: Furkan — Örnek raporun gezinmesini, açıklamalarını ve kaynak erişimini incele; tekrarları sadeleştir, bulunan davranış kusurlarını gider; metrikleri, belgeleri ve bütün ayrıntıları koru.

Kabul: Ana sayfa başlangıç grafiğinde korumalı ekran modülleri yüklenmemeli; gerçek önce/sonra boyutları kaydedilmeli. Altı dilde hedef örneği, geri alma ve sonradan yazılan metnin korunması doğrulanmalı. Rapor başlıkları ve kontroller kısa ve açık olmalı; bölüm/dönem gezinmesi, URL geçmişi, kaynaklar, iki tema, mobil, klavye, RTL ve azaltılmış hareket geçmeli. Lint, birim, build ve ilgili entegrasyon/tarayıcı kontrolleri başarılı; local/remote main/furkan eşit, çalışma ağacı temiz, son GitHub Quality başarılı ve Netlify aynı sürüm olmalı.

Doğrulama: Başlangıç JS grafiği aynı canlı önizleme ayarlarıyla 490.644 → 294.783 gzip bayta indi (yaklaşık %40); korumalı modül sınırı ve 400 KiB bütçe derleme kapısına eklendi. Lint, 70 uygulama + 104 Functions testi, frontend/Functions derlemeleri, 4 entegrasyon ve 46 masaüstü/mobil tarayıcı senaryosu geçti; masaüstüne uygulanmayan 2 dar ekran senaryosu atlandı. Altı dilde hedef ekleme/geri alma, elle düzenleme, taslak ve yardım mesajının korunumu doğrulandı. Raporun doğrudan bölüm bağlantısı, dönem sorgusu, aynı bölümü yeniden açma, yenileme ve geri/ileri geçti. İki tema, RTL, klavye, azaltılmış hareket, mobil taşma ve kaynak/özgün belge bütünlüğü korundu; derlenmiş canlı önizleme ayrıca tarayıcıda hatasız açıldı.

### 2026-10-18 — Furkan / Codex: bağımlılık kapanış bakımı

- [x] Sahip: Furkan — Denetimde bulunan gRPC, proxy-addr ve brace-expansion uyarılarını uyumlu sürümlerle gider; Functions DOCX kütüphanesinin komut satırı alt bağımlılığında kalan uyarının uygulama erişimini ve takip kapsamını belgele.

Kabul: Firebase/Mammoth ana sürümleri düşürülmemeli, güvenlik denetimi susturulmamalı. Üretim bağımlılıklarında yüksek/kritik uyarı kalmamalı; kalan uyarılar çağrı yolu ve düzeltme durumu ile açık kaydedilmeli. Lint, birim, derleme, entegrasyon ve tarayıcı kontrolleri geçmeli; örnek kaynaklar değişmemeli.

Doğrulama: Uygulamanın üretim ağacında 0 uyarı, Functions üretim ağacında yalnız belgelenmiş 3 orta önem kaydı kaldı; yüksek/kritik üretim denetimleri CI'a da eklendi. Gerçek örnek DOCX metni ayrıştırılırken argparse/sprintf-js yüklenmediği doğrulandı. Lint, 63 uygulama + 104 Functions testi, frontend/Functions ve canlı önizleme derlemeleri, 4 entegrasyon ve 42 tarayıcı senaryosu geçti; yalnız masaüstüne uygulanmayan 2 dar ekran senaryosu atlandı. Kaynak dosyaları, dört dönem hesapları, ZIP ve özgün indirmeler yeniden üretim kontrolünde değişmedi.

### 2026-10-18 — Furkan / Codex: kapanış tutarlılık kontrolü

- [x] Sahip: Furkan — Tamamlanan kısmi hazırlık ve geçmiş araması işlerini milestone listesindeki durumlarıyla eşleştir; doğrulama kaydını tek kaynağa bağla.

Kabul: M2/M4 görevleri aşağıdaki doğrulanmış teslimata bağlanmalı; açık AI ve bulut işleri tamamlanmış sayılmamalı.

Doğrulama: İki eski açık görev satırı uygulama, ilgili testler ve 2026-10-18 kabul kaydıyla eşleştirildi. Lint, 63 uygulama + 104 Functions testi, frontend/Functions ve canlı önizleme derlemeleri ile örnek rapor/özgün indirme bütünlüğü yeniden geçti; ürün kodu ve sonraki aşama kapsamı değiştirilmedi.

### 2026-10-18 — Furkan / Codex: sade yardım, yükleme ve hazırlık deneyimi

- [x] Sahip: Furkan — Çalışma alanının alt bölümüne sade destek/yardım girişi ve gerçek iletişim kanalını ekle; destek ile örnek yorum verilerini ayır; başarı onayını sade hareket ve modern yerleşimle sun.
- [x] Sahip: Furkan — Rota, oturum ve veri yüklemelerinde ortak, markaya uygun iskelet görünümü sun; kısa yüklemede yapay bekleme, sahte ilerleme veya hareket zorunluluğu ekleme.
- [x] Sahip: Furkan — Belge bazında hazırlık hatalarını göster; geçerli belgelerle devamı açık onaya bağla, kota/idempotency ve kaynak kapsamını koru.
- [x] Sahip: Furkan — Mevcut geçmiş aramasını analiz hedefiyle genişlet; durum/tarih/sıralama ayrıntılarını sade, erişilebilir filtre alanına taşı.
- [x] Sahip: Furkan — Müşteri deneyimi örneğini ad-soyad ve analiz türü taşıyan 32 kurgusal analiz sonrası geri bildirimiyle sürümle; eski referansları koru, kaynak/etiket/hesap ve altı dil metinlerini birlikte doğrula. Gerçek destek ile izinli yayınlanabilecek gelecek geri bildirim akışını belgelerde ayır.

- [x] Sahip: Furkan — Ticari örneği Atlas Teknoloji hizmet şirketine dönüştür; önceki v1/v2 kaynaklarını koruyarak CSV/XLSX tabloları, PDF/Word/PowerPoint, JSON/Markdown/metin kaynakları, bağımsız hesaplar, kaynak dayanakları ve altı dilde rapor sunumunu v3 olarak birlikte yenile.

Kabul: Destek mesajı yalnız gerçek servis yanıtıyla başarılı sayılmalı; yapılandırma yoksa çalışır e-posta alternatifi gösterilmeli. Şifre ve kimlik bilgileri repoya eklenmemeli. Kısmi hazırlık sessiz tamamlanmamalı; tamamı bozuk dosyalarda devam yapılamamalı, kullanıcı onayı sunucuda doğrulanmalı ve geçerli alt küme tek kota tüketmeli. Eski kayıtlar açılmalı; arama/filtre URL ve kullanıcı izolasyonunu korumalı. Altı dil, RTL, mobil/masaüstü, iki tema, klavye/dışarı dokunma ve azaltılmış hareket doğrulanmalı; ilgili birim, entegrasyon ve tarayıcı kontrolleri geçmeli.

Doğrulama: Lint, 63 uygulama + 104 Functions birim testi, frontend/Functions derlemeleri, 4 entegrasyon ve 42 masaüstü/mobil tarayıcı senaryosu geçti; masaüstüne uygulanmayan 2 dar ekran senaryosu atlandı. Son başarı görünümü ayrıca iki tema ve iki genişlikte kontrol edildi. Web3Forms gerçek Chrome gönderimini kabul etti; otomatik testler gerçek e-posta göndermeden hata/başarı, alan korunumu ve altı dil davranışını doğrular. Onay token’ı, yinelenen çağrı/tek kota, tümü bozuk belgeler, kapsam dışı kaynaklar ve eski raporlar kontrol edildi. V3 teknoloji dosyasının 9 kaynağı/8 formatı, dört dönemin bağımsız Decimal toplamları, özgün indirme/ZIP hashleri ve gerçek sayfa/sayfa-satır/slayt/metin konumları eşleşti. PDF’nin 7, Word’ün 5 sayfası, sunumun 3 slaytı ve Excel girdileri görsel olarak incelendi; görsel kaynak eklenmedi. Önceki şirket ve yorum sürümleri korundu.

### 2026-10-17 — Furkan / Codex: mobil çeviri taşması ve CI kabulü

- [x] Sahip: Furkan — Kurumsal örneğin üst menüsünde ve müşteri deneyimi örneğinin sayım birimlerinde CI tarafından yakalanan mobil yatay taşmayı gider; iki raporda uzun çeviri ve farklı fontlarla regresyon kontrolü ekle. Son GitHub Quality çalışması, dal eşitliği ve Netlify sürümünü doğrula.

Kabul: Taşma gizlenmeden metin ve kontroller dar ekrana sığmalı; testin genişlik sınırı gevşetilmemeli. Zorunlu yerel kontroller ve son commit’in GitHub Quality çalışması geçmeli; main/furkan local/remote eşit, çalışma ağacı temiz, canlı yayın son commit olmalı.

Doğrulama: Üst menüde uzun eylem metni ve metrik kartlarında uzun sayım birimi olmak üzere iki taşma nedeni düzeltildi; yatay taşma gizlenmedi ve test sınırı gevşetilmedi. İki raporda 6 dil × 2 genişlik × 2 font ile 48 düzen birleşimi geçti. Tam yerel sayı/birim ifadesi ekran okuyucuda, Arapça ikil biçim korunarak sunulur. Lint, 59 uygulama + 95 Functions testi, derlemeler, 34 tarayıcı senaryosu ve 3 Firebase entegrasyonu doğrulandı; [GitHub Quality kontrolü](https://github.com/tarik-taskin/Incagen/actions/runs/39039943603) Linux üzerinde tüm adımları geçti. Dört dal aynı düzeltme commit’ine eşitlendi; Netlify yayınının 16 dosyası SHA-256 ile, 8 rotası uygulama iskeletiyle yerel release’e eşleşti.

### 2026-10-17 — Furkan / Codex: uyarlanabilir raporlar ve çok dilli deneyim

- [x] Sahip: Furkan — Doğrulanmış sonuç sözleşmesinden farklı analiz türlerini sunan ortak rapor bileşenleri oluştur; mevcut kurumsal raporda ayrıntıları erişilebilir açılır bölümlerde koru.
- [x] Sahip: Furkan — İnsan etiketli müşteri geri bildirimleri referansından kaynaklı ikinci örnek rapor üret; tema/sorun/duygu ayrımını, paydaları ve eksik veriyi doğrula; olumlu ağırlıklı 32 yorumluk sunum setini özgün değerlendirme referansından ayrı tut.
- [x] Sahip: Furkan — Türkçe, İngilizce, Almanca, İspanyolca ve Arapça için merkezi metin kaynakları, kalıcı dil seçimi, yerelleştirilmiş biçimler ve RTL düzeni ekle.

- [x] Sahip: Furkan — Tüm açılır pencereleri dış alana dokunarak kapat; içerideki etkileşimleri, sürüklemeyi, Escape/odak dönüşünü ve devam eden silme işlemlerini koru.

Kabul: Bilgi kaybolmadan ilk görünüm sadeleşmeli; kaynak belgeler ve kullanıcı girdileri otomatik çevrilmemeli. Yeni örnek AI üretimi gibi gösterilmemeli; mevcut kaynaklar ve hesaplar korunmalı. Dil değişimi taslağı/oturumu/rotayı korumalı; klavye, iki tema, mobil, azaltılmış hareket ve Arapça yönü doğrulanmalı. Lint, birim, frontend/Functions build, entegrasyon ve tarayıcı kontrolleri geçmeli. Local/remote main/furkan eşit, çalışma ağacı temiz ve Netlify son sürüm olmalı.

Doğrulama: 58 uygulama + 95 Functions testi, lint, frontend/Functions ve cloud-preview derlemeleri, 3 entegrasyon ve 32/32 masaüstü/mobil senaryo geçti. Altı katalog 777 ortak anahtar ve eşleşen yer tutucular taşır; Arapça RTL, metin/sayı biçimleri, taslak korunumu ve kaynak metinlerinin değişmemesi doğrulandı. Kurumsal örneğin hesap ve özgün dosyaları korundu. Yazılım deneyimi örneğinin 32 yorumu, 26 olumlu/5 olumsuz/1 karma dağılımı, çoklu temaları, eksik CSAT değeri ve tam yorum dayanakları bağımsız cevaplarla eşleşti; önceki sekiz yorumluk değerlendirme seti değiştirilmedi. Kaynak, giriş ve silme pencerelerinde dış fare/dokunma, içeride tıklama, sürükleme/iptal, işlem kilidi ve odak dönüşü doğrulandı. Canlı yayındaki 16 dosya SHA-256 ile ve 8 rota uygulama iskeletiyle yerel release’e eşleşti; Netlify’ın eklediği HTML açıklama satırı karşılaştırma dışında tutuldu.

### 2026-10-15 — Furkan / Codex: çok formatlı kurumsal örnek dosyası

- [x] Sahip: Furkan — Şirket örneğini sürümlü, daha geniş satış/operasyon verileri ve gerçek PDF/DOCX kaynaklarla büyüt; indirilen belgeleri parser, bağımsız hesap ve sayfa düzeni açısından doğrula.
- [x] Sahip: Furkan — Kaynak kütüphanesini ve belge inceleme deneyimini format, sayfa/bölüm ve özgün indirme desteğiyle geliştir; raporun kurumsal sunumunu güçlendir.

Kabul: Önceki v1 örneği korunmalı; PDF ve Word içerikleri raporla aynı hesaplardan üretilmeli, gerçek parser çıktısı ve hash/konumları kullanılmalı. Örnek kimliği korunmalı; gerçek müşteri veya AI üretimi iddiası yapılmamalı. Mobil, iki tema, klavye, azaltılmış hareket ve metin kaynaklarında arama doğrulanmalı. Belgeler render edilip tüm sayfalar incelenmeli. Zorunlu kalite kontrolleri geçmeli; local/remote main/furkan eşit, çalışma ağacı temiz ve Netlify son sürüm olmalı.

- [x] Sahip: Furkan — Plan kartları ve karşılaştırmada Standard/High analiz derinliği ile Google Analytics/Microsoft Clarity Premium bağlantılarını göster; mevcut kapasite ve pasif üyelik davranışını koru, mobil ve iki temada doğrula.

Doğrulama: 46 uygulama + 92 Functions testi, lint, frontend/Functions derlemeleri, 3 entegrasyon ve son Analytics/Clarity kapsamıyla 18/18 masaüstü/mobil senaryo geçti. PDF’nin 7 ve Word’ün 5 sayfası render edilip incelendi; başlık çizgisi, metin aralığı ve başlık birleşmesi düzeltildi. V2, 3.456 satış + 12 bütçe + 144 operasyon kaydı taşır; dört dönem toplamları bağımsız Decimal cevaplarıyla, belge alıntıları gerçek metin/hash/konumla eşleşti. ZIP ve tekli indirmeler özgün beş dosyanın baytlarını korur; UTC artefakt kontrolü, 38 yerel belge bağlantısı ve önceki v1 üretim eşitliği geçti. PDF/Word araması, sayfa/metin bölümü, normal/azaltılmış hareket, iki tema, klavye/odak ve taşma doğrulandı. Plan kartları, karşılaştırma ve bilgi kutusu Standard/High ile Google Analytics/Microsoft Clarity kapsamını paylaşır; Ads yoktur, ödeme/OAuth veya model çağrısı eklenmedi. Canlı yayındaki 14 dosya ve 7 rota yerel release ile eşleşti.

### 2026-10-15 — Furkan / Codex: kapsamlı yönetim raporu deneyimi

- [x] Sahip: Furkan — Örnek raporu 12 aylık çok boyutlu şirket veri seti, bütçe ve operasyon kaynaklarıyla genişlet; metrik/grafik/tablo hesaplarını ve kaynak kapsamlarını doğrula.
- [x] Sahip: Furkan — Raporu çoklu grafik, finansal tablolar, filtreler ve Motion geçişleriyle yeniden tasarla; büyük kaynaklarda arama, sayfalama ve kanıt odağı sun.

Kabul: Eski v1 referans verileri korunmalı; yeni şirket ve belgeler örnek olarak tanımlanmalı, gerçek işletme iddiası yapılmamalı. Kullanıcının istemediği tekrarlı uyarı metinleri kaldırılmalı. Her grafik/tablo gerçek örnek kaynaklardan hesaplanmalı; dönem filtreleri tüm ilgili çıktıları birlikte güncellemeli. Kaynaklarda arama/sayfalama doğru satır kimliğini korumalı; grafik, tablo ve kanıt eşleşmeli. Mobil, iki tema, klavye ve azaltılmış hareket doğrulanmalı; AI/Python/servis veya Firebase yapılandırması eklenmemeli. Lint, birim, build/Functions, entegrasyon ve tarayıcı kontrolleri geçmeli; local/remote main/furkan eşit ve Netlify güncel olmalı.

Doğrulama: 46 uygulama + 84 Functions birim testi, lint, frontend/Functions derlemeleri, 3 entegrasyon ve 18/18 masaüstü/mobil senaryo geçti; son metin/para biçimi rötuşundan sonra ilgili 4 tarayıcı senaryosu yeniden geçti. Dört dönem için bağımsız dondurulmuş toplamlar, bütçe/marj/katkı ve ağırlıklı teslimat eşleşti. Tam yıl net satışı 22.591.022,62 TL; 948 kaynak kaydı korunur. Parça sınırını aşan 501. satır araması, belge seçimi, 25 satırlı sayfalama, URL/geri-ileri, ZIP indirme, iki tema, normal/azaltılmış hareket ve erişilebilirlik doğrulandı. Mobil geniş tablo taşması ve native dialog koordinatları düzeltildi; altı grafiğin tamamı görsel olarak incelendi. Halka türü sonuç sözleşmesine eksik/negatif/sıfır/tek parçayı reddeden kapıyla eklendi; JSON Schema eşitliği korundu. ZIP üretimi UTC ve yerel saat diliminde birebir doğrulandı; 51 belge bağlantısı geçerli. Eski referanslar, gerçek backend uçları ve Firebase yapılandırması değişmedi; AI/Python/model çağrısı eklenmedi.

### 2026-10-15 — Furkan / Codex: kaynaklı veri paketi ve etkileşimli örnek rapor

- [x] Sahip: Furkan — Gerçek ayrıştırıcı çıktısından analiz hedefi, kaynak/hash/konum ve içerik paketini üret; güvenilir doğrulama bağlamını model girdisinden ayır ve iki referansla uçtan uca doğrula.
- [x] Sahip: Furkan — Motion ve ECharts ile açıkça sentetik “Örnek rapor” deneyimi sun; doğrulanmış metrikler, grafikler, bulgular ve kaynak satırları aynı veri üzerinden çalışsın.
- [x] Sahip: Furkan — Firebase faturalandırma, Storage, Firestore ve Functions hazırlığını yalnız okuma ile yeniden kontrol et.

Kabul: Kaynak paketinde kesilme/satır atlama sessiz yapılmamalı; yanlış kimlik/hash/konum ve bütçe aşımı reddedilmeli; cevap anahtarları model girdisine alınmamalı. Örnek rapor gerçek kullanıcı analizi veya AI üretimi gibi gösterilmemeli; sunumu kaynak ve metrik doğrulamasından geçmeli. Motion/ECharts yalnız rapor rotasında yüklenmeli, tema ve azaltılmış hareket tercihi korunmalı. Klavye/odak, mobil taşma, kaynak kapsamı ve grafik/veri tablosu eşitliği doğrulanmalı. AI/Python kurulumu, model çağrısı, yeni servis veya Firebase yapılandırma değişikliği yapılmamalı. Lint, birim, Functions/build, entegrasyon ve yerel tarayıcı kontrolleri geçmeli.

Doğrulama: 46 uygulama + 71 Functions birim testi, lint, frontend/Functions derlemeleri, 3 entegrasyon ve son sabit kod turunda 18/18 masaüstü/mobil tarayıcı senaryosu geçti. Doğrudan grafik tıklaması eklendikten sonra ilgili 4 rapor senaryosu ayrıca geçti. Net 2.550 TL, dönemler 1.000/1.550 TL, %55 değişim ve indirim/iade/iptal kapsamları ham CSV hesabı ile bağımsız cevap anahtarı arasında eşleşti; statik artefakt birebir yeniden üretildi. İki tema görselleri, klavye/odak, Escape, normal/azaltılmış hareket ve mobil taşma incelendi. 68 yerel belge bağlantısı doğrulandı. Motion ve grafik kodu ana sayfanın başlangıç ön yüklemelerine dahil değil. Model/Python çağrısı, gerçek hesap kaydı ve Firebase değişikliği yapılmadı.

Firebase kontrolü (2026-10-15 14:18 TRT, yalnız GET): `incagen-eeef4` için `billingEnabled=false`, bir billing hesabı bağlı; Firestore'da bir veritabanı var. Storage bucket sayısı 0; Functions API `403 SERVICE_DISABLED` döndü. Canlı belge backend'i için mevcut engel sürüyor; yapılandırmaya dokunulmadı.

### 2026-10-13 — Furkan / Codex: hazırlık deneyimi ve AI sonuç sözleşmesi

- [x] Sahip: Furkan — Belge seçimini adet/boyut/kalan kapasite özetiyle güçlendir; başlık, çalışma alanı ve hedef eksiklerinde erişilebilir yönlendirme sun.
- [x] Sahip: Furkan — AI sonuç v1 şemasını ve güvenilir kaynak/metrik bağlamıyla çalışan doğrulayıcısını kodla; olumlu ve olumsuz sonuçlarla test et.
- [x] Sahip: Furkan — README ve geliştirici rehberindeki Firebase ortam karşılaştırma tablosunu kaldır; kurulum ve kalite bilgilerini ürün odaklı belge düzeninde koru.
- [x] Sahip: Furkan — Firebase faturalandırma ve mevcut backend servislerini yalnız okuma ile kontrol et; erişim ve hazırlık durumunu ayır.

Kabul: Dosya limitleri ortak sözleşmeden gelmeli; özet seçimle güncellenmeli; eksik alan odağı, hata/başarı taslağı ve backend doğrulaması korunmalı. AI sözleşmesi model çağırmamalı; bilinmeyen kaynak, yanlış hash/konum, bozuk şema ve metrik/grafik çelişkisini reddetmeli. Gerçek LLM metninin semantik doğruluğu otomatik kanıtlanmış sayılmamalı. Yeni servis, AI/Python kurulumu veya Firebase yapılandırma değişikliği yapılmamalı. Belge bağlantıları, lint, birim, Functions/build, entegrasyon ve yerel tarayıcı kontrolleri geçmeli; iki tema, mobil ve klavye davranışı incelenmeli.

AI doğrulaması: 36 sonuç sözleşmesi testiyle iki baz vaka, şema dosyası eşitliği, bilinmeyen/yinelenen kimlik, kaynak hash/parça/konum, yanlış metrik/değer/birim/yöntem, eksik değer, kopuk öneri/grafik ve hatalı güvenilir bağlam reddi doğrulandı. Bağımsız modül mevcut hazırlık uçlarına veya kayıt şemasına bağlanmadı; gerçek LLM değerlendirmesi yapılmadı.

Firebase kontrolü (2026-10-13, yalnız GET): `incagen-eeef4` için `billingEnabled=false`; bir billing hesabı bağlı. Firestore'da bir Native veritabanı var; Storage bucket listesi boş, Functions API `SERVICE_DISABLED` döndü. Bu kontrol faturalandırma/servis/erişim durumunu değiştirmedi; bulut belge hazırlama engeli sürüyor.

Genel doğrulama: lint, 46 uygulama ve 51 Functions testi, frontend/Functions derlemeleri, 3 entegrasyon ve 14/14 masaüstü/mobil tarayıcı senaryosu geçti. Kapasite, ekleme/kaldırma/temizleme, 25 MB sınırı, eksik alan odağı, boşluklu alan reddi ve taslak yaşam döngüsü doğrulandı. Son görsel düzeltmeden sonra ilgili iki tarayıcı senaryosu ve minimum kontroller yeniden geçti. İki tema görüntüleri incelendi; erişilebilirlik, klavye, azaltılmış hareket ve taşma kontrolleri geçti. 50 belge/bölüm bağlantısı ve 20 komut kullanımı doğrulandı. Firebase ortam tablosu kaldırıldı; izole test komutları [test rehberinde](docs/TESTING.md) korunur. AI/Python kurulumu ve yeni servis eklenmedi.

Kapasite sınırı rötuşu: 25 MB tamamen dolduğunda eklenebilir belge mesajı yerine boyut sınırı gösterilir; reddedilen dosya toplamı değiştirmez. Sınır regresyonu, lint, 97 birim testi ve canlı Auth derlemesi yeniden doğrulandı.

### 2026-10-10 — Furkan / Codex: ürün odaklı GitHub README

- [x] Sahip: Furkan — README'yi ürün amacı, çalışma akışı ve kaynak haritasına odakla; ortam karşılaştırması ve ayrıntılı kurulum bilgilerini ayrı geliştirici rehberine taşı.

Kabul: README emülatör/ortam ayrıntılarıyla açılmamalı; uygulanmamış AI özellikleri tamamlanmış gibi gösterilmemeli. Teknik kurulum bilgileri kaybolmamalı, bağlantılar ve komutlar geçerli olmalı. Uygulama ve referans verileri değişmemeli; lint, birim testleri ve derleme geçmeli.

Doğrulama: README'de ortam karşılaştırması, emülatör komutları ve port ayrıntıları yoktur; mevcut teknik rehber [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) içine doğru göreli bağlantılarla taşındı. 41 yerel belge/bölüm bağlantısı, 18 komut kullanımı ve Markdown kod blokları doğrulandı. Lint, 43 uygulama ve 15 Functions testi ile frontend derlemesi geçti; değişiklik yalnız belgelerdedir.

### 2026-10-10 — Furkan / Codex: geliştirici rehberi ve referans kalitesi

- [x] Sahip: Furkan — README'yi mevcut teslimat, iki çalışma modu, tekrarlanabilir kurulum/doğrulama ve belge sahipliği açısından kodla uyumlu bir giriş rehberine dönüştür.
- [x] Sahip: Furkan — Referans setinin iş tanımlarını, kaynak kanıtını ve insan değerlendirmesini kesinleştir; yanlış kaynak/payda/grafik bağlarını yakalayan kontrollerle güçlendir.

Kabul: README çalışmayan yetenekleri vaat etmemeli; komutlar/ortamlar gerçek yapılandırmayla uyuşmalı, sırlar belgelenmemeli. Referans cevapları model girdisinden ayrı tutulmalı; nesnel hesap, insan etiketi ve semantik değerlendirme ayrılmalı. Mevcut v1 verileri/cevapları korunmalı; sürümün anlamını değiştiriyorsa yeni sürüm kullanılmalı. AI bağlantısı, Python kurulumu veya yeni servis eklenmemeli. Lint, test ve build geçmeli.

Doğrulama: 46 yerel belge/bölüm bağlantısı ve 20 komut kullanımı doğrulandı. Lint, 43 uygulama ve 15 Functions testi (8 referans testi dahil), frontend ve Functions derlemeleri geçti. Ham v1 CSV'leri ve cevap anahtarları değişmedi; yanlış kaynak/payda, satır kapsamı, öneri dayanağı, grafik birimi/değeri ve şema sürümü için negatif kontroller geçti. Minimum içerik, puanla telafi edilemeyen ayrı kabul kapısıdır. Protokol/model sonuçları henüz ölçülmedi; üretim doğrulayıcısı veya AI servisi eklenmedi. Asıl değerlendirme kaynağı [referans setidir](fixtures/analysis-reference/README.md).

### 2026-10-10 — Furkan / Codex: analiz hedefi ve özetleme referansları

- [x] Sahip: Furkan — Zorunlu analiz hedefini forma, taslak yaşam döngüsüne ve backend kayıt sözleşmesine ekle; kaydedilmiş çalışmada göster.
- [x] Sahip: Furkan — Sentetik satış ve müşteri yorumları için sürümlü, kaynaklı referans seti; bağımsız beklenen hesaplar, bulgular, sınırlamalar ve LLM değerlendirme ölçütleri hazırla.

Kabul: Eski kayıtlar hedef olmadan açılmalı; yeni hazırlıklarda hedef zorunlu olmalı; hedef sayfalar arasında/hatalarda korunmalı, başarılı hazırlıkta temizlenmeli ve sunucuda uzunluğu doğrulanmalı. Referanslarda gerçek müşteri verisi bulunmamalı; hesaplar mevcut parser üzerinden doğrulanmalı, yorum sınıflandırmaları insan referansı olarak ayrılmalı. AI bağlantısı, Python kurulumu ve yeni servis bu işin kapsamında değildir. Lint, birim, Functions/build, entegrasyon ve yerel tarayıcı kontrolleri geçmeli.

Doğrulama: lint, 43 uygulama ve 11 Functions testi, uygulama/Functions derlemeleri, 3 Firebase entegrasyon testi ve 12/12 masaüstü/mobil tarayıcı senaryosu geçti. Boş/eksik/uzun hedef reddi, hedef değişiminde idempotency koruması, taslak/hata korunumu, kaydetme/yenileme ve başarılı hazırlıkta temizleme doğrulandı. Hedef arayüzü iki temada görsel, erişilebilirlik ve taşma kontrollerinden geçti; “Gerekli” etiketi gösterilmez. Referansların hash, kaynak satırı, bağımsız hesap, insan etiketi sayımı ve grafik/metrik eşleşmesi doğrulandı; gerçek LLM değerlendirmesi yapılmadı. Set ve kalite protokolü [fixtures/analysis-reference](fixtures/analysis-reference/README.md) içindedir.

### 2026-10-10 — Furkan / Codex: kaynaklı AI analiz ve grafik mimarisi

- [x] Sahip: Furkan — Onaylanan dosya türüne göre ayrıştırma, Python hesaplama, LLM yorumlama ve React/ECharts sunum akışını FLOW.md içinde belgele; roadmap ve kalıcı bağlamı bu karara bağla.

Kabul: Bugünkü TypeScript hazırlama hattı ile gelecekte uygulanacak mimari ayrılmalı; kaynak takibi, sayısal doğrulama, kontrollü grafik seçimi, erişilebilir animasyon ve örnek belge kalite kapısı tanımlanmalı. Python/OCR/LLM/ECharts çalışan özellik olarak gösterilmemeli; mevcut komutlar ve plan sınırları değişmemeli.

Doğrulama: FLOW.md, GOAL.md, MEMORY.md ve README.md tutarlılığı incelendi; 12 yerel belge/bölüm bağlantısı ve kod bloklarının kapanışı doğrulandı, `git diff --check` geçti. Değişiklik yalnız belgelerdedir; hedef mimarinin geliştirme işleri açık bırakıldı.

### 2026-10-06 — Furkan / Codex: özetleme öncesi arayüz düzeni

- [x] Sahip: Furkan — Giriş/kayıt üst boşluğunu sıkılaştır; Plan karşılaştırmasındaki henüz sunulmayan AI ve dış bağlantı satırlarını kaldır, Premium metinlerini vaat etmeden sadeleştir.
- [x] Sahip: Furkan — Ayarlar ekranında hesap, bağlantı, oturum ve tehlikeli alan sırasını yeniden tasarla; analiz oluştururken işletme bilgisini çalışma alanı bağlamı olarak gösterip her seferinde yeniden isteme.
- [x] Sahip: Furkan — Mobil/masaüstü ve iki tema doğrulamasından sonra local/remote `main` ile `furkan` dallarını eşitle.

Kabul: Canlı olmayan AI/bağlantı özellikleri aktifmiş gibi sunulmamalı; PayTR sağlayıcısı ve istenmeyen “henüz etkin değil/açık değil” ifadeleri belirtilmemeli. Giriş akışı, Free kotası, işletme ve başlık backend sözleşmesi, taslak korunumu, erişilebilirlik ve hesap silme güvenliği değişmemeli. Lint, test, build ve ilgili tarayıcı/entegrasyon kontrolleri geçmeli.

Doğrulama: lint, 41 uygulama ve 7 Functions testi, üretim derlemesi, 3 Firebase entegrasyon testi ve 12/12 masaüstü/mobil tarayıcı senaryosu geçti. Planın açık tema, ayarların açık/koyu tema ve işletme adının yeniden kullanıldığı analiz ekranının masaüstü/mobil görüntüleri incelendi; iki tema, yatay taşma ve erişilebilirlik tarayıcı kontrolleri geçti.

### 2026-10-01 — Furkan / Codex: kimlik kartı mobil rötuşu ve güncel yayın

- [x] Sahip: Furkan — Giriş ve kayıt ekranındaki “Firebase ile korunan hesap” rozetini kaldır; mobil yazıları çok hafif küçült, masaüstü düzenini koru.
- [x] Sahip: Furkan — Kontrollerin ardından local/remote `main` ve `furkan` dallarını eşitle, güncel uygulamayı Netlify üretimine yayınla.

Kabul: Canlı Auth giriş/kayıt ekranlarında istenmeyen rozet görünmemeli; emülatörün sentetik veri uyarısı korunmalı. Mobil yazı ayarı iki modda okunabilir ve taşmasız olmalı; giriş akışı bozulmamalı. Lint, test, build, entegrasyon ve yerel tarayıcı kontrolleri geçmeli; dört dal aynı commit'te, Netlify yayını bu commit'in derlemesinde olmalı.

Doğrulama: lint, 41 uygulama ve 7 Functions testi, üretim derlemesi, 3 Firebase entegrasyon testi ve 12/12 masaüstü/mobil tarayıcı senaryosu geçti. Canlı Auth rozeti kaldırıldı; emülatörün sentetik veri uyarısı korundu.

### 2026-10-01 — Furkan / Codex: ana ekran adresi ve boş geçmiş çağrısı

- [x] Sahip: Furkan — Ana ekranı yalnız `/` adresinde aç; üstteki yinelenen “Nasıl çalışır?” düğmesini kaldır ve eski bölüm hash'ini temizle.
- [x] Sahip: Furkan — Canlı Auth arşiv kartındaki önizleme dilini kaldır; dürüst, güçlü bir boş durum ve “Analize başla” yönlendirmesi tasarla.

Kabul: Ana ekran ve çalışma alanındaki yardım bağlantısı temiz `/` adresini göstermeli; eski hash yenilemede korunmamalı. Boş durum analize geçiş sunmalı, henüz açık olmayan bulut işlemlerinin çalıştığını iddia etmemeli. Mobil/masaüstü, tema ve klavye erişimi ile testler doğrulanmalı.

Doğrulama: lint, 41 uygulama ve 7 Functions testi, üretim derlemesi, 3 Firebase entegrasyon testi ve 12/12 masaüstü/mobil tarayıcı senaryosu geçti. Canlı Auth boş kartının metni ve yeni analiz bağlantısı ayrıca bileşen testinde doğrulandı.

### 2026-10-01 — Furkan / Codex: navigasyon ve metin son rötuşları

- [x] Sahip: Furkan — Ana sayfa üst navigasyonuna “Nasıl çalışır?” bağlantısını taşı, bölüm içindeki etiketi ve “Bugün kullanılabilir” kutusunu yenile; Auth önizlemesi geçmiş boş durumunu anlaşılır biçimde düzenle.
- [x] Sahip: Furkan — Free kartı üstüne ana sayfa yardım bağlantısını geri koy; çalışma alanı rotaları arasında tarayıcı geri/ileri geçmişini koru; AI karşılaştırma değerlerini Standard ve High olarak göster.

Kabul: Landing navigasyonu ve yardım bağlantısı doğru hedefe gitmeli; geçmiş/plan/ayarlar gezinmesi geri/ileri düğmeleriyle korunmalı. Auth-only geçmiş, kayıt varmış gibi davranmamalı. AI seviyesi gelecekteki kapasite olarak açıkça işaretlenmeli. Açık/koyu tema, mobil/masaüstü ve klavye erişimi korunmalı; lint, birim, tarayıcı ve build kontrolleri geçmeli.

### 2026-10-01 — Furkan / Codex: tanıtım arayüzü ve plan sınırları

- [x] Sahip: Furkan — Landing ve geçmiş başlığını açık tonlu, tutarlı bir düzene taşı; landing anlatımını responsive iki sütunda genişlet ve gereksiz “Nasıl çalışır?”/Free rozetlerini sadeleştir.
- [x] Sahip: Furkan — Free sınırlarını 2 analiz/gün, 5 dosya/analiz, 25 MB/analiz; Premium kapasitesini 5 analiz/gün, 10 dosya/analiz, 50 MB/analiz yap. Bağımsız dosya boyutu üst sınırını kaldır; istemci, backend, Storage kuralları, ürün metni ve testleri eşitle.

Kabul: dosya başına ayrı MB sınırı olmamalı; tek dosya toplam analiz sınırına kadar kabul edilmeli, boş dosya ve parser güvenlik sınırları korunmalı. Free kotası sunucuda uygulanmalı; Premium ödeme/yetkilendirme açılmadan kullanıma açılmamalı. Plan karşılaştırması etkin olmayan özellikleri açık anlatmalı, arayüzde “planlanan” sözcüğü görünmemeli. İki tema, mobil/masaüstü yerleşim, klavye ve mevcut arşiv işlemleri korunmalı; lint, birim, Functions, entegrasyon, tarayıcı ve build kontrolleri geçmeli.

Doğrulama: lint, 40 uygulama ve 7 Functions testi, üretim ve Functions derlemeleri, 3 Firebase entegrasyon testi ve 12/12 masaüstü/mobil tarayıcı senaryosu geçti. Tek dosyada 25 MB sözleşme sınırı, Storage'da 6 MB yükleme, günlük iki hazırlık sonrası kota reddi, iki tema ve mobil taşma kontrol edildi. Canlı Auth önizlemesi nedeniyle bulut veri işlemleri hâlâ etkin değil.

### 2026-09-30 — Furkan / Codex: tanıtım ve geçmiş deneyimi

- [x] Sahip: Furkan — “Nasıl çalışır?” anlatımını, boş ve dolu geçmiş ekranlarını yenile; oturumlu logoyu yeni analize yönlendir ve anlatıma geri dönüş yolu sun.

Kabul: anlatım gerçek belge hazırlama aşamasını doğru göstermeli; canlı Auth önizlemesinde etkin olmayan arşiv veri varmış gibi sunulmamalı; dolu arşivde arama, filtre, seçim ve silme erişimi korunmalı. Masaüstü/mobil, açık/koyu tema, klavye ve azaltılmış hareket kullanımı doğrulanmalı; lint, test ve build geçmeli.

Doğrulama: lint, 40 uygulama ve 7 Functions testi, üretim derlemesi ve Firebase emülatörlerinde 12/12 masaüstü/mobil tarayıcı senaryosu geçti. Boş ve dolu geçmiş ekranları ile anlatım ekranı görsel olarak incelendi; iki temada erişilebilirlik, klavye menüsü, responsive taşma ve azaltılmış hareket kontrolleri geçti. Logo ve yardım bağlantısı masaüstü/mobilde ayrıca doğrulandı. Canlı Auth önizlemesi etkin olmayan arşivi açık durum kartıyla anlatır; canlı hesapla bu turda yeni bir oturum testi yapılmadı.

### 2026-09-30 — Furkan / Codex: yerelde canlı Auth önizlemesi

- [x] Sahip: Furkan — `npm run dev` ile Netlify'daki Firebase Auth projesini yerelde kullan; emülatörlü tam akışı ayrı komutta koru.

Kabul: yerel önizleme aynı `incagen-eeef4` Auth yapılandırmasını Git'e yazılmayan ortam dosyasından okumalı; oturumsuz “Analize başla” giriş modalını açmalı, mevcut oturum çalışma alanına geçmeli; Storage/Functions hazır değilken canlı backend işlemleri engellenmeli. Emülatör ve otomatik test komutları hiçbir durumda canlı projeye bağlanmamalı. Lint, test ve build geçmeli; README ve FLOW.md komut davranışını doğru anlatmalı.

Doğrulama: Netlify ortamındaki sekiz `VITE_` değeri Git dışındaki `.env.cloud-preview.local` dosyasına alındı; `cloud-preview` modu `incagen-eeef4` ve Auth-only, `emulator` modu `demo-incagen` olarak ayrışıyor. Firebase Auth yapılandırma sorgusunda `localhost` yetkili alan adı olarak döndü. Yeni `npm run dev` ayrı portta açıldı; temiz tarayıcı oturumunda “Analize başla” landing üzerindeki giriş modalını gösterdi. Lint, 40 uygulama + 7 Functions testi, üretim derlemesi, çalışan emülatörlerde 3 entegrasyon ve 10/10 masaüstü/mobil tarayıcı senaryosu geçti. Gerçek kullanıcı parolası kullanılmadığından yerel canlı giriş işlemi kullanıcı tarafından yeniden başlatılan sunucuda doğrulanacak.

### 2026-09-28 — Furkan / Codex: Netlify'da tüm uygulama ekranları

- [x] Sahip: Furkan — Auth-only yayında giriş sonrası tam uygulama navigasyonunu ve ekranlarını göster; Firebase tarafında yalnız Auth etkin kalsın.

Kabul: Girişten sonra Yeni analiz, Geçmiş, Ayarlar ve Plan ekranları yerel uygulamayla aynı metinler ve rotalarla canlı URL'de gezilebilir olmalı; emülatörlü tam akış ayrı komutta korunmalı. Canlıda Firestore/Storage/Functions hazır olmadığından bunlara istek gönderilmemeli; belge hazırlama ve hesap silme denenince durum açıklanmalı, geçmiş de veri varmış gibi gösterilmemeli. Kayıt, giriş, çıkış, şifre yenileme, doğrudan rota yenileme, masaüstü/mobil görünüm ve temel kontroller doğrulanmalı. Gerçek backend dağıtımı ayrı engelli iş olarak kalır; ilk yayında PR veya `main` push'u yapılmaz.

Doğrulama: lint, 40 uygulama ve 7 Functions testi, üretim derlemesi ile yerel Firebase emülatörlerinde 10/10 masaüstü/mobil tarayıcı senaryosu geçti. Netlify üretim yayınına gerçek Firebase Auth ile geçici hesap açılıp masaüstü ve mobilde giriş, Yeni analiz, Geçmiş, Plan, Ayarlar ve çıkış doğrulandı; test hesabı temizlendi. Canlı akışta Firestore/Storage/Functions isteği çıkmadı. Belge hazırlama ve hesap silme açık durum mesajıyla engelleniyor. SPA rotaları doğrudan açılıyor; mobil navigasyonu örten Netlify rozeti site ayarından kaldırıldı. Tam canlı analiz ve hesap silme işi, Spark planındaki backend engeli nedeniyle ayrı kalıyor.

### 2026-09-28 — Furkan / Codex: Netlify üzerinde yalnız Auth önizlemesi

- [x] Sahip: Furkan — Mevcut Netlify sitesinde gerçek Firebase e-posta/parola kaydı, giriş, çıkış ve şifre yenilemeyi yayınla; backend bağımlı sayfaları yalnız bu bulut önizlemesinde kapalı tut.

Kabul: Netlify build'i `incagen-eeef4` Web App yapılandırmasını kullanmalı; yerel emülatörlü tam uygulama değişmemeli; oturum açan kullanıcı yalnız hesap önizlemesine ulaşmalı; analiz ve hesap silme eylemleri Cloud Functions/Storage hazır olmadan görünmemeli; canlı URL'de kayıt, giriş, çıkış, şifre yenileme ve SPA yenilemesi doğrulanmalı.

Doğrulama: Netlify ortam değişkenleriyle üretim derlemesi ve `incagen.netlify.app` yayını geçti. Sentetik hesapla canlı kayıt, giriş, çıkış, oturumlu `/app` yenileme ve hem giriş formundan hem hesap sayfasından şifre yenileme isteği doğrulandı; test hesabı silindi. Analiz ve hesap silme yolları bu modda kapalı. Yerel lint, 42 uygulama ve 7 Functions testi, üretim derlemesi ve emülatörlere bağlı 10/10 masaüstü/mobil tarayıcı senaryosu geçti (bir senaryo ilk koşuda zaman aşımına uğrayıp otomatik tekrarda geçti).

### 2026-09-26 — Furkan / Codex: başarılı analiz sonrası temiz taslak

- [x] Sahip: Furkan — Başarılı belge hazırlığından sonra dosya ve analiz başlığı taslağını temizle; işletme adını koru ve sonuçtan yeni analize açık geçiş ekle.

Kabul: taslak yalnız backend hazırlığı başarıyla tamamlandıktan sonra temizlenmeli; seçili dosyalar, reddetme bildirimleri, analiz başlığı, ilerleme ve tekrar kimliği sıfırlanmalı; işletme adı ile son analiz bağlantısı korunmalı; doğrulama/ağ hatası veya iptalde kullanıcının girdileri yeniden deneme için kalmalı; sonuç ekranındaki yeni analiz eylemi temiz forma götürmeli.

Doğrulama: lint, frontend ve Functions production build, 39 uygulama ve 7 Functions/parser testi geçti. Firebase emülatörlü tam kayıt → hazırlama → yeni analiz → son iş → geçmiş → silme → çıkış akışı masaüstü ve mobilde 2/2 geçti; başarılı işlemde dosya/başlık temizliği ve işletme adı korunması, başarısız doğrulamada taslağın kalması doğrulandı.

### 2026-09-26 — Furkan / Codex: arşiv özeti açıklamaları

- [x] Sahip: Furkan — Geçmiş özet kartlarının anlamını hover, klavye odağı ve ekran okuyucu kullanımında kısa açıklama balonlarıyla göster.

Kabul: dört kartın açıklaması durum kapsamını doğru anlatmalı; balon kartın üstünde küçük ve okunaklı görünmeli; mobil genişlikte taşmamalı; yalnız renge veya fare kullanımına bağlı olmamalı.

Doğrulama: lint, production build, 38 uygulama ve 7 Functions/parser testi geçti. Firebase emülatörlü geçmiş senaryosunda tooltip hover ve klavye odağıyla açıldı; masaüstü ve mobil koşu 2/2 geçti, iki tema erişilebilirliği ve yatay taşma kontrolü korundu.

### 2026-09-26 — Furkan / Codex: geçmiş arşivi keşif ve görünürlük

- [x] Sahip: Furkan — Geçmiş ekranına arşiv özeti, yerel arama, durum/tarih filtreleri ve sıralama ekle; görünümü URL üzerinde korunabilir hale getir.

Kabul: özet yalnız kullanıcının canlı analiz listesinden türetilmeli; arama başlık, işletme ve hazırlanmış kaynak belge adlarını kapsamalı; durum ve tarih filtreleri birlikte çalışmalı; sıralama ve filtreler geri/ileri gezinmede korunmalı; boş arşiv ile sonuç bulunamayan görünüm ayrılmalı; toplu seçim yalnız görünür sonuçlarda anlaşılır davranmalı; mobil/masaüstü, iki tema, klavye kullanımı ve erişilebilirlik doğrulanmalı.

Doğrulama: lint, production build, 38 uygulama ve 7 Functions/parser testi geçti. Çalışan Firebase emülatörlerinde önce 8 bağımsız tarayıcı senaryosu, ardından düğme adı beklentisi güncellenen geçmiş senaryosu masaüstü ve mobilde 2/2 geçti; URL yenileme, arşiv özeti, arama temizleme, görünür toplu seçim, iki tema erişilebilirliği ve mobil taşma doğrulandı.

### 2026-09-21 — Furkan / Codex: çalışan Netlify önizlemesi

- [~] Sahip: Furkan — `incagen.netlify.app` üzerinde e-posta/parola kimliği, çıkış ve hesap silme dahil gerçek Firebase servislerine bağlı manuel Netlify yayını hazırla. Blaze engeli kalktı; backend [2026-10-27'de dağıtıldı](#2026-10-27--tarık--claude-canlı-firebase-backend-kurulumu). Kalan: sentetik hesapla tam akışı canlıda doğrulamak ve Netlify'da `VITE_AUTH_ONLY_PREVIEW=false` ile yeniden yayınlamak.

Kabul: localhost emülatör akışı korunmalı; canlı frontend yalnız açıkça verilen Firebase web yapılandırmasını kullanmalı; Auth, Firestore, Storage ve Functions aynı gerçek projeye bağlanmalı; Netlify SPA rotaları yenilemede çalışmalı; giriş, kayıt, çıkış, parola sıfırlama ve hesap silme URL üzerinde doğrulanmalı. Tam backend akışı doğrulanmadan çalışıyor olarak sunulmayacak; yalnız Auth'un etkin olduğu önizleme kodu kullanıcı onayıyla PR açılmadan `main`e alınabilir.

Durum (2026-09-28): Furkan'ın `incagen-eeef4` Firebase projesine erişimi doğrulandı. Web App yapılandırmasındaki yedi `VITE_FIREBASE_*` değeri Netlify sitesine eklendi ve panelde doğrulandı; gerçek değerler repoya yazılmadı. Firebase e-posta/parola sağlayıcısı ve `incagen.netlify.app` yetkili alan adı etkin; yalnız Auth önizlemesi canlıda yayınlandı ve doğrulandı. Firestore varsayılan veritabanı `eur3` konumunda hazır, ancak canlı kurallar henüz varsayılan `allow read, write: if false` durumunda. Storage konsolu Blaze gereksinimi gösteriyor; varsayılan bucket ve dört Cloud Function henüz dağıtılmadı. Faturalandırma açıldıktan sonra Storage bucket'ı oluşturulup repo kuralları/Functions dağıtılacak, ardından tam kullanıcı akışı canlıda doğrulanacak. Kullanıcı, bu engel sürerken yalnız Auth'un çalıştığı tam arayüz önizlemesinin doğrulanan kodunu PR açmadan `main`e göndermeyi ayrıca onayladı; tam backend işi engelli kalır.

### 2026-09-20 — Furkan / Codex: main Quality CI onarımı

- [x] Sahip: Furkan — `067ba99` main push'unda mobil geçmiş testinin düştüğü Quality koşusunu onar ve yeni commit'in CI sonucunu doğrula.

Kabul: lint, birim/bileşen, build, tarayıcı ve Firebase entegrasyon kontrolleri temiz bir ortamda geçmeli; GitHub Quality koşusu yeşil doğrulanmalı; PR açılmadan main ve Furkan dalları eşitlenmeli. Tanı veya uzak koşu erişimi engellenirse somut neden ve eksik doğrulama burada belirtilmeli.

Tanı: `0cd1b0a` ve `481b1d8` Quality koşuları mobil geçmiş testinde, menü açık olmasına rağmen `Analizi sil` tıklamasında düştü. Geçmişteki son karta odaklanınca aşağı açılan menü, `z-30` sabit mobil navigasyonun arkasında kalabiliyordu. Menü mobilde yukarı, masaüstünde aşağı açılıyor ve katman sırası düzeltildi; test mobil menünün navigasyondan yukarıda kaldığını ölçüyor. Escape ve modal kapanışı ile silme sonucu/canlı liste beklemeleri de korunuyor. CI emülatörleri tek tarayıcı işçisiyle kullanıyor; eski Java aksiyonu güncellendi ve Ubuntu koşucusu sabitlendi.

Doğrulama: Node 22 ve CI ayarıyla izole emülatörlerde tam 10 tarayıcı testi, önceki test düzeninde mobil rapor senaryolarında 20/20 tekrar, 3 Firebase entegrasyon, 32 uygulama ve 7 parser testi; lint ve üretim derlemesi geçti. Menünün yukarı konumu ve navigasyonla çakışmaması mobil testte doğrulandı. `7d66f50` main commit'inin GitHub Quality koşusu 1/1 yeşil doğrulandı; local/remote main ve Furkan dalları bu committe eşitlendi.

### 2026-09-20 — Furkan / Codex: ekran metinlerinde son düzenlemeler

- [x] Sahip: Furkan — Plan alt notunu, Ayarlar'daki yerel demo kartını ve bağlantı kartlarındaki “Yakında” rozetlerini kaldır; boş geçmiş başlığını ve yeni analiz açıklamasını mevcut belge hazırlama davranışına uygun hale getir.

Kabul: istenmeyen metinler görünmemeli; yeni analiz açıklaması bu aşamada analizin başlamadığını net söylemeli; boş geçmiş başlığı iş verileriyle ilgili olmalı; mevcut işlemler ve erişilebilirlik korunmalı. Kontroller sonrası PR açmadan doğrudan main'e push edilecek ve local/remote main ile Furkan dalları eşitlenecek.

Doğrulama: lint, üretim derlemesi, 32 uygulama ve 7 parser testi geçti. Masaüstü/mobil 6 tarayıcı senaryosunda istenmeyen metinlerin yokluğu, yeni açıklama ve boş geçmiş başlığı, iki tema erişilebilirliği ve mobil taşma kontrol edildi.

### 2026-09-19 — Furkan / Codex: plan, hesap ve boş geçmiş iyileştirmeleri

- [x] Sahip: Furkan — Plan ekranını sadeleştir, Premium toplamını 60 MB olarak tüm sözleşme ve belgelerde eşitle, Ayarlar'a gerçek hesap silme ile Google Analytics / Microsoft Clarity bağlantı taslaklarını ekle ve boş geçmişi iyileştir.

Kabul: Premium 60 MB merkezi sözleşme, plan ekranı, açıklamalar ve testlerde tutarlı olmalı; istenen Plan metinleri kaldırılmalı ve etkin olmayan Premium eylemi pasif düğme olmalı; hesap silme yeniden kimlik doğrulaması ve açık onay sonrasında Auth, Firestore, ham ve türetilmiş dosyaları temizlemeli; bağlantı eylemleri açıkça pasif kalmalı; boş geçmiş mobil/masaüstü ve iki temada kullanılabilir olmalı. Bu iş yalnız `furkan` dalında tutulacak; PR ve main push kullanıcı onayına kadar yapılmayacak.

Doğrulama: lint, frontend ve Functions derlemeleri, 32 uygulama ve 7 parser testi, 3 Firebase entegrasyon testi ve 10 masaüstü/mobil tarayıcı senaryosu geçti. Yanlış onay/parola, başarılı hesap silme, iki tema erişilebilirliği ve mobil taşma doğrulandı. Premium 60 MB ve pasif bağlantılar ekranlarda kontrol edildi.

### 2026-09-19 — Furkan / Codex: plan karşılaştırması ve yeni analiz sadeleştirmesi

- [x] Sahip: Furkan — Yeni analizdeki yinelenen plan ve yerel ortam metinlerini kaldır; Ayarlar altına Free/Premium farkını gösteren ayrı Plan ekranı ekle.

Kabul: yeni analiz ekranında Free/Premium açıklama kartları ve yerel geliştirme metni görünmemeli; ortak belge formatı cümlesi korunmalı; Plan ekranı merkezi plan kurallarındaki günlük/adet/boyut sınırlarını doğru göstermeli, aynı format kapsamını ve planlanan AI/bağlantı ayrımını açıklamalı; Premium'u etkin veya ücretli gösteren sahte eylem bulunmamalı; masaüstü/mobil navigasyon, iki tema ve erişilebilirlik doğrulanmalı.

Doğrulama: lint, frontend üretim derlemesi, 32 uygulama ve 7 parser testi geçti. Çalışan Firebase emülatörlerinde masaüstü/mobil 8 tarayıcı senaryosu çalıştırıldı; iç bağlantının geri tuşu düzeltmesinden sonra ilgili 2 senaryo tekrar geçti. Plan ekranının iki tema görselleri, mobil taşma ve WCAG A/AA taramaları kontrol edildi.

### 2026-09-19 — Furkan / Codex: geçmişte güvenli silme deneyimi

- [x] Sahip: Furkan — Geçmiş kartlarına tekli silme için bağlamsal işlem menüsü, toplu silme için seçim modu ve açık onay uyarısı ekle.

Kabul: normal listede her karta ayrı çöp kutusu eklenmemeli; tekli ve toplu silme kaynak belgeleriyle birlikte silme sonucunu açıkça bildirmeli; iptal veri değiştirmemeli; toplu işlem kısmi hata yaşarsa başarısız kayıtlar yeniden denenebilir kalmalı; mobil/masaüstü, açık/koyu tema ve klavye erişimi korunmalı.

Doğrulama: lint, frontend/Functions derlemeleri, 32 uygulama ve 7 parser testi, 2 Firebase entegrasyon senaryosu ile 8 masaüstü/mobil tarayıcı testi geçti. Tekli ve iki kayıtlı toplu silme, iptal, klavye menüsü, koyu tema erişilebilirlik taraması ve mobil taşma kontrolü doğrulandı; açık/koyu geçmiş ekranı görselleri incelendi.

### 2026-09-18 — Tarık / Codex: belge ayrıştırma temeli

- [x] Sahip: Tarık — Gerçekte işlenen formatlarla frontend/backend destek matrisini eşitle.
- [x] Sahip: Tarık — Kaynak konumu, parser sürümü, uyarı ve içerik parçalarını taşıyan ortak belge modelini ekle.
- [x] Sahip: Tarık — Metin/veri, CSV/TSV, XLSX, PDF, görsel, DOCX ve PPTX ayrıştırıcılarını güvenli sınırlarla uygula.
- [x] Sahip: Tarık — Ayrıştırılmış özetleri mevcut hazırlama sonucuna bağla; bozuk veya içerikle uyuşmayan dosyaları reddet.

Kabul: yalnız gerçekten ayrıştırılan uzantılar seçilebilmeli; her kaynak kararlı bir hash ve konumlu içerik parçaları üretmeli; arşiv, satır/hücre, metin ve parça sınırları backend'de uygulanmalı; bozuk/parolalı/yanlış tür dosyaları kota iadesiyle başarısız olmalı; sentetik fixture'lar, entegrasyon akışı, lint ve build kontrolleri geçmeli. Gemini çağrısı, tavsiye ve grafik üretimi bu teslimatın kapsamında değildir.

Doğrulama: lint, frontend/backend üretim derlemeleri, 32 frontend testi, 7 parser fixture testi, 2 emülatör entegrasyon senaryosu ve retry gerektirmeyen 6 masaüstü/mobil tarayıcı testi geçti. Her iki üretim bağımlılık ağacı `npm audit --omit=dev` sonucunda temizdir.

### 2026-09-14 — Furkan / Codex: kimlik sonrası hazırlık geçişi

- [x] Sahip: Furkan — Giriş/kayıt sosyal seçeneklerindeki geçici “yakında” metnini kaldır; başarılı Firebase kimlik işleminden sonra 3 saniyelik markalı hazırlık geçişi göster.

Kabul: sosyal ayraç ve pasif sağlayıcıların görünür/erişilebilir adlarında “yakında” bulunmamalı; başarılı giriş ve kayıtta sıralamaya bağlı giriş/kayıt ifadesi içermeyen 20 mesajlık havuzdan rastgele 5 mesaj gösterilmeli; marka renkli yatay ilerleme çubuğu 3 saniyede dolmalı; geçiş boyunca landing URL'si korunup tamamlanınca mevcut hedef rotaya gidilmeli; başarısız kimlik işleminde geçiş açılmamalı; masaüstü, mobil ve azaltılmış hareket kullanımı bozulmamalı.

Doğrulama: lint, production build, 32 birim/bileşen testi ve 6 masaüstü/mobil Firebase tarayıcı senaryosu geçti. Sıralamadan bağımsız 20 benzersiz mesaj, giriş/kayıt ifadesinin yokluğu, tekrarsız 5 mesaj seçimi, 3 saniyelik süre ve rota davranışı doğrulandı.

### 2026-09-14 — Furkan / Codex: tek komutla yerel geliştirme

- [x] Sahip: Furkan — `npm run dev` ile Firebase emülatörlerini ve frontend'i birlikte başlat; giriş ekranındaki bağlantı hatasının eksik backend başlangıcından kaynaklanmasını önle.

Kabul: komut önce Functions'ı derleyip Auth, Firestore, Storage ve Functions emülatörlerini hazır etmeli, ardından Vite'ı başlatmalı; Playwright kendi emülatörleriyle çakışmamalı; hata mesajı doğru başlangıç komutunu göstermeli; README tek ve iki terminal seçeneklerini açıklamalı.

Doğrulama: tek komutla dört Firebase emülatörü ve Vite başarıyla başlatıldı; lint, frontend/Functions production build, 29 birim/bileşen testi ve 6 masaüstü/mobil emülatörlü tarayıcı senaryosu geçti. Playwright'ın `dev:web` ile mevcut emülatörlere bağlandığı ve port çakışması yaratmadığı doğrulandı.

### 2026-09-14 — Furkan / Codex: plan başına belge boyutu sınırları

- [x] Sahip: Furkan — Free analiz toplamını 30 MB, planlanan Premium için ilk toplam sınırı belirle; dosya başına 5 MB ve mevcut adet/günlük limitleri koru. Güncel Premium sınırı üstteki görevle 60 MB'a çıkarıldı.

Kabul: yeni analiz arayüzü ve hata mesajları doğru plan sınırlarını göstermeli; istemci ve backend Free için 30 MB toplamı uygulamalı; Premium plan sınırı ortak sözleşmede tanımlanmalı ancak yetkilendirme açılmadan kullanıcıya uygulanmamalı; FLOW.md ve sınır testleri güncellenmeli.

Doğrulama: lint, frontend/Functions production build, 29 birim/bileşen testi, 2 Firebase emülatör entegrasyon senaryosu ve 6 masaüstü/mobil tarayıcı senaryosu geçti. Tam 30 MB Free isteğinin kabulü, 30 MB + 1 baytın reddi ve o günkü Premium plan değerinin arayüzde gösterimi doğrulandı.

### 2026-09-14 — Furkan / Codex: genel belge hazırlama hattı

- [x] Sahip: Furkan — Yeni analiz deneyimini para birimi ve tabloya özel eşleştirmelerden arındır; desteklenen tüm iş belgesi türlerini frontend, Storage ve Functions boyunca hazırla.

Kabul: dosya seçimi belirli bir tablo formatına özel mesaj veya kontrol göstermemeli; para birimi kaldırılmalı; Free/Premium format kapsamı aynı olmalı ve yalnız adet, analiz derinliği ve planlanan harici bağlantılar farklılaşmalı; backend dosya adı/boyutu/içerik türünü doğrulayıp AI çağrısı yapmadan hazırlık özeti üretmeli; eski satış raporu bileşenleri ve parser bağımlılıkları kaldırılmalı.

Doğrulama: lint, frontend/Functions production build, 27 birim/bileşen testi, 2 Firebase emülatör entegrasyon senaryosu ve 6 masaüstü/mobil tarayıcı senaryosu geçti. Genel belge seçimi, Storage manifest doğrulaması, kota/idempotency, kullanıcı izolasyonu, hazırlık özeti ve kaynaklarıyla silme doğrulandı.

### 2026-09-14 — Furkan / Codex: hesap ve güvenlik ayarları

- [x] Sahip: Furkan — Ayarlar ekranını genişlet; oturum e-postasına parola değiştirme bağlantısı gönderen hesap güvenliği akışını ekle.

Kabul: ayarlar geniş ve responsive bir hesap görünümü sunmalı; kullanıcı bağlı e-posta adresini görmeli; parola sıfırlama isteğinin yüklenme, başarı ve hata durumları açıklanmalı; çıkış ve yerel veri davranışı korunmalı.

Doğrulama: lint, production build, 30 birim/bileşen testi ve 6 masaüstü/mobil tarayıcı senaryosu geçti. Şifre isteğinin doğru e-postaya gitmesi, başarı/hata durumları ve çıkışta modalın açılmaması doğrulandı; kişisel Chrome entegrasyonu kullanılmadı.

### 2026-09-14 — Furkan / Codex: profesyonel kimlik modalı

- [x] Sahip: Furkan — Giriş ve kayıt modalını modern, doğrulamalı ve sağlayıcı seçenekli bir deneyime dönüştür.

Kabul: iki modda e-posta geçerlilik geri bildirimi ve parola görünürlüğü bulunmalı; kayıt modunda parola tekrarı, canlı 8 karakter/büyük harf/rakam/özel karakter ölçütleri ve davet kodu alanı gösterilmeli; Google, Apple ve Microsoft seçenekleri pasif “yakında” arayüzü olarak sunulmalı; mevcut yerel e-posta/parola işlemi korunmalı.

Doğrulama: lint, production build ve yeni form etkileşimlerini kapsayan 27 birim/bileşen testi geçti. Tarayıcı entegrasyonu kullanılmadı; mevcut masaüstü/mobil senaryolar yeni kayıt alanlarına uyarlandı.

### 2026-09-14 — Furkan / Codex: giriş rotasını kaldırma ve çıkış dönüşü

- [x] Sahip: Furkan — `/login` rotasını kaldır; korumalı erişimde landing modalını kullan ve başarılı çıkıştan sonra ana sayfaya dön.

Kabul: çıkış başarılı olduğunda landing modal açılmadan gösterilmeli; oturumsuz korumalı rota landing üzerindeki giriş modalına dönmeli; girişten sonra istenen güvenli uygulama rotasına devam edilmeli; `/login` uygulama rotası olarak bulunmamalı.

Doğrulama: lint, production build ve yönlendirme/çıkış davranışını kapsayan 26 birim/bileşen testi geçti. Tarayıcı entegrasyonu kullanılmadı.

### 2026-09-14 — Furkan / Codex: landing üzerinde kimlik modalı

- [x] Sahip: Furkan — “Analize başla” çağrısında landing sayfasını terk etmeden giriş/kayıt modalını göster.

Kabul: oturumsuz kullanıcı landing üzerinde erişilebilir modalı görmeli; modal kapanabilmeli; başarılı kimlik işleminden sonra yeni analiz alanına geçilmeli; doğrudan korumalı rota erişimi landing üzerindeki aynı modalı kullanmalı.

Doğrulama: lint, production build, 23 birim/bileşen testi ve modal erişilebilirliğini de kapsayan 6 masaüstü/mobil tarayıcı testi geçti; aydınlık ve karanlık tema davranışı doğrulandı.

### 2026-09-14 — Furkan / Codex: Tarık branch entegrasyonu

- [x] Sahip: Furkan — Tarık'ın yerel rapor prototipini güncel main ve Furkan branch'iyle birleştirip doğrula.

Kabul: Tarık'ın sekiz commit'i ve yeni doğrudan main çalışma düzeni korunmalı; lint, frontend/backend build ve birim testleri geçmeli; local/remote main ile local/remote Furkan branch'leri aynı commit'te olmalı.

Doğrulama: lint, frontend/backend build, 22 birim/bileşen testi, 2 emülatör entegrasyon senaryosu ve 6 masaüstü/mobil tarayıcı testi geçti.

## M0 — Temel düzen ve kalite altyapısı

### 2026-09-11 — Tarık / Codex: ilk yerel rapor prototipi

- [x] Sahip: Tarık — Uzantı güvenliği, kalıcı oturum içi dosya seçimi ve regresyon testleri.
- [x] Sahip: Tarık — Yerel Firebase Auth/Firestore/Storage/Functions ve e-posta/parola oturumu.
- [x] Sahip: Tarık — Tablo eşleştirme, backend hesaplama, kota ve idempotent analiz akışı; genel belge hazırlama hattı bu prototipin yerini aldı.
- [x] Sahip: Tarık — Sonuç rotası, grafikler, gerçek geçmiş ve kaynaklarla birlikte silme.
- [x] Sahip: Tarık — Türkçe sözlük, emülatör izolasyon testleri, tarayıcı testleri ve kurulum belgeleri.

Kabul: sentetik tablo verisiyle kayıt → yükleme → hesaplanan rapor → geçmiş → silme akışı ve iki kullanıcı izolasyonu doğrulanmalı. AI yorumu ve bulut yayını kapsam dışıdır.

Doğrulama: lint, frontend/backend build, 22 birim/bileşen testi, 2 emülatör entegrasyon senaryosu ve 6 masaüstü/mobil tarayıcı testi geçti. Son tarayıcı koşusunda retry gerekmedi; iki temada axe erişilebilirlik kontrolü yapıldı. GitHub üzerindeki CI sonucu henüz doğrulanmadı.

Durum: [~]

- [x] Sahip: Tarık — React/TypeScript tabanı, animasyonlu logo, responsive giriş ve tema.
- [x] Sahip: Furkan — İlk ürün/AI akışı, proje hafızası ve favicon.
- [x] Sahip: Tarık — Çoklu dosya seçimi ve bileşen odaklı stil düzeni.
- [x] Sahip: Tarık — Ortak roadmap ve belge sorumlulukları.
- [x] Sahip: Tarık — PR #2 inceleme düzeltmeleri: çoğul arayüz, kararların ayrıştırılması, sade belgeler ve temiz branch geçmişi.
  Kabul: lint/build/diff kontrolü temiz; çoklu seçim ve iki tema kontrol edilmiş; PR yalnız ilgili değişiklikleri içeriyor.
- [x] Sahip: Furkan — Router ve responsive uygulama kabuğu; kimlik tabanlı rota koruması M1 Authentication sonrasında eklenecek.
- [x] Sahip: Tarık — Türkçe kaynaklarla i18n temeli; mevcut tüm metinlerin taşınması ve ikinci dil sonraki iştir.
- [x] Sahip: Furkan — Vitest, React Testing Library ve Playwright test altyapısı.
- [x] Sahip: Furkan — GitHub Actions üzerinde lint, birim/bileşen testi, build, masaüstü/mobil tarayıcı ve erişilebilirlik kontrolleri.
- [x] Sahip: Furkan — Günlük branch/main eşitleme ve koşullu PR çalışma düzenini belgele.
- [x] Sahip: Tarık — Buluta kapalı demo emülatörleri ve güvenli environment şablonu.
- [~] Sahip: Tarık — Gerçek dev/prod Firebase kaynakları ve bulut güvenlik doğrulaması. Tek canlı proje `incagen-eeef4` [2026-10-27'de dağıtıldı](#2026-10-27--tarık--claude-canlı-firebase-backend-kurulumu); iki hesapla canlı izolasyon 2 Kasım kabulünde doğrulandı; ayrı dev/prod kararı kaldı.

Kapanış: görevler incelenmiş; CI kontrolleri başarılı; repoda sır veya müşteri verisi yok.

## M1 — Kimlik ve uygulama kabuğu

- [x] Sahip: Tarık — Yerel Firebase e-posta/parola Authentication, oturum yönetimi ve korumalı rotalar.
- [ ] Sahip: Atanmadı — İşletme bilgileri ve analiz hedefini alan onboarding.
- [x] Sahip: Furkan — Yeni analiz, geçmiş ve ayarlar rotaları; sonuç rotası ilgili ekran geliştirilirken eklenecek.
- [x] Sahip: Furkan — Uygulama kabuğunda Premium geçiş çağrısı ve iç navigasyondan landing sayfasına dönen tarayıcı geçmişi.
- [x] Sahip: Tarık — UID tabanlı kullanıcı izolasyonu ve iki hesapla emülatör testleri.
- [ ] Sahip: Atanmadı — Gelecekte workspace tabanlı ekip veri modeli.

Kalite kapısı: oturum yenileme, çıkış, korumalı rotalar ve yetkisiz erişim testleri başarılı.

## M2 — Dosya yükleme ve hazırlama

- [x] Sahip: Furkan — FLOW.md formatları için istemci doğrulaması, tekrar kontrolü, Free plan sınırı ve seçim yönetimi; backend normalizasyonu sonraki adımdır.
- [x] Sahip: Tarık — İlk tablo prototipi için Free kota ve İstanbul takvim günü kontrolü; geçerli genel belge sınırları FLOW.md'ye taşındı.
- [x] Sahip: Tarık — Yerel Storage yükleme, ilerleme, iptal ve aynı oturumda yeniden deneme.
- [x] Sahip: Tarık — İlk tablo prototipinde açık kolon eşleştirmesi ve kaynak özeti; bu akış genel belge hazırlama deneyimiyle değiştirildi.
- [x] Sahip: Tarık — Bozuk, parolalı, türü uyuşmayan ve aktif içerik taşıyan dosyaları reddet; konumlu kaynak referansları üret.
- [ ] Sahip: Atanmadı — Canlı ortam için zararlı yazılım taraması ve karantina politikası.
- [x] Sahip: Furkan — Kısmi hata görünümü ve geçerli dosyalarla devam onayı; [2026-10-18 teslimatının](#2026-10-18--furkan--codex-sade-yardım-yükleme-ve-hazırlık-deneyimi) token, kota, eski kayıt ve kullanıcı izolasyonu kontrolleriyle doğrulandı.

Kalite kapısı: format fixture'ları, kota sınırları, yetkilendirme ve kısmi hata testleri başarılı.

## M3 — AI analiz hattı

- [~] Sahip: Furkan — Cloud Run üzerinde özel Python tablo işçisi ve sınırlı istek/iş yönetimi. [İlk CSV/XLSX kapsamı](docs/TABULAR-ANALYSIS.md) kodda uygulandı; üretim kaynak/IAM onayı ve canlı kabul bekleniyor. Kalıcı kuyruk ayrı iştir.
- [ ] Sahip: Atanmadı — Dosya türüne göre OCR/görsel okuma, kaynaklı normalizasyon ve Python ile deterministik metrikler; parser/OCR adaylarını örnek belge setiyle değerlendir.
- [~] Sahip: Furkan — İlk CSV/XLSX kapsam seçimi, uygunluk ve Gemini yapılandırması uygulandı; gerçek canlı kalite/süre/maliyet kabulü bekleniyor. OCR ve çok belgeli kapsam buna dahil değildir.
- [~] Sahip: Furkan — Sürümlü JSON Schema, kaynak ve sayısal metrik doğrulama. İlk bağımsız v1 kapısı [docs/AI-RESULTS.md](docs/AI-RESULTS.md) içinde tamamlandı; CSV/XLSX hesaplayıcı/model/kayıt bağlantısı yerelde doğrulandı; üretim açılışı ve gerçek çıktı kabulü kaldı.
- [x] Sahip: Tarık — Hazırlama hattında idempotent kota, hata iadesi ve süre aşımı sonrası kullanıcı tetiklemeli retry.
- [ ] Sahip: Atanmadı — AI için kalıcı kuyruk ve sınırlı otomatik retry.

Kalite kapısı: [FLOW.md uygulama sırası ve kalite kapısı](FLOW.md#uygulama-sırası-ve-kalite-kapısı) üzerinden extraction, metrik/kaynak doğruluğu, bulgu dayanağı, süre ve maliyet ölçülmüş; şema, hata/retry, kota ve kullanıcı izolasyonu entegrasyon testleri başarılı.

## M4 — Sonuçlar ve geçmiş

- [x] Sahip: Furkan — Genel belgeler için doğrulanmış kaynak ve hazırlık özeti; AI bulgu ve grafikleri sonraki aşamaya bırakıldı.
- [~] Sahip: Furkan — CSV/XLSX gerçek raporunda kaynaklı bulgu/öneri, yöntem ve geçmiş görünümü yerelde uygulandı; canlı kabul bekleniyor.
- [~] Sahip: Furkan — [FLOW.md grafik ve hareket davranışı](FLOW.md#grafik-ve-hareket-davranışı) için React/ECharts sunumu, kaynak erişimi ve erişilebilir veri tablosu. Sentetik `/ornek-rapor` kesiti doğrulandı; gerçek CSV/XLSX kayıt bağlantısı yerelde doğrulandı; canlı kabul ve diğer belge/çıktı türleri kaldı.
- [ ] Sahip: Atanmadı — Kaynak referansı, güven düzeyi ve çıkarım etiketleri.
- [x] Sahip: Tarık — Kullanıcıya özel Firestore geçmişini listeleme ve kayıtlı raporu açma.
- [x] Sahip: Furkan — Geçmiş arama ve filtreleme; [2026-10-18 teslimatında](#2026-10-18--furkan--codex-sade-yardım-yükleme-ve-hazırlık-deneyimi) hedef araması, açılır filtreler, URL korunumu ve görünür kayıt seçimiyle doğrulandı.
- [x] Sahip: Tarık — Yerel analiz ile kaynak dosyalarının birlikte ve tekrar denenebilir silinmesi.
- [ ] Sahip: Atanmadı — Canlı saklama, yedek ve silme politikaları.
- [ ] Sahip: Atanmadı — PDF kapsam kararı sonrası gerekirse aynı doğrulanmış sonuçtan dışa aktarım.

Kalite kapısı: sonuçlar doğrulanmış verilerle eşleşiyor; kaynaklar çalışıyor; yetkisiz erişim ve silme senaryoları geçiyor.

## M5 — Yayına hazırlık ve operasyon

- [ ] Sahip: Atanmadı — Beta erişim kararı ve kabul senaryoları.
- [ ] Sahip: Atanmadı — Kullanıcı/kota/başarısız iş yönetimi için operasyon araçları.
- [ ] Sahip: Atanmadı — App Check, Security Rules ve hız sınırlama.
- [ ] Sahip: Atanmadı — Hata, iş süresi, parser başarısı ve model maliyetlerini izleme.
- [ ] Sahip: Atanmadı — Maliyet alarmı, yedekleme ve geri yükleme prosedürü.

Kalite kapısı: güvenlik ve uçtan uca testler başarılı; operasyon ve erişim politikaları doğrulanmış.

## M6 — Premium ve entegrasyonlar

- [ ] Sahip: Atanmadı — Ödeme altyapısı entegrasyonu (öncelikli aday Paddle; uygunluk/onay durumuna göre PayTR ve iyzico), doğrulanmış webhook ve idempotent plan güncellemesi.
- [ ] Sahip: Atanmadı — FLOW.md Premium yetki ve limitlerini uygulama.
- [ ] Sahip: Atanmadı — FLOW.md sırasıyla harici kaynak bağlantıları ve veri normalizasyonu.
- [ ] Sahip: Atanmadı — Derin analiz ve karşılaştırmalı öneriler.

Kalite kapısı: ödeme/webhook, plan geçişi, kota ve bağlantı yetkilendirme testleri başarılı. Ödeme altyapısında öncelikli aday Paddle’dır. Ürün veya hesap uygunluğu/onayı sağlanamazsa sırasıyla PayTR ve iyzico değerlendirilecektir. Sağlayıcı seçimi henüz kesinleşmemiştir; entegrasyon ve canlı tahsilat başlatılmamıştır. Paddle hesabı oluşturuldu ancak hesap/domain onayı ve ödeme entegrasyonu tamamlanmış sayılmamalıdır. Başvuru öncesi kalan hazırlıklar:
- Herkese açık fiyatlandırma sayfası.
- Kullanım koşulları, gizlilik ve iade politikalarının gerçek hizmet koşullarıyla hazırlanıp site navigasyonundan erişilebilir olması.
- Abonelik fiyatı, para birimi ve yenileme/iptal koşullarının kesinleştirilmesi (799 TL ve 19 USD konuşulmuş fiyat önerileridir; onaylanmış fiyat değildir).

## Açık kararlar

Aşağıdakiler sonraki aşamanın açık kararlarıdır. Bugünkü yerel akışın kesinleşen seçimleri FLOW.md ve karar günlüğündedir.

- Ödeme altyapısı: Öncelikli aday Paddle; onay veya uygunluk sağlanamazsa PayTR ve iyzico sırayla değerlendirilecek. Sağlayıcı seçimi henüz kesinleşmemiştir; entegrasyon ve canlı tahsilat başlatılmamıştır.
- İş orkestrasyonu: Firebase Functions yanında Cloud Tasks gerekli mi?
- Python işçisi için Cloud Run Job mu, service mi; örnek işlerin süresi, retry ve maliyetine göre seçim.
- Parser/OCR: Docling adayının örnek belgelerde doğrulanması; kalite eşikleri ve analiz başına süre/token/maliyet bütçeleri.
- Beta erişimi: davetli mi, açık mı?
- Authentication: Google dışında Apple ve Microsoft girişi gerekli mi?
- Ortamlar: ayrı dev/prod ve europe-west1 varsayımının gerçek veri/gizlilik gereksinimleriyle doğrulanması.
- Veri modeli: UID modelinden workspaceId tabanlı ekip desteğine geçiş zamanı.
- PDF: MVP içinde mi, sonraki milestone'da mı?
- Saklama: kullanıcı silene kadar tutma önerisi yerine süre, silme ve yedek politikası birlikte belirlenmeli.
- Dosya boyutu: FLOW.md geçici belge sınırlarının gerçek yük testleriyle güncellenmesi.
- Hedef müşteri profilleri: doğrulanana kadar işletme-genel yaklaşım.
- [ ] Sonraki aşama — Gemini ile sunucu tarafı moderasyonu değerlendir. Moderasyona girecek içerik, izin ve veri kapsamı, insan incelemesine aktarım ve sağlayıcı hatasında uygulanacak karar ayrı oturumda belirlenecek. Mevcut Secret Manager entegrasyonunu, model erişimini ve kota kapsamını o oturumda doğrula.

## Açık riskler

- Çok sayıda format parser bakımını ve güvenlik yüzeyini büyütür.
- Saklama/bölge seçimleri gizlilik, maliyet ve operasyonu etkiler; uygulanmadan kararlaştırılmalıdır.
- AI maliyeti, model erişimi ve şema güvenilirliği gerçek testlerle ölçülmelidir.
- Kota/webhook tekrarları çift ücret veya tüketim doğurmamalıdır.
- 2026-10-29 yayın denetiminde iki üretim ağacında 0 uyarı doğrulandı; geliştirme araçlarında 7 orta önem kaydı kalıyor. Erişim değerlendirmesi, düzeltme sınırı ve CI eşiği [test rehberindedir](docs/TESTING.md#bağımlılık-denetimi); bütün geliştirme denetimi temiz sayılmaz, uyumsuz ana sürümler zorlanmaz.
- Yerel testler bulut IAM/App Check, kalıcı kuyruk ve gerçek veri operasyonunun hazır olduğunu göstermez.
- `incagen-eeef4` Blaze planında; maliyet alarmı henüz yok. Firestore ücretsiz kotası kod tarafından kullanılmayan eski `default` (Enterprise, eur3) veritabanında; kodun kullandığı `(default)` veritabanında ücretsiz kota yok. Eski veritabanını silme kararı proje sahibindedir.
- Genel arayüz, grafik ve örnek rapor parçalarında 500 kB build uyarısı sürüyor. Başlangıçtaki bütün statik JS grafiği 400 KiB gzip bütçesiyle korunur; mevcut sınır ve ölçüm [test rehberindedir](docs/TESTING.md#ilk-açılış-bütçesi).

## Karar günlüğü

- 2026-10-30 — Ödeme altyapısında öncelikli adayın Paddle olduğu, ürün/hesap uygunluğu veya onayı sağlanamazsa sırasıyla PayTR ve iyzico'nun değerlendirileceği kaydedildi. Sağlayıcı seçimi henüz kesinleşmemiş olup entegrasyon ve canlı tahsilat başlatılmamıştır. Başvuru öncesinde herkese açık fiyatlandırma sayfası, yasal politikaların site navigasyonundan erişilebilir olması ve abonelik koşullarının kesinleştirilmesi beklenmektedir.
- 2026-10-28 — Tarık'ın kararıyla e-posta/parolaya ek olarak Google ile giriş eklenir. Firebase'in bir e-posta için tek hesap kuralı korunur; Apple ve Microsoft seçenekleri pasif kalır.
- 2026-10-10 — Furkan'ın onayıyla [FLOW.md hedef mimarisi](FLOW.md#kabul-edilen-hedef-mimari--2026-10-10) kabul edildi: dosya türüne göre ayrıştırma/görsel okuma, Python işçisiyle hesaplama, kaynaklı LLM yorumlama ve React/ECharts ile doğrulanmış grafik sunumu. Mevcut TypeScript hazırlama hattı korunur; bu karar uygulama teslimatı değildir. Cloud Run job/service, parser/OCR ve kalite bütçeleri örnek seti değerlendirmesinde kesinleştirilir.
- 2026-09-18 — Tarık/Codex teslimatında destek kapsamı gerçekten ayrıştırılan CSV/TSV/XLSX, PDF/DOCX/TXT/Markdown, PPTX, JSON ve PNG/JPEG/WebP ile sınırlandı. Ortak sürümlü belge modeli, server-only sıkıştırılmış türetilmiş içerik ve kaynak özeti mevcut hazırlama akışına bağlandı. OCR, görsel anlamlandırma, Gemini, tavsiye ve grafik üretimi sonraki M3/M4 işidir.
- 2026-09-11 — Tarık'ın karar yetkisiyle bugünkü işler Tarık/Codex'e aittir; Furkan'a yeni iş atanmadı. Yerel emülatör, e-posta/parola, UID izolasyonu, TypeScript Functions ve deterministik tablo raporu prototipi uygulandı. Bu prototip daha sonra genel belge hazırlama hattıyla değiştirildi. Kota, geçici sınırlar ve silme davranışı FLOW.md'dedir; AI, gerçek bulut ve ödeme kapsam dışıdır.
- 2026-09-07 — Tarık'ın onayıyla PR incelemesindeki ürün düzeltmeleri kabul edildi; plan limitleri FLOW.md'de merkezileştirildi, ödeme işi M6'da güncellendi, müşteri segmenti kısıtı kaldırıldı ve ortak değerlendirme gerektiren seçimler açık kararlara taşındı.
- 2026-09-09 — Premium girişinin ödeme entegrasyonuna kadar bilgilendirme göstermesi ve uygulama içi sekmelerin tarayıcı geçmişinde tek çalışma alanı adımı olarak tutulması kabul edildi.
- 2026-09-14 — Günlük geliştirmede kişisel branch'lerden doğrulama sonrası doğrudan main'e push edilmesi; Tarık ve Furkan ayrı kod alanlarında paralel ilerlediğinde veya açıkça istendiğinde PR kullanılması kabul edildi.
