import { Buffer } from "node:buffer";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import tr from "../src/i18n/locales/tr.json" with { type: "json" };
import en from "../src/i18n/locales/en.json" with { type: "json" };
import de from "../src/i18n/locales/de.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import ar from "../src/i18n/locales/ar.json" with { type: "json" };
import { chooseLanguage, setTheme } from "./ui-helpers";
import { emulatorPorts } from "../src/lib/emulator-ports";

const ports = emulatorPorts(process.env.INCAGEN_TEST_PORT_BASE);

// Yalnız izole test ortamında benzersiz sentetik hesap ve yükleme taslağı oluşturur.
async function openDraft(page: Page) {
  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`preparation-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();
  await page.getByLabel("İşletme adı", { exact: true }).fill("Sentetik Teknoloji");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Belge kapsamı");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Belgedeki konuları kaynaklarıyla incele");
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles({ name: "kapsam.txt", mimeType: "text/plain", buffer: Buffer.from("Sentetik hizmet faaliyetleri ve kaynak kontrolü.") });
}

// Ekranı gereksiz bekleme eklemeden ağ olayında tutmak için testin açtığı bir kapı üretir.
function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

async function checkLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
}

test("oluşturma, gerçek yükleme ve hazırlama ayrı görünür; rota/dil değişimi işlemi kesmez; teknik bilgiler saklanır", async ({ page }, testInfo) => {
  await openDraft(page);
  const creation = gate(), upload = gate(), preparation = gate();
  await page.route("**/createAnalysis", async route => { await creation.promise; await route.continue(); });
  await page.route(new RegExp(`http://127\\.0\\.0\\.1:${ports.storage}/v0/b/.+/o`), async route => {
    if (["POST", "PUT"].includes(route.request().method())) await upload.promise;
    await route.continue();
  });
  await page.route("**/prepareAnalysis", async route => { await preparation.promise; await route.continue(); });
  try {
    const dropzone = page.getByRole("group", { name: "Dosya seçim alanı" });
    await expect(dropzone.getByRole("status")).toHaveText("Seçime 1 dosya eklendi");
    await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
    await expect(dropzone.getByRole("button", { name: "Belgeleri seç" })).toBeDisabled();
    await expect(dropzone.getByRole("status")).toBeEmpty();
    const status = page.getByRole("region", { name: "Belge hazırlama durumu", exact: true });
    await expect(status).toContainText("Çalışma oluşturuluyor");
    await expect(status.getByRole("progressbar")).toHaveCount(0);
    await expect(status.getByRole("link", { name: "İşlemi izle", exact: true })).toHaveCount(0);
    creation.release();
    await expect(status).toContainText("Dosyalar yükleniyor");
    await expect(status).toContainText("kapsam.txt");
    await expect(status.getByRole("progressbar")).toHaveAttribute("value", "0");
    await checkLayout(page);
    await page.screenshot({ path: testInfo.outputPath("upload-stage.png"), fullPage: true });
    upload.release();
    await expect(status).toContainText("Belgeler hazırlanıyor");
    await expect(status.getByRole("progressbar")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Yüklemeyi iptal et", exact: true })).toHaveCount(0);
    for (const [code, catalog] of Object.entries({ tr, en, de, es, ar })) {
      await chooseLanguage(page, code);
      await expect(page.getByRole("region", { name: catalog["Belge hazırlama durumu"], exact: true })).toContainText(catalog["Belgeler hazırlanıyor"]);
      const picker = page.getByRole("button", { name: catalog["Belgeleri seç"], exact: true });
      await expect(picker).toBeDisabled();
      await expect(picker).toHaveAccessibleDescription(catalog["Hazırlık sırasında dosya seçimi duraklatılır."]);
      await checkLayout(page);
      if (code === "ar") await page.screenshot({ path: testInfo.outputPath("preparation-rtl.png"), fullPage: true });
    }
    await chooseLanguage(page, "tr");
    const nav = page.getByRole("navigation", { name: testInfo.project.name === "mobile-chromium" ? "Mobil navigasyon" : "Ana navigasyon" });
    await nav.getByRole("link", { name: "Geçmiş", exact: true }).click();
    await expect(status).toHaveCount(1);
    await expect(status).toContainText("Belgeler hazırlanıyor");
    await setTheme(page, { mode: "dark" });
    await checkLayout(page);
    await page.screenshot({ path: testInfo.outputPath("preparation-compact-dark.png"), fullPage: true });
    await nav.getByRole("link", { name: "Yeni analiz", exact: true }).click();
    preparation.release();
    // Yeni açılan sayfada geç gelen tamamlama kullanıcıyı zorla başka rotaya atmaz; bildirimden açılabilir.
    await expect(page).toHaveURL(/\/app\/new-analysis$/);
    await expect(status).toContainText("Belgeleriniz hazır", { timeout: 30000 });
    await checkLayout(page);
    await page.getByRole("link", { name: "Hazırlık özetini aç", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30000 });
    await expect(page.getByText("Analize hazır", { exact: true })).toBeVisible();
    const details = page.locator("details").filter({ has: page.getByText("Teknik ayrıntılar", { exact: true }) });
    await expect(details).not.toHaveAttribute("open");
    await expect(page.getByRole("list", { name: "Hazırlanan belgeler" }).getByText("kapsam.txt")).toBeVisible();
    await checkLayout(page);
    await page.screenshot({ path: testInfo.outputPath("prepared-dark.png"), fullPage: true });
    await page.getByText("Teknik ayrıntılar", { exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(details.getByText("text/plain", { exact: true })).toBeVisible();
    await setTheme(page, { mode: "light" });
    await checkLayout(page);
    await page.screenshot({ path: testInfo.outputPath("prepared-details-light.png"), fullPage: true });
  } finally { creation.release(); upload.release(); preparation.release(); }
});

test("arka planda hazırlama başka sayfada biterse kullanıcıyı yerinden etmez ve bildirimden özet açılır", async ({ page }, testInfo) => {
  await openDraft(page);
  const preparation = gate();
  await page.route("**/prepareAnalysis", async route => { await preparation.promise; await route.continue(); });
  try {
    await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
    const status = page.getByRole("region", { name: "Belge hazırlama durumu", exact: true });
    await expect(status).toContainText("Belgeler hazırlanıyor", { timeout: 30000 });
    const nav = page.getByRole("navigation", { name: testInfo.project.name === "mobile-chromium" ? "Mobil navigasyon" : "Ana navigasyon" });
    await nav.getByRole("link", { name: "Geçmiş", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/history$/);
    preparation.release();
    await expect(status).toContainText("Belgeleriniz hazır", { timeout: 30000 });
    await expect(page).toHaveURL(/\/app\/history$/);
    await page.getByRole("link", { name: "Hazırlık özetini aç", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30000 });
    await expect(page.getByText("Analize hazır", { exact: true })).toBeVisible();
  } finally { preparation.release(); }
});

test("çevrimdışı uyarısı beş dilde tek kalır; yeniden bağlantı ve iç gezinme taslağı değiştirmez", async ({ page, context }, testInfo) => {
  await openDraft(page);
  let operations = 0;
  page.on("request", request => { if (request.url().endsWith("/createAnalysis")) operations++; });
  const nav = page.getByRole("navigation", { name: testInfo.project.name === "mobile-chromium" ? "Mobil navigasyon" : "Ana navigasyon" });
  await nav.getByRole("link", { name: "Geçmiş", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Geçmiş analizleriniz", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Yeni analiz", exact: true }).click();
  await context.setOffline(true);
  try {
    for (const [code, catalog] of Object.entries({ tr, en, de, es, ar })) {
      await chooseLanguage(page, code);
      await expect(page.getByText(catalog["Çevrimdışı görünüyorsunuz"], { exact: true })).toHaveCount(1);
      await expect(page.getByLabel(catalog["Analiz hedefi"], { exact: true })).toHaveValue("Belgedeki konuları kaynaklarıyla incele");
      await checkLayout(page);
    }
    await chooseLanguage(page, "tr");
    await setTheme(page, { mode: "dark" });
    await checkLayout(page);
    await page.screenshot({ path: testInfo.outputPath("offline-dark.png"), fullPage: true });
    await nav.getByRole("link", { name: "Geçmiş", exact: true }).click();
    await expect(page.getByText("Çevrimdışı görünüyorsunuz", { exact: true })).toHaveCount(1);
    await nav.getByRole("link", { name: "Yeni analiz", exact: true }).click();
    await expect(page.getByText("kapsam.txt", { exact: true })).toBeVisible();
    expect(operations).toBe(0);
  } finally { await context.setOffline(false); }
  await expect(page.getByText("Çevrimdışı görünüyorsunuz", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Analiz başlığı", { exact: true })).toHaveValue("Belge kapsamı");
  expect(operations).toBe(0);
});

test("yerel dosyalar sekme kapatmada native onay ister; temizlenince yenileme onay istemez", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Native ayrılma diyaloğu tarayıcı ve cihaz desteğine bağlıdır.");
  await openDraft(page);
  await page.getByLabel("Analiz başlığı", { exact: true }).click();
  const pending = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await pending;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  expect(page.isClosed()).toBe(false);
  await expect(page.getByText("kapsam.txt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tümünü temizle", exact: true }).click();
  let prompts = 0;
  page.on("dialog", async next => { prompts++; await next.dismiss(); });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın", exact: true })).toBeVisible();
  expect(prompts).toBe(0);
});

test("karma belge hazırlığında bozuk dosya ayrılır, sağlam kaynaklar yenilemede ve onayda korunur", async ({ page }) => {
  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`mixed-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();
  await page.getByLabel("İşletme adı", { exact: true }).fill("Karma Teknoloji");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Karma Belge Testi");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Sağlam belgeleri koruyup bozuk dosyayı ayır");
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles([
    { name: "saglam.txt", mimeType: "text/plain", buffer: Buffer.from("Sağlam belge metni ve özet verisi.") },
    { name: "gelir.csv", mimeType: "text/csv", buffer: Buffer.from("Kanal,Tutar\nWeb,1200\n") },
    { name: "bozuk.pdf", mimeType: "application/pdf", buffer: Buffer.from("corrupt-pdf-bytes") },
  ]);
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Belgeleri gözden geçirin" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("list", { name: "Belge kontrolü" })).toContainText("saglam.txt");
  await expect(page.getByRole("list", { name: "Belge kontrolü" })).toContainText("gelir.csv");
  await expect(page.getByRole("list", { name: "Belge kontrolü" })).toContainText("Okunamadı");

  // Tarayıcı yenilense bile inceleme durumu ve sağlam kaynak listesi korunur.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Belgeleri gözden geçirin" })).toBeVisible({ timeout: 20_000 });
  await checkLayout(page);

  await page.getByRole("button", { name: "Yalnız 2 belgeyle devam et", exact: true }).click();
  await expect(page.getByText("Analize hazır", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByText("Hazırlanan belgeler", { exact: true }).click();
  const preparedList = page.getByLabel("Hazırlanan belgeler", { exact: true });
  await expect(preparedList.getByText("saglam.txt").first()).toBeVisible();
  await expect(preparedList.getByText("gelir.csv").first()).toBeVisible();
  await expect(page.getByText("Kapsam dışında kalan 1 belge")).toBeVisible();
});

test("iki dosyadan biri yüklendikten sonra kesilen yükleme Geçmişten açılır, yalnız eksik dosya yüklenip rapor tamamlanır", async ({ page }) => {
  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`resume-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();

  const file0Bytes = Buffer.from("Birinci saglam belge icerigi.", "utf8");
  const file1Bytes = Buffer.from("Ikinci eksik belge icerigi.", "utf8");
  await page.getByLabel("İşletme adı", { exact: true }).fill("Kesinti A.Ş.");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("Kesinti Sonrası Yükleme");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("İlk dosya korunurken eksik ikinci dosyayı yükle.");
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles([
    { name: "birinci.txt", mimeType: "text/plain", buffer: file0Bytes },
    { name: "ikinci.txt", mimeType: "text/plain", buffer: file1Bytes },
  ]);

  let abortedSecond = false;
  await page.route(new RegExp(`http://127\\.0\\.0\\.1:${ports.storage}/v0/b/.+/o`), async route => {
    const req = route.request();
    if (["POST", "PUT"].includes(req.method()) && req.url().includes("file-1") && !abortedSecond) {
      abortedSecond = true;
      await route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: 403, message: "Permission denied" } }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("İşlem tamamlanamadı", { timeout: 30_000 });
  const resumeUrl = await page.getByRole("link", { name: "Son işlemi aç", exact: true }).getAttribute("href");
  expect(resumeUrl).toMatch(/\/app\/analyses\//);

  // Sayfayı Geçmiş üzerinden yeniden aç; birinci dosya sunucuda korunur, yalnız ikinci.txt yeniden seçilip yüklenir.
  await page.unrouteAll();
  await page.goto("/app/history");
  await page.getByRole("link", { name: "Kesinti Sonrası Yükleme" }).click();
  const resumeSection = page.getByTestId("resume-upload-section");
  await expect(resumeSection).toBeVisible({ timeout: 20_000 });
  await expect(resumeSection).toContainText("Sunucuda korundu", { timeout: 15_000 });
  await expect(resumeSection).toContainText("Eksik · yeniden seçin");

  // Yanlış boyutlu dosya reddedilir.
  await resumeSection.getByLabel("Eksik dosyaları seç").setInputFiles({
    name: "ikinci.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("kisa"),
  });
  await expect(resumeSection.getByRole("alert")).toContainText("eşleşmiyor");

  // Doğru eksik dosya seçilir ve yalnız file-1 yüklenerek analiz hazırlanır.
  const uploadedUrls: string[] = [];
  page.on("request", req => {
    if (["POST", "PUT"].includes(req.method()) && req.url().includes("/v0/b/")) {
      uploadedUrls.push(req.url());
    }
  });
  await resumeSection.getByLabel("Eksik dosyaları seç").setInputFiles({
    name: "ikinci.txt",
    mimeType: "text/plain",
    buffer: file1Bytes,
  });
  await resumeSection.getByRole("button", { name: "Yüklemeyi sürdür", exact: true }).click();
  await expect(page.getByText("Analize hazır", { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(uploadedUrls.some(u => u.includes("file-0"))).toBe(false);
  expect(uploadedUrls.some(u => u.includes("file-1"))).toBe(true);
});

test("0041/001-050: kısmi seçim, uzantısız CSV önerisi, aynı içerik uyarısı, geri al, sıralama ve yerel okuma önizlemesi çalışır", async ({ page }) => {
  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`intake-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();

  const csvBody = Buffer.from("Ürün;Tutar\nŞapka;100\nGömlek;200\n");
  const input = page.getByLabel("Analiz edilecek dosyaları seç");
  await input.setInputFiles([
    { name: "ilk.csv", mimeType: "text/csv", buffer: csvBody },
    { name: "kopya.csv", mimeType: "text/csv", buffer: csvBody },
    { name: "satis", mimeType: "", buffer: Buffer.from("a,b\n1,2\n3,4\n") },
  ]);

  await expect(page.getByText("Kısmi seçim: 2 dosya eklendi, 1 dosya reddedildi.")).toBeVisible();
  await expect(page.getByText(/İçerik CSV biçimine benziyor/)).toBeVisible();
  await expect(page.getByText(/Aynı içeriğe sahip farklı adlı dosyalar algılandı/)).toBeVisible();

  // Sıralama ve geri alma.
  await page.getByRole("button", { name: "kopya.csv dosyasını yukarı taşı" }).click();
  const list = page.getByRole("list", { name: "Seçilen dosyalar" });
  await expect(list.getByRole("listitem").first()).toContainText("kopya.csv");
  await page.getByRole("button", { name: "ilk.csv dosyasını kaldır" }).click();
  await expect(list).not.toContainText("ilk.csv");
  await page.getByRole("button", { name: "Son kaldırılanı geri al" }).click();
  await expect(list).toContainText("ilk.csv");

  // Yerel okuma önizlemesi ve ayraç değişikliği (kota/ağ yok).
  await page.getByText("Yerel okuma önizlemesi").first().click();
  await expect(page.getByRole("cell", { name: "Şapka" })).toBeVisible();
  await checkLayout(page);
});
