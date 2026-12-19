# Incagen — Sınırlı Beta Operasyon Kurulum Rehberi (`incagen-eeef4`)

Bu dizindeki şablonlar davetli CSV/XLSX beta açılışı (`TASK-0013`) için Cloud Monitoring kurulumunu hazırlar. Kanal ve adres, proje sahibinin kararıyla belirlenir.

## 1. Cloud Monitoring Bildirim Kanalı ve 3 Uyarı Politikası

```bash
# 1) E-posta bildirim kanalı oluşturun (çıktıdaki kanal adını NOTIFICATION_CHANNEL_ID olarak alın)
gcloud beta monitoring channels create \
  --project=incagen-eeef4 \
  --display-name="Incagen Beta Alerts" \
  --type=email \
  --channel-labels=email_address=<ALERT_EMAIL>

# 2) 3 zorunlu uyarı politikasını uygulayın
gcloud monitoring policies create \
  --project=incagen-eeef4 \
  --notification-channels=<NOTIFICATION_CHANNEL_ID> \
  --policy-from-file=ops/monitoring/analysis-timeout-alert.json

gcloud monitoring policies create \
  --project=incagen-eeef4 \
  --notification-channels=<NOTIFICATION_CHANNEL_ID> \
  --policy-from-file=ops/monitoring/model-rejection-alert.json

gcloud monitoring policies create \
  --project=incagen-eeef4 \
  --notification-channels=<NOTIFICATION_CHANNEL_ID> \
  --policy-from-file=ops/monitoring/functions-5xx-alert.json
```

`acceptance:ops` içindeki `verifiedChecks` üç farklı koşulu ve etkin kanala bağlantıyı doğrular. Proje sahibi ayrıca test bildirimini alıp çağrı süresi aşımını, model doğrulama reddini ve Functions/worker 5xx olayını onay kaydına bağlar. [Cloud Logging uyarıları](https://docs.cloud.google.com/logging/docs/alerting/log-based-alerts)

## 2. Veri Saklama ve Temizlik

Firestore TTL ve Storage lifecycle bağımsız çalışır. `users/` veya `derived/` için genel yaş kuralı, Geçmiş’te hâlâ görünen raporun kaynağını silebilir. Mevcut `deleteAnalysis` akışı önce kaydı siliniyor durumuna getirir, bağlı dosyaları kaldırır ve kaydı en son siler. [Firestore TTL](https://docs.cloud.google.com/firestore/native/docs/ttl) · [Storage lifecycle](https://docs.cloud.google.com/storage/docs/lifecycle)

Davetli erişimde oluşturulan ve yalnız CSV/XLSX içeren kayıtlar 30 günlük son kullanma tarihi alır. Önceden oluşturulmuş kayıtlar bu işareti almaz. Cloud Scheduler `cleanupBetaAnalyses` işlevini 15 dakikada bir çağırır. İşlev hazır Firestore `betaExpiresAt` koleksiyon grubu indeksinden vadesi gelen kayıtları seçer, etkin işleri korur ve `deleteAnalysis` ile aynı silme sırasını kullanır. İşlem yarıda kalırsa sonraki çalışma devam eder. Storage'ın yedi günlük soft-delete süresi ayrıca uygulanır.

Önce sınırlı alan indeksini hazır edin. Kapalı adayda `INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --retention-only` ile üç ilgili işlevi dağıtın. `acceptance:ops` üzerinden işin etkin, hedefinin kimlik doğrulamalı, indeksin hazır ve üç Functions ucunun aynı aday SHA’sında olduğunu doğrulayın. Ardından yalnız sentetik bir kaydın ve iki Storage yolunun planlanmış silmeyle birlikte kaldırıldığını onay kaydına bağlayın.

## 3. Kurulum Sonrası Doğrulama ve Acil Geri Kapatma

```bash
# Salt okunur canlı envanter doğrulaması
npm run acceptance:ops

# Tüm plan adımlarını JSON olarak görmek için
npm run acceptance:ops -- --plan

# Acil durumda analiz kapısını geri kapatma
INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed
```

## 4. Kota, Kapasite ve Geri Kapatma Değişmezleri

- **Günlük kota sınırları:** Kullanıcı başına `dailyPerUser: 2` (İstanbul takvim günü), proje geneli `dailyGlobal: 12` (Pasifik takvim günü, TTL ve atomik transaction korumalı).
- **Saklama ve soft-delete:** Davetli beta analiz kayıtları `betaExpiresAt` (+30 gün) ile `cleanupBetaAnalyses` tarafından temizlenir; kalıcı silme sonrası Storage nesneleri 7 günlük (`604.800` sn) soft-delete korumasıyla tutulur.
- **Geri kapatma değişmezi:** `--rollback-closed`, açık `createAnalysis` ve dört analiz ucunu birlikte kapalı (`INCAGEN_TABULAR_ANALYSIS_ENABLED=false`) duruma çeker; `checkGemini` kapalı kalır ve emülatöre özgü yerel özet/karşılaştırma uçları üretime hiç dağıtılmaz.
