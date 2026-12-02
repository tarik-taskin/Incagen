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

Saklama süresi, kapsam ve rapor erişimi kapatıldıktan sonra yarım kalan silmenin nasıl sürdürüleceği onay kaydına girer. Önce sentetik kayıtla kaydın ve iki Storage yolunun birlikte silindiğini, aktif işin korunduğunu ve tekrarın güvenli olduğunu doğrulayın. TTL ve lifecycle ancak bu sıralamaya zarar vermeyen kayıt ve nesnelere uygulanabilir. Mevcut ürün kaynakları için uygulama komutu bu planda yoktur.

## 3. Kurulum Sonrası Doğrulama ve Acil Geri Kapatma

```bash
# Salt okunur canlı envanter doğrulaması
npm run acceptance:ops

# Tüm plan adımlarını JSON olarak görmek için
npm run acceptance:ops -- --plan

# Acil durumda analiz kapısını geri kapatma
INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed
```
