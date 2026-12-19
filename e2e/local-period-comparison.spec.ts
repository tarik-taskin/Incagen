import { Buffer } from "node:buffer";
import { expect, test } from "@playwright/test";

const LOCAL_OCR_ENABLED = process.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true";

test("yerel dönem karşılaştırma prototipi kapalı varsayılan yapıda görünmez", async ({ page }) => {
  test.skip(LOCAL_OCR_ENABLED, "Yalnız yerel bayrak kapalıyken üretim izolasyonunu doğrular.");
  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`closed-cmp-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("İşletme adı", { exact: true }).fill("Kapalı Test");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Kapalı Karşılaştırma");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Karşılaştırma prototipinin kapalı kaldığını doğrula.");
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles([
    { name: "q1.csv", mimeType: "text/csv", buffer: Buffer.from("Ekip,Gelir\nAlfa,100\n") },
    { name: "q2.csv", mimeType: "text/csv", buffer: Buffer.from("Ekip,Gelir\nAlfa,120\n") },
  ]);
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30_000 });
  await expect(page.getByTestId("local-period-comparison")).toHaveCount(0);
});

test("yerel normal girişte iki CSV arasında deterministik fark, kaynak satırı, yenileme korunumu ve aynı dönem uyarısını doğrular", async ({ page }) => {
  test.skip(!LOCAL_OCR_ENABLED, "Yalnız VITE_LOCAL_OCR_SUMMARY_ENABLED=true yerel geliştirme koşusunda çalışır.");
  test.setTimeout(90_000);

  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`cmp-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();

  await page.getByLabel("İşletme adı", { exact: true }).fill("Karşılaştırma A.Ş.");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Q1 ve Q2 Gelir Karşılaştırması");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Q1 ve Q2 dönemlerini gruplarına göre karşılaştır.");
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles([
    { name: "q1.csv", mimeType: "text/csv", buffer: Buffer.from("Ekip,Gelir\nAlfa,100\nBeta,50\n") },
    { name: "q2.csv", mimeType: "text/csv", buffer: Buffer.from("Ekip,Gelir\nAlfa,120\nGamma,60\n") },
  ]);
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30_000 });

  const cmp = page.getByTestId("local-period-comparison");
  await expect(cmp).toBeVisible({ timeout: 20_000 });
  await expect(cmp.getByTestId("period-delta-value")).toContainText("+30 TRY");
  await expect(cmp.getByTestId("period-percent-value")).toContainText("+20%");

  // Grup karşılaştırması: Alfa ortak, Beta 2. dönemde yok, Gamma 2. dönemde eklendi.
  const groupTable = cmp.getByRole("table", { name: "Grup karşılaştırması" });
  await expect(groupTable).toContainText("İki dönemde ortak");
  await expect(groupTable).toContainText("2. dönemde eklendi");
  await expect(groupTable).toContainText("2. dönemde bulunmuyor");

  // 1. dönem kaynak satırları ayrı açılır ve Escape ile kapanır.
  await cmp.getByRole("button", { name: /1\. dönem satırları/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("q1.csv");
  await expect(dialog).toContainText("Alfa");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Birim değişimi sessionStorage'da korunur ve reload sonrası aynı kalır.
  await cmp.locator("#cmp-first-unit").selectOption("EUR");
  await cmp.locator("#cmp-second-unit").selectOption("EUR");
  await page.reload();
  await expect(cmp.getByTestId("period-delta-value")).toContainText("+30 EUR", { timeout: 20_000 });

  // Aynı dönem seçildiğinde uyarı gösterir.
  const firstTableVal = await cmp.locator("#cmp-first-table").inputValue();
  await cmp.locator("#cmp-second-table").selectOption(firstTableVal);
  await expect(cmp).toContainText("Aynı kaynak ve çalışma sayfası iki dönem olarak seçilemez");
});
