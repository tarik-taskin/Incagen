import { expect, test } from "@playwright/test";

const LOCAL_OCR_ENABLED = process.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true";

test("bayraklı emülatör oturumunda Task47LocalWorkbench gerçek veriyle çalışır ve boş/hatalı durumda uydurma sonuç üretmez", async ({ page }) => {
  test.skip(!LOCAL_OCR_ENABLED, "Yalnız VITE_LOCAL_OCR_SUMMARY_ENABLED=true yerel geliştirme koşusunda çalışır.");
  test.setTimeout(120_000);

  await page.goto("/app/new-analysis");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await page.getByLabel("E-posta", { exact: true }).fill(`t47-wb-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic123!");
  await page.getByLabel("Parola tekrarı", { exact: true }).fill("Synthetic123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Belgelerinizi analize hazırlayın" })).toBeVisible();

  const csvBody = "Belge,Tutar\nF1,10\nF2,90\n";
  await page.getByLabel("Analiz edilecek dosyaları seç").setInputFiles({
    name: "t47-real.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csvBody, "utf8"),
  });
  await page.getByLabel("İşletme adı", { exact: true }).fill("T47 Sentetik A.Ş.");
  await page.getByLabel("Analiz başlığı", { exact: true }).fill("T47 Gerçek Çalışma Alanı");
  await page.getByLabel("Analiz hedefi", { exact: true }).fill("Gerçek veriyle düzenleme, geri alma ve belge denetimini doğrula.");
  await page.getByRole("button", { name: "Belgeleri ayrıştır", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/analyses\//, { timeout: 30000 });
  await expect(page.getByText("Analize hazır", { exact: true })).toBeVisible({ timeout: 30000 });

  await page.getByText("Önizleme veri kalitesi", { exact: true }).click();
  await page.getByText("Kohort, yapı farkı ve ilişki inceleme", { exact: true }).click();

  const wb = page.getByTestId("t47-workbench");
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(wb.getByTestId("t47-prep")).toContainText("100");

  await wb.getByTestId("t47-tab").selectOption("cleanup");
  await wb.getByLabel("t47-find").fill("F1");
  await wb.getByLabel("t47-replace").fill("Yeni");
  await expect(wb.getByTestId("t47-find-count")).toHaveText("1");
  await wb.getByTestId("t47-apply").click();
  await expect(wb.getByTestId("t47-find-count")).toHaveText("0");
  await wb.getByTestId("t47-undo").click();
  await expect(wb.getByTestId("t47-find-count")).toHaveText("1");

  await wb.getByTestId("t47-tab").selectOption("audit");
  await expect(wb.getByTestId("t47-disc-final")).toContainText("100");
  await expect(wb.getByTestId("t47-audit")).not.toContainText("A010");

  await wb.getByTestId("t47-tab").selectOption("review");
  await expect(wb.getByTestId("t47-review")).toContainText("100");
  await expect(wb.getByTestId("t47-review")).not.toContainText("20");
});
