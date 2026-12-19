# Geliştirici rehberi

Incagen'in arayüzü, belge hazırlama hattı ve sonuç sözleşmeleri aynı kaynak ve yetki modelini paylaşır. Bu rehber kurulum, kod sahipliği ve yayın disiplinini açıklar; ürün davranışı [FLOW](../FLOW.md), görevler ve kabul kriterleri [GOAL](../GOAL.md) üzerinden takip edilir.

## Kurulum

Node.js 22.19+ (22 serisi) veya 24, npm ve Git gerekir. Functions çalışma zamanı ve CI Node 22 kullanır.

Repo kökünde:

```bash
npm ci
npm --prefix functions ci
cp .env.example .env.cloud-preview.local
```

Git dışında tutulan ortam dosyasındaki Firebase Web App değerlerini proje ayarlarından doldurun; ardından:

```bash
npm run dev
```

Terminaldeki adresi açın. Varsayılan geliştirme komutu gerçek Firebase Auth yapılandırmasını kullanır. Ortam değişikliklerinden sonra Vite yeniden başlatılır. Servis hesabı, özel anahtar veya AI sağlayıcı anahtarı hiçbir `VITE_` değişkenine yazılmaz.

## Kodun sorumlulukları

| Kaynak | Sorumluluk |
| --- | --- |
| [src/pages](../src/pages) | Ürün ekranları ve rota davranışı |
| [src/components](../src/components) | Ortak arayüz, kimlik ve çalışma taslağı |
| [src/features/reports](../src/features/reports) | Doğrulanmış sonuç görünümü, grafik ve kaynak paneli |
| [src/features/files](../src/features/files) | Dosya seçimi, kapasite ve hazırlık kontrolü |
| [functions/src/contracts.ts](../functions/src/contracts.ts) | İstek, format, limit ve belge sözleşmeleri |
| [functions/src/parsing](../functions/src/parsing) | İçerik doğrulama ve kaynak konumlu ayrıştırma |
| [functions/src/analysis](../functions/src/analysis) | Analiz veri paketi, AI sonuç v1 şeması ve güvenilir bağlam doğrulaması |
| [functions/src/index.ts](../functions/src/index.ts) | Yetkili oluşturma, hazırlama ve silme uçları |
| [integration](../integration) / [e2e](../e2e) | Yetki, yaşam döngüsü ve tarayıcı kontrolleri |

Analiz başlığı, çalışma alanı ve hedef ortak alan kurallarına göre doğrulanır. Kapasite göstergesi kabul edilmiş dosyaların gerçek boyutlarından türetilir; istemci kontrolü sunucu doğrulamasının yerini almaz. Taslak sayfalar arasında korunur; başarıda dosyalar, başlık ve hedef temizlenir. Sayfa yenilemesinde dosyalar yeniden seçilir.

Normalize içerik kullanıcıya kapalı Storage alanında tutulur; Firestore kaynak ve hazırlık özetini taşır. İstemci sonuç, kota veya hazırlık durumunu yazmaz. Sürümlü AI çıktısı ancak [sonuç doğrulayıcısından](AI-RESULTS.md) geçerse sonraki hatta kullanılabilir; bu modül model çağrısı veya otomatik yayın yapmaz.

Gemini anahtar/bağlantı kurulumu [Gemini rehberinde](GEMINI.md), izole Python kurulumu ve extraction sınırları [Python rehberindedir](../python/README.md). Anahtar frontend değişkenine konmaz.

## Kalite kapısı

```bash
npm run check:secrets
npm run lint
npm run test:run
npm run build
```

Functions değişikliğinde `npm run build:functions`; backend veya kullanıcı akışı değişikliğinde entegrasyon ve tarayıcı kontrolleri de çalıştırılır. Kurulum ve çalıştırma ayrıntıları [test rehberindedir](TESTING.md). [GitHub Actions](../.github/workflows/quality.yml) `main` push'ları ve `main` hedefli PR'larda kalite kapısını uygular.

`check:secrets` hem Git index'indeki blob'ları hem takip edilen çalışma dosyalarını tarar; stage'de kalmış bir anahtar yalnız çalışma dosyasını temizleyerek atlatılamaz. Çıktı yalnız dosya/satır/türdür; dosya adına yazılmış credential da maskelenir. Git dışı `.env` dosyaları okunmaz, symlink hedefleri takip edilmez. Yeni dosyalar stage edildikten sonra kontrol tekrarlanır. CI bu kontrolü bağımlılık kurulmadan çalıştırır; yayın doğrulayıcısı da uygular. Bilinen Google/GitHub/AWS/OAuth ve PEM materyali biçimleri kapsanır; şifrelenmiş/obfuscate edilmiş sırları veya bütün secret türlerini bulduğu iddia edilmez. Firebase public web key'i de fixture'a literal olarak kopyalanmaz; biçim testleri sentetik değeri çalışma anında üretir.

## Yayın

Frontend için:

```bash
npm run build -- --mode cloud-preview
```

Canlı kabul için kaynak ağacı önce commit edilmiş ve temiz olmalıdır. Mevcut kapalı analiz yayını:

```bash
VITE_AUTH_ONLY_PREVIEW=false VITE_TABULAR_ANALYSIS_ENABLED=false npm run build -- --mode cloud-preview
npm run verify:release -- --skip-live
```

Vite build'i `dist/release-manifest.json` içine o build'in commit/ağaç kimliğini, etkin yayın bayraklarını, public Firebase yapılandırmasını (API key yerine fingerprint) ve bütün çıktı dosyalarının SHA-256 değerlerini yazar. Manifest kendini hash'lemez. `--skip-live` yalnız yerel paketi doğrular; yayın kabulü değildir. Kirli ağaçtan build, eski commit, yanlış mod veya açık analiz bayrağı reddedilir. Bu, doğrulanan yerel build sürecinin kaydıdır; imzalı tedarik zinciri kanıtı veya kötü niyetli build operatörüne karşı güvenlik sınırı değildir.

Son commit'in GitHub Quality koşusu başarılı olduktan sonra aynı `dist` mevcut Netlify sitesine yeniden build edilmeden yüklenir (`netlify deploy --prod --no-build --dir dist`). Ardından:

```bash
npm run verify:release
```

Canlı dosya ve rota doğrulamasında geçici bağlantı kesintisi, zaman aşımı ve belirli geçici HTTP durumlarında bir ek GET yapılır. Kalıcı hatada ilgili dosya veya rota görünür. İçerik hash'i, yönlendirme ve SPA HTML kontrolleri ilk tutarsızlıkta durur.

Tam kabul manifest dosyası dahil bütün sunulan dosyaları, lazy paketleri, fontları ve örnek belgeleri canlıdan indirerek karşılaştırır. Yedi SPA rotası aynı doğrulanmış `index.html` içeriğini sunmalıdır. Yalnız Incagen için birebir bilinen statik Netlify hosting yorumu ayrılır; geniş HTML/whitespace normalizasyonu yapılmaz. Redirect, farklı origin, başlık/gövde timeout'u ve hash farkı başarısızlıktır. `_headers`/`_redirects` hosting kontrol dosyaları public asset diye istenmez. Yeni commit veya yeniden build sonrasında eski paket kabulü kullanılamaz.

Paket taraması sunulan metin dosyalarında belirli backend/özel anahtar işaretlerini arar; kaynak credential kontrolünden ayrı katmandır ve bütün sır türlerinin yokluğu garantisi değildir. Firebase web yapılandırması public istemci bilgisidir, Gemini anahtarı değildir. Test fixture'larına gerçek proje anahtarı kopyalanmaz. Tarama kapatılmaz; geçmişteki GitHub uyarısının kapanması dosyadan literal kaldırmakla otomatik kanıtlanmış sayılmaz.

[netlify.toml](../netlify.toml) yalnız `dist` dizinini yayınlar; iç rotalar `index.html` üzerinden açılır. Derleme ortamı mevcut Firebase Web App yapılandırmasıyla eşleşmelidir. Düz `npm run build` derleme kontrolüdür; ortam yapılandırması olmadan hazırlanmış paket canlı yayın olarak kullanılmaz.

Firebase backend'i ayrı dağıtılır:

```bash
npx firebase deploy --only "firestore:rules,storage,functions" --project incagen-eeef4
```

Firebase CLI Node 20+ ister; PowerShell'de `--only` listesi tırnak içinde verilir. Kurallar ve Functions, kodun kullandığı `(default)` Firestore veritabanına ve varsayılan Storage bucket'ına bağlanır. Storage, Functions ve erişim kuralları doğrulanmadan Auth-only sınırı kaldırılmaz. 2 Kasım üretim kabulü ve açık kullanıcı onayı sonrasında mevcut yayın `VITE_AUTH_ONLY_PREVIEW=false` ile belge hazırlığına açıldı. Plan yükseltmesi tek başına backend'in dağıtıldığını veya güvenli olduğunu göstermez. Güncel yayın kapsamı ve sistem davranışı [FLOW](../FLOW.md) içindedir.

### Kapalı analiz backend yayını

Önce temiz Git ağacı, yerel kalite kapıları ve mevcut özel worker denetlenir. `backend:check -- --live` dağıtım öncesinde mevcut/eski kapalı sürümü ve tek hazır Cloud Run revizyonunu (ayrı servis/proje IAM okumaları, image digest, kaynak sınırları, kapalı Functions bayrağı ve runtime servis hesabı) okur; çıktı ortam değerlerini içermez, `functions[].releaseCommit` ile canlıdaki dağıtılmış SHA’yı ve `commitMatched` ile yerel HEAD eşliğini gösterir. Dağıtım sonrasında dört kapalı analiz ucunun beklenen tam SHA’da olduğunu zorunlu kılmak için `--expected-commit <tam-SHA>` kullanılır; eski, eksik veya karışık SHA bu kesin kontrolden geçmez.

```bash
npm run backend:check
npm run backend:check -- --live
npm run backend:check -- --live --expected-commit <40-karakter-tam-SHA>
```

Davetli beta sürümü için `npm run verify:release -- --invite-beta` ön yüz paketinin beklenen açık bayrağını ve canlı dosya eşliğini doğrular. `npm run backend:check -- --live --invite-beta` dört Functions ucunda aynı açık bayrağı, doğrulanmış worker adresini ve güncel tam SHA’yı ister. Bu komutlar salt okunurdur. Kapalı mod doğrulamaları varsayılan kalır. Erişim davetinin ve [beta operasyon kararlarının](BETA-ACCEPTANCE.md#sınırlı-beta-operasyon-durumu-ve-ekip-karar-matrisi) kanıtı ayrıca gerekir.

Mevcut worker’ı yenilerken komut yalnız temiz Git’teki sabit Python girdilerini paketler. Cloud Build çalışması onay verilen projedeki özel kaynak bucket’ını ve mevcut Artifact Registry deposunu kullanır. Aynı Linux imajında tek CPU, 1 GiB ve kapalı ağla sentetik CSV ve XLSX sonucu kontrol edilir. İmaj sürümü arşiv nesnesi ve nesne nesliyle eşleştiğinde mevcut worker’ın image alanı güncellenir. IAM, servis hesabı, yerel ortam ve trafik yapılandırması korunur. `.incagen-local/worker-refresh-*/worker-release.json` önceki ve sonraki digest/revizyonu kaydeder. Geri dönüş gerektiğinde önceki doğrulanmış digest, mevcut worker politikasını koruyan ayrı yayın kararıyla tekrar uygulanır.

```bash
INCAGEN_CLOSED_WORKER_REFRESH=1 npm run backend:worker:refresh
```

Ardından yalnız `prepareAnalysis`, `startAnalysis`, `getAnalysisTables` ve `getAnalysisResult` temiz Git arşivinden geçici dizinde derlenip dağıtılır. Komut, üretime kapalı analiz bayrağını, doğrulanmış worker adresini ve Git SHA’sını aktarır. Kurallar ve diğer uçlar bu dağıtım kapsamında yer almaz. Davetli açık moddan veya kısmi bir kapanış sonrası karışık açık/kapalı durumdan üretime geri dönmek için açıkça seçilen `--rollback-closed` bayrağı kullanılır (yalnız dört analiz ucunu kapatır; Auth, Firestore/Storage kuralları, worker veya `checkGemini` değişmez; kısmi hatada hangi uçların kapandığını ve hangilerinin doğrulama beklediğini raporlayıp otomatik retry yapmadan durur). Sentetik canlı rapor kabulü (`INCAGEN_ACCEPTANCE_ROUTE=synthetic`) bu dört analiz ucuna ek olarak **beşinci uç olan `checkGemini`** için de aynı tam SHA’yı, kapalı analiz bayrağını ve teşhis sınırlarını (`330s`, `1` instance, `1` eşzamanlı istek) zorunlu tutar; bu beşinci uç kendi `--diagnostic-only` komutuyla ayrı dağıtılır. Hesap oluşturmadan ve Gemini çağırmadan beş uç + worker + Netlify eşliğini denetlemek için `--preflight-synthetic` kullanılır; canlı metadata kesin SHA ile doğrulandıktan sonra [kapalı sentetik kabul](TESTING.md#canlı-analiz-kabul-kayıtları) çalıştırılır.

```bash
INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy
INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed
INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --diagnostic-only
npm run backend:check -- --live --expected-commit <40-karakter-tam-SHA>
INCAGEN_CLOUD_CLOSED_ACCEPTANCE=1 INCAGEN_ACCEPTANCE_URL=https://incagen.netlify.app node scripts/accept-tabular-cloud.mjs --preflight-synthetic
INCAGEN_CLOUD_CLOSED_ACCEPTANCE=1 INCAGEN_ACCEPTANCE_URL=https://incagen.netlify.app node scripts/accept-tabular-cloud.mjs --verify-closed
```

Bu kabul yeni Gemini isteği başlatmaz. Sentetik hesap, hazırlık kaydı ve kaynakları doğrulanmış temizlikle kapatılır. Gerçek sağlayıcı kabulü ve [operasyon kararları](BETA-ACCEPTANCE.md#sınırlı-beta-operasyon-durumu-ve-ekip-karar-matrisi) ayrı takip edilir.

### Davetli beta üretim yayını ve acil geri dönüş

Yerleşik davetli beta sürümünde `createAnalysis` (yeni beta kayıtlarına 30 günlük `betaExpiresAt` işareti ekler) ve dört analiz ucu (`prepareAnalysis`, `startAnalysis`, `getAnalysisTables`, `getAnalysisResult`) aynı temiz Git SHA’sıyla ve `INCAGEN_TABULAR_ANALYSIS_ENABLED=true` bayrağıyla birlikte dağıtılır; `checkGemini` teşhis sınırı, özel Cloud Run worker ve `cleanupBetaAnalyses` zamanlayıcısı bu akışta değiştirilmez.

1. Salt okunur davetli yayın planını (proje, bölge, site, worker kimliği/digest, tam SHA, tutarlı 5 uç baseline, canlı Netlify manifesti, `endpointCommitDrift`, GitHub `Quality` kapısı ve önceki yayın/açılış kararı kanıtı) denetleyin:
   ```bash
   npm run backend:functions:deploy -- --invite-beta --plan --prior-evidence <onceki-davetli-yayin.json>
   ```
   *(İlk kapalı açılışta `--prior-evidence` yerine kanonik `--launch-decision <beta-launch-decision.json>` ve isteğe bağlı `--acceptance-evidence <full.json>` verilir. `--ci-evidence <dosya.json>` yalnızca salt okunur `--plan` için çevrimdışı kullanılabilir; gerçek mutasyonda `runId`, `tarik-taskin/Incagen` deposunun `main` dalı için resmî `gh` üzerinden yeniden doğrulanır. Eksik kanıt, karışık canlı baseline, Netlify manifest uyuşmazlığı veya geçmeyen `Quality` durumunda `--plan` `readyToDeploy: false` döndürür, mutasyon başlamaz.)*
2. Temiz tam SHA ve yeşil GitHub `Quality` sonrasında 5 Functions ucunu açık onayla dağıtın (`INCAGEN_INVITE_BETA_DEPLOY=1`); mutasyon başlamadan hemen önce eşzamanlı yayın kayması yeniden okunur:
   ```bash
   INCAGEN_INVITE_BETA_DEPLOY=1 npm run backend:functions:deploy -- --invite-beta --prior-evidence <onceki-davetli-yayin.json> [--expected-live-commit <mevcut-canli-SHA>]
   ```
3. Yalnız davetli moddaki 30 günlük saklama/silme uçlarını (`deleteAnalysis`, `cleanupBetaAnalyses`) `createAnalysis` ve açık analiz uçlarına dokunmadan güncellemek için:
   ```bash
   npm run backend:functions:deploy -- --retention-only --invite-beta --plan
   INCAGEN_INVITE_BETA_DEPLOY=1 npm run backend:functions:deploy -- --retention-only --invite-beta
   ```
4. Aynı tam SHA’dan `VITE_AUTH_ONLY_PREVIEW=false VITE_TABULAR_ANALYSIS_ENABLED=true npm run build -- --mode cloud-preview` paketini `npm run verify:release -- --skip-live --invite-beta` ile doğrulayıp `netlify deploy --prod --no-build --dir dist --site 9a03e44c-44d8-4c0b-8443-91fba5b9abf9` ile yayınlayın (ikinci build yapılmaz) ve ardından `npm run verify:release -- --invite-beta` çalıştırın.
5. **Kısmi hata ve acil geri dönüş sırası:**
   - **Netlify hatası / Firebase’e geçilmedi:** Önceki doğrulanmış Netlify deploy kimliğine dönün; backend açık uçları ve `createAnalysis` son sağlıklı sürümde korunur.
   - **Functions kısmi hatası / yayın sonrası sağlık hatası:** `deploySummary` `succeeded`/`mismatched`/`unreadable`/`untouched` uç durumlarını ve geri dönüş komutunu raporlar. Acil kapatmada önce ön yüzü `VITE_TABULAR_ANALYSIS_ENABLED=false` paketiyle kapatıp (veya son sağlıklı kapalı Netlify dağıtımına dönüp) hemen ardından `INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed` ile açık olan `createAnalysis` ve dört analiz ucunu birlikte kapatın; `diagnoseReleaseDrift` ön yüz/backend bayrak ve SHA uyumsuzluğunu tespit eder.
6. **Kapasite ve yalıtım sınırları:** Günlük kota (`dailyPerUser: 2`, `dailyGlobal: 12` Pasifik günü), 30 günlük `betaExpiresAt` temizliği + 7 günlük Storage soft-delete ve yalnızca emülatörle sınırlı yerel OCR/karşılaştırma kapısı canlı dağıtımda bozulmadan korunur.

## Değişiklik disiplini

[AGENTS.md’deki paketli commit ve dal düzenini](../AGENTS.md#commit-ve-ekip-düzeni) ve [RULES](../RULES.md)'deki kod/stil kurallarını izleyin. Belge ve testleri davranış değişikliğiyle birlikte güncelleyin; ürün limitleri ortak sözleşmeden gelir. Sırlar ve gerçek müşteri verileri Git'e eklenmez.

Özetleme çalışmalarında [referans seti](../fixtures/analysis-reference/README.md) kullanılır. Cevap anahtarları değerlendirme içindir, model girdisine veya retrieval bağlamına verilmez. Hedef mimari ve servis kararları [FLOW](../FLOW.md#kabul-edilen-hedef-mimari--2026-10-10) içinde tutulur.

Canlı sentetik kabul betikleri her koşu için Git dışı `.incagen-local/` kaynak günlüğü oluşturur. Hesap/analiz kimliği yanıtı alınır alınmaz atomik yazılır; önceki yarım koşu korunur. Günlük sır veya yeniden giriş bilgisi içermez. `verified-clean`, üç serviste salt okunur kaynak yokluğu doğrulandığında yazılır; günlük dosyasını silmek kaynak temizliği yerine geçmez. Detaylar [test rehberinde](TESTING.md#yayın-paketi-kabul-testleri).
