# Incagen — Sınırlı Beta Operasyon Kurulum Rehberi (`incagen-eeef4`)

Bu dizindeki şablonlar, davetli CSV/XLSX beta açılışı (`TASK-0013`) öncesinde eksik kalan Cloud Monitoring, Firestore TTL ve Cloud Storage saklama politikalarını en az yetkiyle kurmak için hazırlanmıştır. **Hiçbir dosya otomatik uygulanmaz; proje sahibi onayıyla çalıştırılır.**

## 1. Cloud Monitoring Bildirim Kanalı ve 3 Uyarı Politikası

```bash
# 1) E-posta bildirim kanalı oluşturun (çıktıdaki kanal adını NOTIFICATION_CHANNEL_ID olarak alın)
gcloud beta monitoring channels create \
  --project=incagen-eeef4 \
  --display-name="Incagen Beta Alerts" \
  --type=email \
  --channel-labels=email_address=<ALERT_EMAIL>

# 2) 3 zorunlu uyarı politikasını uygulayın
gcloud alpha monitoring policies create \
  --project=incagen-eeef4 \
  --notification-channels=<NOTIFICATION_CHANNEL_ID> \
  --policy-from-file=ops/monitoring/functions-5xx-alert.json

gcloud alpha monitoring policies create \
  --project=incagen-eeef4 \
  --notification-channels=<NOTIFICATION_CHANNEL_ID> \
  --policy-from-file=ops/monitoring/functions-latency-alert.json

gcloud alpha monitoring policies create \
  --project=incagen-eeef4 \
  --notification-channels=<NOTIFICATION_CHANNEL_ID> \
  --policy-from-file=ops/monitoring/python-worker-alert.json
```

## 2. Veri Saklama (Firestore TTL ve Storage Lifecycle)

Önce saklama süresini (`<RETENTION_DAYS>`, örn. `30` veya `90` gün) onaylayın; [lifecycle-delete.example.json](storage/lifecycle-delete.example.json) kopyasında `age` değerini kararınıza göre güncelleyin:

```bash
# Firestore TTL alanını etkinleştirme
gcloud firestore fields ttls update <TTL_FIELD> \
  --project=incagen-eeef4 \
  --database="(default)" \
  --collection-group=<COLLECTION_GROUP> \
  --enable-ttl

# Cloud Storage lifecycle kuralını uygulama
gcloud storage buckets update gs://incagen-eeef4.firebasestorage.app \
  --project=incagen-eeef4 \
  --lifecycle-file=ops/storage/lifecycle-delete.example.json
```

## 3. Kurulum Sonrası Doğrulama ve Acil Geri Kapatma

```bash
# Salt okunur canlı envanter doğrulaması
npm run acceptance:ops

# Tüm plan adımlarını JSON olarak görmek için
npm run acceptance:ops -- --plan

# Acil durumda analiz kapısını geri kapatma
INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed
```
