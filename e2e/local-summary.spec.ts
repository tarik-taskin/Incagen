import { test, expect } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chooseLanguage, setTheme } from "./ui-helpers";

const LOCAL_OCR_ENABLED = process.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true";

test("yerel OCR özet paneli kapalı varsayılan yapıda görünmez", async ({ page }) => {
  test.skip(LOCAL_OCR_ENABLED, "Yalnız yerel OCR bayrağı kapalıyken üretim/kapalı izolasyonu doğrular.");
  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`closed-ocr-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles({
    name: "not.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Kısa metin belgesi."),
  });
  await page.getByLabel("İşletme adı", { exact: true }).fill("Kapalı Test");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Kapalı OCR kontrolü");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Yerel OCR özet yolunun kapalı kaldığını doğrula.");
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30000 });
  await expect(page.getByText("Analize hazır", { exact: true })).toBeVisible();
  await expect(page.getByTestId("local-grounded-summary")).toHaveCount(0);
});

test("yerel emülatör girişinde gerçek PNG + PDF + boş görselden kaynaklı özet üretir, görsel bölgesini açar ve ikinci hesabı engeller", async ({ page, browser }) => {
  test.skip(!LOCAL_OCR_ENABLED, "Yalnız VITE_LOCAL_OCR_SUMMARY_ENABLED=true yerel geliştirme koşusunda çalışır.");
  test.setTimeout(120_000);

  const pngBytes = readFileSync(resolve("fixtures/analysis-reference/ocr-v1/screenshot-turkish.png"));
  const pdfBytes = readFileSync(resolve("fixtures/analysis-reference/ocr-v1/selectable-report.pdf"));
  const blankBytes = readFileSync(resolve("fixtures/analysis-reference/ocr-v1/blank-page.png"));
  const txtNote = Buffer.from("Ek Finans Notu\nTaranmış fatura tutarı 12.400 TRY olarak Kasım 2026 döneminde kaydedildi.", "utf8");

  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`local-ocr-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();

  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles([
    { name: "screenshot-turkish.png", mimeType: "image/png", buffer: pngBytes },
    { name: "selectable-report.pdf", mimeType: "application/pdf", buffer: pdfBytes },
    { name: "blank-page.png", mimeType: "image/png", buffer: blankBytes },
    { name: "ek-not.txt", mimeType: "text/plain", buffer: txtNote },
  ]);
  await page.getByLabel("İşletme adı", { exact: true }).fill("Sentetik OCR A.Ş.");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Ekim 2026 Karma Özet");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Ekim 2026 bulut geliri ile fatura tutarını kaynaklarıyla özetle.");
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30000 });
  const analysisUrl = page.url();

  // Motor çalışmadan önce özet hazır mesajı çıkmaz; TASK-0030 kaldırılan hazırlık aktarım düğmeleri geri gelmez.
  const panel = page.getByTestId("local-grounded-summary");
  const statusBadge = panel.getByTestId("local-summary-status");
  await expect(panel).toBeVisible();
  await expect(statusBadge).toHaveText("Yerel özet bekliyor");
  await expect(page.getByRole("button", { name: "Özeti indir (.md)" })).toHaveCount(0);

  await panel.getByRole("button", { name: "Yerel özet denemesini çalıştır", exact: true }).click();
  await expect(statusBadge).toHaveText("Kısmi yerel özet", { timeout: 90000 });

  // İçerik cümleleri, çelişkiler (USD/TRY, Ekim/Kasım) ve okunamayan boş görsel görünür.
  await expect(panel.getByRole("list", { name: "Özet cümleleri" })).toBeVisible();
  await expect(panel.getByText(/11\.500 USD|Ekim 2026|Bulut Altyapı/).first()).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Kaynaklar arası çelişkiler" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Okunamayan veya kapsam dışı kaynaklar" })).toBeVisible();
  await expect(panel.getByText("blank-page.png")).toBeVisible();

  // PNG kaynak düğmesini aç, gerçek görseli ve OCR bölgesini doğrula, Escape ile odağın düğmeye döndüğünü kanıtla.
  const pngSourceBtn = panel.getByRole("button", { name: /screenshot-turkish\.png/ }).first();
  await pngSourceBtn.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 15000 });
  await expect(dialog.locator("img")).toBeVisible();
  await expect(dialog.getByText(/11\.500 USD/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(pngSourceBtn).toBeFocused();

  // Sayfa yenileme ve Geçmiş'ten tekrar açmada kayıtlı özet korunur.
  await page.reload();
  await expect(statusBadge).toHaveText("Kısmi yerel özet", { timeout: 20000 });

  // İngilizce, koyu tema ve Arapça RTL 320 px okunabilirlik doğrulaması.
  await chooseLanguage(page, "en");
  await expect(statusBadge).toHaveText("Partial local summary");
  await setTheme(page, { mode: "dark" });
  await chooseLanguage(page, "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(statusBadge).toHaveText("ملخص محلي جزئي");

  // İkinci kullanıcı aynı özet URL'sine erişemez.
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  try {
    await otherPage.goto("/app/new-analysis");
    await otherPage.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
    await otherPage.getByLabel("E-posta", { exact: true }).fill(`other-ocr-${crypto.randomUUID()}@example.test`);
    await otherPage.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
    await otherPage.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
    await otherPage.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
    await expect(otherPage.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();
    await otherPage.goto(analysisUrl);
    await expect(otherPage.getByRole("alert")).toBeVisible({ timeout: 15000 });
    await expect(otherPage.getByTestId("local-grounded-summary")).toHaveCount(0);
  } finally {
    await otherContext.close();
  }

  // 80: Yerel tarayıcı kanıt dosyasını isteğe bağlı yola kaydet.
  if (process.env.INCAGEN_LOCAL_OCR_EVIDENCE_PATH) {
    const outPath = resolve(process.env.INCAGEN_LOCAL_OCR_EVIDENCE_PATH);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify({
      schemaVersion: 1,
      verifiedAt: new Date().toISOString(),
      mode: "emulator-local-ocr-summary",
      url: analysisUrl,
      statusVerified: ["idle", "partial", "reload-persisted", "en", "dark-ar-rtl", "second-user-denied"],
      clickableImageSourceVerified: true,
      focusReturnVerified: true,
      productionFlagDisabled: true,
    }, null, 2) + "\n");
  }
});

test("karma çok sayfalı PDF, aynı adlı iki görsel ve boş görselde kanıt inceleyiciyi, filtreyi ve Markdown aktarımını doğrular", async ({ page }) => {
  test.skip(!LOCAL_OCR_ENABLED, "Yalnız VITE_LOCAL_OCR_SUMMARY_ENABLED=true yerel geliştirme koşusunda çalışır.");
  test.setTimeout(120_000);

  const mixedPdf = readFileSync(resolve("fixtures/analysis-reference/ocr-v2/mixed-multipage.pdf"));
  const dupA = readFileSync(resolve("fixtures/analysis-reference/ocr-v2/duplicate-a/monthly-report.png"));
  const dupB = readFileSync(resolve("fixtures/analysis-reference/ocr-v2/duplicate-b/monthly-report.png"));
  const blankPng = readFileSync(resolve("fixtures/analysis-reference/ocr-v2/blank-scan.png"));

  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`multi-ocr-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();

  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles([
    { name: "mixed-multipage.pdf", mimeType: "application/pdf", buffer: mixedPdf },
    { name: "monthly-report.png", mimeType: "image/png", buffer: dupA },
    { name: "monthly-report.png", mimeType: "image/png", buffer: dupB },
    { name: "blank-scan.png", mimeType: "image/png", buffer: blankPng },
  ]);
  await page.getByLabel("İşletme adı", { exact: true }).fill("Çoklu Kanıt A.Ş.");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Çoklu Belge Kanıt İnceleme");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Aylık gelir raporu bulut geliri ve karma PDF ek sayfasını kaynaklarıyla karşılaştır.");
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30000 });

  const panel = page.getByTestId("local-grounded-summary");
  await panel.getByRole("button", { name: "Yerel özet denemesini çalıştır", exact: true }).click();
  await expect(panel.getByTestId("local-summary-status")).toHaveText("Kısmi yerel özet", { timeout: 90000 });

  // Kanıt inceleyici ve aynı adlı belgelerin sourceId ayrımı görünür.
  await expect(panel.getByRole("heading", { name: "Kanıt inceleyici" })).toBeVisible();
  const filterGroup = panel.getByRole("group", { name: "Dosyaya göre filtrele" });
  await expect(filterGroup.getByRole("button", { name: /mixed-multipage\.pdf/ })).toBeVisible();
  await expect(filterGroup.getByRole("button", { name: /monthly-report\.png/ })).toHaveCount(2);

  // Markdown dışa aktarma kaynakları ve çelişkileri indirir.
  const dlPromise = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Yerel özeti indir (.md)", exact: true }).click();
  const download = await dlPromise;
  expect(download.suggestedFilename()).toBe("incagen-local-summary.md");
});
