import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale, t, type Locale } from "../i18n/runtime";
import { NewAnalysisPage } from "./new-analysis-page";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { WorkspaceProvider } from "../components/workspace-provider";
import { WorkspaceContext, type WorkspaceState } from "../lib/workspace-context";

// Sayfayı gerçek oturum içi taslak sağlayıcısıyla test eder.
function renderPage() {
  return render(<MemoryRouter><WorkspaceProvider><NewAnalysisPage /></WorkspaceProvider></MemoryRouter>);
}

// Test kullanıcısını dosya seçicinin accept filtresini uygulamadan ve yapay yazma gecikmesi olmadan başlatır.
function setupUser() {
  return userEvent.setup({ applyAccept: false, delay: null });
}

afterEach(() => act(() => setLocale("tr")));

describe("NewAnalysisPage", () => {
  it.each<Locale>(["tr", "en", "de", "es", "ar"])("%s: örnek hedefi seçili dilde ekler; tekrar seçim ve dil değişiminden sonra özgün metni geri alır", async locale => {
    setLocale(locale);
    const user = setupUser();
    renderPage();
    const field = screen.getByLabelText(t("Analiz hedefi"));
    await user.type(field, "Özgün müşteri sorum");
    await user.click(screen.getByRole("button", { name: t("Satış değişimi") }));
    const example = t("Satışların dönemler arasında nasıl değiştiğini ve hangi kategorilerin öne çıktığını görmek istiyorum.");
    expect(field).toHaveValue(example);
    expect(example.length).toBeLessThanOrEqual(500);
    if (locale !== "tr") expect(example).not.toBe("Satışların dönemler arasında nasıl değiştiğini ve hangi kategorilerin öne çıktığını görmek istiyorum.");
    await user.click(screen.getByRole("button", { name: t("Müşteri geri bildirimleri") }));
    expect(field).toHaveValue(t("Müşteri yorumlarındaki tekrar eden sorunları ve iyileştirme önceliklerini anlamak istiyorum."));
    act(() => setLocale(locale === "tr" ? "en" : "tr"));
    await user.click(screen.getByRole("button", { name: t("Geri al") }));
    expect(field).toHaveValue("Özgün müşteri sorum");
    expect(screen.queryByRole("button", { name: t("Geri al") })).not.toBeInTheDocument();
  });

  it("boş hedefe eklenen örneği temizleyebilir; örnekten sonra yazılan metin için eski geri almayı göstermez", async () => {
    const user = setupUser();
    renderPage();
    const field = screen.getByLabelText("Analiz hedefi");
    await user.click(screen.getByRole("button", { name: "Satış değişimi" }));
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    expect(field).toHaveValue("");
    await user.type(field, "Özgün hedef");
    await user.click(screen.getByRole("button", { name: "Satış değişimi" }));
    await user.type(field, " Özellikle son çeyreği incele.");
    expect(screen.queryByRole("button", { name: "Geri al" })).not.toBeInTheDocument();
    expect(field).toHaveValue(t("Satışların dönemler arasında nasıl değiştiğini ve hangi kategorilerin öne çıktığını görmek istiyorum.") + " Özellikle son çeyreği incele.");
  });

  it("hedef boşsa hazırlığı başlatmaz; kullanıcı girdilerini koruyarak soruyu belirtmesini ister", async () => {
    const user = setupUser();
    renderPage();
    await user.upload(screen.getByLabelText("Analiz edilecek dosyaları seç"), new File(["test"], "faaliyet.txt", { type: "text/plain" }));
    await user.type(screen.getByLabelText("İşletme adı"), "Sentetik İşletme");
    await user.type(screen.getByLabelText("Analiz başlığı"), "Aylık çalışma");
    await user.click(screen.getByRole("button", { name: "Belgeleri ayrıştır" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Analiz hedefini belirtin");
    await waitFor(() => expect(screen.getByLabelText("Analiz hedefi")).toHaveFocus());
    expect(screen.getByLabelText("Analiz hedefi")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("faaliyet.txt")).toBeInTheDocument();
    expect(screen.getByLabelText("Analiz başlığı")).toHaveValue("Aylık çalışma");
    expect(screen.getByLabelText("Analiz hedefi")).toBeRequired();
    expect(screen.queryByText("Gerekli")).not.toBeInTheDocument();
  });
  it("farklı belge türlerini birlikte listeler ve dosya kaldırır", async () => {
    const user = setupUser();
    renderPage();
    const input = screen.getByLabelText("Analiz edilecek dosyaları seç");
    const sheet = new File(["sheet"], "faaliyet.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", lastModified: 1 });
    const report = new File(["report"], "rapor.pdf", { type: "application/pdf", lastModified: 2 });

    await user.upload(input, [sheet, report]);

    expect(screen.getByText("faaliyet.xlsx")).toBeInTheDocument();
    expect(screen.getByText("rapor.pdf")).toBeInTheDocument();
    expect(screen.getByText("2/5 dosya seçildi")).toBeInTheDocument();
    expect(screen.queryByText("Para birimi")).not.toBeInTheDocument();
    expect(screen.queryByText(/sütun eşleştirme/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Müşteri geri bildirimleri ya da finans verileri/)).toBeInTheDocument();
    expect(screen.queryByText(/Yerel geliştirme ortamı/)).not.toBeInTheDocument();
    expect(screen.queryByText(/dosya başına.*MB/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "faaliyet.xlsx dosyasını kaldır" }));
    expect(screen.queryByText("faaliyet.xlsx")).not.toBeInTheDocument();
  });

  it("yinelenen ve desteklenmeyen dosyaları açıklamalı olarak reddeder", async () => {
    const user = setupUser();
    renderPage();
    const input = screen.getByLabelText("Analiz edilecek dosyaları seç");
    const valid = new File(["data"], "veri.json", { type: "application/json", lastModified: 3 });
    const unsupported = new File(["bin"], "arac.exe", { lastModified: 4 });

    await user.upload(input, valid);
    await user.upload(input, [valid, unsupported]);

    const alert = screen.getAllByRole("alert")[0];
    expect(alert).toHaveTextContent("veri.json: Bu dosya zaten seçili.");
    expect(alert).toHaveTextContent("arac.exe: Bu dosya türü şu anda desteklenmiyor.");
    expect(within(screen.getByRole("list", { name: "Seçilen dosyalar" })).getAllByText("veri.json")).toHaveLength(1);
  });

  it("Free plan sınırının üzerindeki dosyayı eklemez", async () => {
    const user = setupUser();
    renderPage();
    const input = screen.getByLabelText("Analiz edilecek dosyaları seç");
    const files = Array.from({ length: 6 }, (_, index) => new File([String(index)], `belge-${index}.pdf`, { type: "application/pdf", lastModified: index }));

    await user.upload(input, files);

    expect(screen.getByText("5/5 dosya seçildi")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("belge-5.pdf:");
    expect(input).toBeDisabled();
    expect(screen.getByRole("button", { name: "Belgeleri seç" })).toHaveAccessibleDescription("Yeni belge eklemek için seçili dosyalardan birini kaldırın.");
    await user.click(screen.getByRole("button", { name: "belge-0.pdf dosyasını kaldır" }));
    expect(input).toBeEnabled();
  });

  it("doğrulama başarısız olduğunda dosya ve analiz başlığını yeniden deneme için korur", async () => {
    const user = setupUser();
    renderPage();
    await user.upload(screen.getByLabelText("Analiz edilecek dosyaları seç"), new File(["test"], "faaliyet.txt", { type: "text/plain" }));
    await user.type(screen.getByLabelText("Analiz başlığı"), "Korunacak taslak");
    await user.click(screen.getByRole("button", { name: "Satış değişimi" }));
    const objective = screen.getByLabelText("Analiz hedefi");
    await user.clear(objective);
    await user.type(objective, "Aylık değişimi görmek istiyorum.");

    await user.click(screen.getByRole("button", { name: "Belgeleri ayrıştır" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Çalışma alanınız için işletme adını belirtin");
    await waitFor(() => expect(screen.getByLabelText("İşletme adı")).toHaveFocus());
    expect(screen.getByText("faaliyet.txt")).toBeInTheDocument();
    expect(screen.getByLabelText("Analiz başlığı")).toHaveValue("Korunacak taslak");
    expect(objective).toHaveValue("Aylık değişimi görmek istiyorum.");
  });

  it("toplam ve kalan kapasiteyi ekleme, kaldırma ve temizlemede günceller", async () => {
    const user = setupUser();
    renderPage();
    const summary = within(screen.getByRole("region", { name: "Belge kapasitesi" }));
    expect(summary.getByText("0 B")).toBeInTheDocument();
    const first = new File([new Uint8Array(1.5 * 1024 ** 2)], "ilk.txt", { type: "text/plain" });
    const second = new File([new Uint8Array(2 * 1024 ** 2)], "ikinci.txt", { type: "text/plain" });
    await user.upload(screen.getByLabelText("Analiz edilecek dosyaları seç"), [first, second]);
    expect(summary.getByText("3,5 MB")).toBeInTheDocument();
    expect(summary.getByText("21,5 MB")).toBeInTheDocument();
    expect(summary.getByRole("progressbar")).toHaveAttribute("value", String(3.5 * 1024 ** 2));
    await user.click(screen.getByRole("button", { name: "ilk.txt dosyasını kaldır" }));
    expect(summary.getByText("2 MB")).toBeInTheDocument();
    expect(summary.getByText("23 MB")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tümünü temizle" }));
    expect(summary.getByText("0 B")).toBeInTheDocument();
    expect(summary.getByText("5 belge daha ekleyebilirsiniz")).toBeInTheDocument();
  });

  it("hazırlık kontrolünden eksik başlığa yönlendirir ve alanlar dolunca hazır durumuna geçer", async () => {
    const user = setupUser();
    renderPage();
    await user.upload(screen.getByLabelText("Analiz edilecek dosyaları seç"), new File(["test"], "kaynak.txt", { type: "text/plain" }));
    await user.click(screen.getByRole("button", { name: "Analiz başlığı alanını tamamla" }));
    await waitFor(() => expect(screen.getByLabelText("Analiz başlığı")).toHaveFocus());
    await user.type(screen.getByLabelText("Analiz başlığı"), "   ");
    await user.type(screen.getByLabelText("İşletme adı"), "Deneme");
    await user.type(screen.getByLabelText("Analiz hedefi"), "Ana konuları özetle.");
    await user.click(screen.getByRole("button", { name: "Belgeleri ayrıştır" }));
    expect(screen.getByRole("alert")).toHaveTextContent("bir analiz başlığı yazın");
    await waitFor(() => expect(screen.getByLabelText("Analiz başlığı")).toHaveFocus());
    await user.clear(screen.getByLabelText("Analiz başlığı"));
    await user.type(screen.getByLabelText("Analiz başlığı"), "Haftalık değerlendirme");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Belgeleriniz ve çalışma ayrıntılarınız hazırlamaya hazır.")).toBeInTheDocument();
    expect(screen.getByLabelText("Analiz başlığı")).toHaveAttribute("aria-invalid", "false");
    await user.click(screen.getByRole("button", { name: "kaynak.txt dosyasını kaldır" }));
    expect(screen.getByText("Çalışma ayrıntıları hazır. Başlamak için belgelerinizi ekleyin.")).toBeInTheDocument();
  });

  it("boyut sınırında tek belgeyi kabul eder ve aşan dosyanın özet toplamına girmesini engeller", async () => {
    const user = setupUser();
    renderPage();
    const input = screen.getByLabelText("Analiz edilecek dosyaları seç");
    const exactLimit = new File([new Uint8Array(25 * 1024 ** 2)], "tam.txt", { type: "text/plain" });
    await user.upload(input, [exactLimit, new File(["1"], "asan.txt", { type: "text/plain" })]);
    const summary = within(screen.getByRole("region", { name: "Belge kapasitesi" }));
    expect(summary.getByText("25 MB", { exact: true })).toBeInTheDocument();
    expect(summary.getByText("0 B")).toBeInTheDocument();
    expect(summary.getByText("Boyut sınırına ulaştınız")).toBeInTheDocument();
    expect(summary.queryByText("4 belge daha ekleyebilirsiniz")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("toplamı 25 MB sınırını aşamaz");
    expect(within(screen.getByRole("list", { name: "Seçilen dosyalar" })).queryByText("asan.txt", { exact: true })).not.toBeInTheDocument();
    expect(summary.getByRole("progressbar")).toHaveAttribute("value", String(25 * 1024 ** 2));
    expect(input).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "tam.txt dosyasını kaldır" }));
    expect(input).toBeEnabled();
  });

  it("ilk seçilen dosyadan sade bir başlık önerir; tek tıkla kabul edilir ve kullanıcı metnini ezmez", async () => {
    const user = setupUser();
    renderPage();
    const input = screen.getByLabelText("Analiz edilecek dosyaları seç");
    const titleInput = screen.getByLabelText("Analiz başlığı");

    // Dosya yokken öneri görünmemeli
    expect(screen.queryByText("Öneri:")).not.toBeInTheDocument();

    // satis_2026_q3.xlsx dosyasını yükle
    await user.upload(input, new File(["content"], "satis_2026_q3.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));

    // Öneri butonu görünmeli: Satis 2026 Q3
    expect(screen.getByText("Öneri:")).toBeInTheDocument();
    const suggestionBtn = screen.getByRole("button", { name: "Satis 2026 Q3" });
    expect(suggestionBtn).toBeInTheDocument();

    // Kullanıcı henüz bir şey yazmadı, öneriye tıklayınca başlık alanına dolmalı
    await user.click(suggestionBtn);
    expect(titleInput).toHaveValue("Satis 2026 Q3");
    // Başlık öneriyle aynı olduğu için çip kaybolmalı
    expect(screen.queryByText("Öneri:")).not.toBeInTheDocument();

    // Kullanıcı başlığı elle değiştirdiğinde kullanıcı metni ezilmez
    await user.clear(titleInput);
    await user.type(titleInput, "Kendi Özel Başlığım");
    expect(titleInput).toHaveValue("Kendi Özel Başlığım");
    // Öneri tekrar belirmeli çünkü kullanıcının başlığı öneriyle farklı
    expect(screen.getByText("Öneri:")).toBeInTheDocument();

    // Dosya kaldırıldığında öneri kaybolmalı
    await user.click(screen.getByRole("button", { name: "satis_2026_q3.xlsx dosyasını kaldır" }));
    expect(screen.queryByText("Öneri:")).not.toBeInTheDocument();
    // Kullanıcının elle girdiği başlık korunmalı
    expect(titleInput).toHaveValue("Kendi Özel Başlığım");
  });

  it("yalnız aynı sayfa oturumunda kalınırken analiz sayfasına geçer; sayfadan ayrılıp dönülse bile geç gelen bitiş zorla yönlendirmez", async () => {
    const user = setupUser();
    let resolveStart!: (value: { id: string; ready: boolean } | undefined) => void;
    const start = vi.fn(() => new Promise<{ id: string; ready: boolean } | undefined>(resolve => { resolveStart = resolve; }));
    const dismissOutcome = vi.fn();
    const fakeFile = new File(["veri"], "satis.csv", { type: "text/csv" });
    const value: WorkspaceState = {
      selection: {
        files: [{ id: "f1", file: fakeFile, category: "Tablo" }],
        rejections: [],
        lastAccepted: [],
        lastRemoved: null,
        canUndoRemoval: false,
        lastBatchSummary: null,
        duplicateWarnings: [],
        addFiles: vi.fn(),
        removeFile: vi.fn(),
        undoRemove: vi.fn(),
        reorderFile: vi.fn(),
        clearFiles: vi.fn(),
        dismissAcceptance: vi.fn(),
        dismissRejections: vi.fn(),
        dismissBatchSummary: vi.fn(),
      },
      draft: { title: "Üçüncü çeyrek", business: "Atlas", objective: "Satışları özetle" },
      setDraft: vi.fn(),
      canUndoObjectiveExample: false,
      applyObjectiveExample: vi.fn(),
      undoObjectiveExample: vi.fn(),
      busy: false,
      progress: 0,
      error: "",
      activeId: "",
      draftAnalysisId: "",
      phase: "idle",
      uploadingFile: null,
      outcome: null,
      dismissOutcome,
      start,
      completeDraft: vi.fn(),
      cancel: vi.fn(),
    };

    function Harness() {
      const navigate = useNavigate();
      return <>
        <button type="button" onClick={() => navigate("/app/history")}>Go History</button>
        <button type="button" onClick={() => navigate("/app/new-analysis")}>Go New</button>
        <Routes>
          <Route path="/app/new-analysis" element={<NewAnalysisPage />} />
          <Route path="/app/history" element={<p data-testid="history-view">History view</p>} />
          <Route path="/app/analyses/:id" element={<p data-testid="detail-view">Analysis detail</p>} />
        </Routes>
      </>;
    }

    // 1. Aynı oturumda kalınırsa tamamlanınca analize geçer ve çift tıklama tek istek üretir.
    const view1 = render(
      <MemoryRouter initialEntries={["/app/new-analysis"]}>
        <WorkspaceContext.Provider value={value}><Harness /></WorkspaceContext.Provider>
      </MemoryRouter>,
    );
    const submit = screen.getByRole("button", { name: "Belgeleri ayrıştır" });
    await user.click(submit);
    await user.click(submit);
    expect(start).toHaveBeenCalledTimes(1);
    await act(async () => resolveStart({ id: "ready-1", ready: true }));
    expect(await screen.findByTestId("detail-view")).toBeInTheDocument();
    expect(dismissOutcome).toHaveBeenCalledTimes(1);
    view1.unmount();

    // 2. Kullanıcı Geçmiş'e gidip Yeni analiz ekranına geri dönse bile eski istek geç tamamlanınca yönlendirmez.
    start.mockClear();
    dismissOutcome.mockClear();
    render(
      <MemoryRouter initialEntries={["/app/new-analysis"]}>
        <WorkspaceContext.Provider value={value}><Harness /></WorkspaceContext.Provider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Belgeleri ayrıştır" }));
    await user.click(screen.getByRole("button", { name: "Go History" }));
    expect(screen.getByTestId("history-view")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go New" }));
    await act(async () => resolveStart({ id: "late-2", ready: true }));
    expect(screen.queryByTestId("detail-view")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Belgeleri ayrıştır" })).toBeVisible();
    expect(document.getElementById("new-analysis-title")).toBeInTheDocument();
    expect(dismissOutcome).not.toHaveBeenCalled();

    // 3. Tarayıcı konumu lazy rota geçişi sırasında değiştiyse (bileşen henüz unmount olmadan) sonucu silmez veya yönlendirmez.
    start.mockClear();
    dismissOutcome.mockClear();
    const prevPath = window.location.pathname;
    try {
      await user.click(screen.getByRole("button", { name: "Belgeleri ayrıştır" }));
      window.history.pushState({}, "", "/app/history");
      await act(async () => resolveStart({ id: "pending-3", ready: false }));
      expect(dismissOutcome).not.toHaveBeenCalled();
      expect(screen.queryByTestId("detail-view")).not.toBeInTheDocument();
    } finally {
      window.history.replaceState({}, "", prevPath);
    }
  });

  it.each<Locale>(["tr", "en", "de", "es", "ar"])("%s: belge hazırlama ile ilk tablo analizi (CSV/XLSX) farkını tek alanda seçime göre açıklar; TSV hazırlıkta kalır", async locale => {
    setLocale(locale);
    const user = setupUser();
    renderPage();

    const scopeNotices = screen.getAllByRole("region", { name: t("Belge hazırlama ve analiz kapsamı") });
    expect(scopeNotices).toHaveLength(1);
    const scopeNotice = scopeNotices[0];
    expect(scopeNotice).toHaveTextContent(t("PDF, DOCX, PPTX, TSV ve diğer desteklenen belgeler kaynakları korunarak hazırlanır. İlk tablo analizi kapsamı yalnızca CSV ve XLSX dosyalarını içerir."));

    const input = screen.getByLabelText(t("Analiz edilecek dosyaları seç"));
    await user.upload(input, [
      new File(["pdf icerigi"], "sunum-ozeti.pdf", { type: "application/pdf" }),
      new File(["col1\tcol2\n1\t2"], "sekmeli.tsv", { type: "text/tab-separated-values" }),
    ]);
    expect(scopeNotice).toHaveTextContent(t("Seçilen {0} belge (PDF, DOCX, PPTX, TSV vb.) kaynak konumlu özet için hazırlanır; bu seçimde ilk tablo analizi (CSV/XLSX) kapsamına giren dosya yoktur.", 2));

    await user.upload(input, [
      new File(["kanal,gelir\nWeb,100"], "satis.csv", { type: "text/csv" }),
      new File(["xlsx icerigi"], "butce.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    ]);
    expect(scopeNotice).toHaveTextContent(t("Seçilen tüm belgeler kaynaklarıyla hazırlanır. {0} dosya ilk tablo analizine (CSV/XLSX) adaydır; diğer {1} belge yalnızca belge hazırlığında ayrıştırılır.", 2, 2));
    const list = screen.getByRole("list", { name: t("Seçilen dosyalar") });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.find(row => row.textContent?.includes("satis.csv"))).toHaveTextContent(t("Tablo analizi adayı"));
    expect(rows.find(row => row.textContent?.includes("butce.xlsx"))).toHaveTextContent(t("Tablo analizi adayı"));
    expect(rows.find(row => row.textContent?.includes("sunum-ozeti.pdf"))).toHaveTextContent(t("Yalnız belge hazırlığı"));
    expect(rows.find(row => row.textContent?.includes("sekmeli.tsv"))).toHaveTextContent(t("Yalnız belge hazırlığı"));

    await user.click(screen.getByRole("button", { name: t("{0} dosyasını kaldır", "sunum-ozeti.pdf") }));
    await user.click(screen.getByRole("button", { name: t("{0} dosyasını kaldır", "sekmeli.tsv") }));
    expect(scopeNotice).toHaveTextContent(t("Seçilen {0} dosya belge hazırlığının ardından ilk tablo analizi (CSV/XLSX) için adaydır.", 2));
  });

  it("0041/001-050: kısmi kabul, uzantısız CSV önerisi, aynı içerik uyarısı, geri al, sıralama ve yerel okuma önizlemesini çalıştırır", async () => {
    const user = userEvent.setup({ applyAccept: false, delay: null });
    renderPage();
    const input = screen.getByLabelText("Analiz edilecek dosyaları seç");

    const csvA = new File(["tarih;tutar\n2026-01-01;100\n2026-01-02;200\n"], "ilk.csv", { type: "text/csv" });
    const csvB = new File(["tarih;tutar\n2026-01-01;100\n2026-01-02;200\n"], "kopya.csv", { type: "text/csv" });
    const noExt = new File(["a,b\n1,2\n3,4\n"], "satis", { type: "" });
    await user.upload(input, [csvA, csvB, noExt]);

    expect(await screen.findByText(/Kısmi seçim: 2 dosya eklendi, 1 dosya reddedildi/)).toBeInTheDocument();
    expect(await screen.findByText(/İçerik CSV biçimine benziyor/)).toBeInTheDocument();
    expect(await screen.findByText(/Aynı içeriğe sahip farklı adlı dosyalar algılandı/)).toBeInTheDocument();

    // Sıralama: kopya.csv yukarı taşınınca ilk sıraya geçer.
    await user.click(screen.getByRole("button", { name: "kopya.csv dosyasını yukarı taşı" }));
    const list = screen.getByRole("list", { name: "Seçilen dosyalar" });
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("kopya.csv");

    // Kaldır + Geri al.
    await user.click(screen.getByRole("button", { name: "ilk.csv dosyasını kaldır" }));
    expect(within(list).queryByText("ilk.csv")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Son kaldırılanı geri al" }));
    expect(await screen.findByText("ilk.csv")).toBeInTheDocument();

    // Yerel okuma önizlemesi: CSV açılınca noktalı virgül ayracı algılanır.
    const previews = screen.getAllByText("Yerel okuma önizlemesi");
    await user.click(previews[0]!);
    expect(await screen.findByText("tarih")).toBeInTheDocument();
    expect(screen.getByText("tutar")).toBeInTheDocument();
  });
});
