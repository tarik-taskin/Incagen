import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "./workspace-provider";
import { PreparationProgress } from "./upload/preparation-progress";
import { useWorkspace } from "../lib/workspace-context";

type Snapshot = { exists: () => boolean; data: () => Record<string, unknown>; metadata?: { fromCache: boolean; hasPendingWrites: boolean } };
const api = vi.hoisted(() => ({
  create: vi.fn(),
  prepare: vi.fn(),
  upload: vi.fn(),
  read: vi.fn(),
  listeners: new Set<(snap: Snapshot) => void>(),
  listenerErrors: new Set<() => void>(),
  unsubscribedCount: 0,
}));
vi.mock("../lib/deployment-mode", () => ({ authOnlyPreview: false }));
vi.mock("../lib/firebase", () => ({ getServices: () => ({ auth: { currentUser: { uid: "synthetic-user" } }, functions: {}, storage: {}, db: {} }) }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_service: unknown, name: string) => name === "createAnalysis" ? api.create : api.prepare }));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, ...segments: string[]) => segments.join("/")),
  getDoc: api.read,
  onSnapshot: (_ref: unknown, options: { includeMetadataChanges: boolean }, onNext: (snap: Snapshot) => void, onError: () => void) => {
    expect(options.includeMetadataChanges).toBe(true);
    const deliver = (snap: Snapshot) => onNext({ metadata: { fromCache: false, hasPendingWrites: false }, ...snap });
    api.listeners.add(deliver);
    api.listenerErrors.add(onError);
    return () => {
      api.listeners.delete(deliver);
      api.listenerErrors.delete(onError);
      api.unsubscribedCount++;
    };
  },
}));
vi.mock("firebase/storage", () => ({ ref: vi.fn(), uploadBytesResumable: api.upload }));

// Ağ çağrılarını test istediğinde çözer; yüzde ile hazırlık sonucunu birbirinden bağımsız sınar.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
let create: ReturnType<typeof deferred<{ data: { id: string; paths: string[]; uploadedKeys?: string[]; fileChecks?: { key: string; state: "verified" | "missing" | "unreadable" | "legacy-unverified" }[] } }>>;
let prepare: ReturnType<typeof deferred<{ data: { ready: boolean; needsReview?: boolean } }>>;
let uploads: { progress: (snapshot: { bytesTransferred: number }) => void; reject: (error: unknown) => void; finish: () => void }[];

// Test kontrolleri gerçek sağlayıcının taslak ve işlem API'sini kullanır; ek bir durum modeli oluşturmaz.
function Probe({ compact = false }: { compact?: boolean }) {
  const workspace = useWorkspace();
  return <>
    <input aria-label="files" type="file" onChange={event => { workspace.selection.addFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
    <button onClick={() => workspace.setDraft(() => ({ title: "Sentetik analiz", business: "Sentetik işletme", objective: "Gelir değişimini incele" }))}>Fill</button>
    <button onClick={() => workspace.setDraft(() => ({ title: "B çalışması", business: "Sentetik işletme", objective: "B hedefi" }))}>FillB</button>
    <button onClick={() => workspace.setDraft(current => ({ ...current, title: "Yeni yerel taslak" }))}>EditTitle</button>
    <button onClick={workspace.selection.clearFiles}>Clear</button>
    <button onClick={() => void workspace.start()}>Start</button>
    <button onClick={workspace.cancel}>Cancel</button>
    <button onClick={() => workspace.completeDraft(workspace.activeId)}>Complete</button>
    <button onClick={() => workspace.completeDraft("review-a")}>CompleteA</button>
    <button onClick={() => workspace.reuseSetup?.({ business: "Yeni İşletme A.Ş.", objective: "Yeni dönem gelirini özetle" })}>ReuseSetup</button>
    <button onClick={() => {
      void workspace.resumeUpload?.({
        analysisId: "11111111-1111-4111-8111-111111111111",
        title: "Kesilen Analiz",
        business: "Sentetik işletme",
        objective: "Eksik dosyayı tamamla",
        manifest: {
          "file-0": { name: "birinci.txt", size: 5, contentType: "text/plain" },
          "file-1": { name: "ikinci.txt", size: 6, contentType: "text/plain" },
        },
        filesByKey: {
          "file-1": new File(["123456"], "ikinci.txt", { type: "text/plain" }),
        },
      });
    }}>ResumeValid</button>
    <button onClick={() => {
      void workspace.resumeUpload?.({
        analysisId: "11111111-1111-4111-8111-111111111111",
        title: "Kesilen Analiz",
        business: "Sentetik işletme",
        objective: "Eksik dosyayı tamamla",
        manifest: {
          "file-0": { name: "birinci.txt", size: 5, contentType: "text/plain" },
          "file-1": { name: "ikinci.txt", size: 6, contentType: "text/plain" },
        },
        filesByKey: {
          "file-1": new File(["wrong-size"], "ikinci.txt", { type: "text/plain" }),
        },
      });
    }}>ResumeMismatch</button>
    <button onClick={() => {
      void workspace.resumeUpload?.({
        analysisId: "11111111-1111-4111-8111-111111111111",
        title: "Kesilen Analiz",
        business: "Sentetik işletme",
        objective: "Eksik dosyayı tamamla",
        manifest: {
          "file-0": { name: "birinci.txt", size: 5, contentType: "text/plain", sha256: "a".repeat(64) },
          "file-1": { name: "ikinci.txt", size: 6, contentType: "text/plain", sha256: "b".repeat(64) },
        },
        filesByKey: {
          "file-1": new File(["A,900\n"], "ikinci.txt", { type: "text/plain" }),
        },
      });
    }}>ResumeHashMismatch</button>
    <p data-testid="phase">{workspace.phase}</p>
    <p data-testid="count">{workspace.selection.files.length}</p>
    <p data-testid="title">{workspace.draft.title}</p>
    <p data-testid="business">{workspace.draft.business}</p>
    <p data-testid="objective">{workspace.draft.objective}</p>
    <p data-testid="active-id">{workspace.activeId}</p>
    <p data-testid="draft-analysis-id">{workspace.draftAnalysisId}</p>
    <p role="alert">{workspace.error}</p>
    <PreparationProgress compact={compact} />
  </>;
}

async function setup(compact = false, initialEntries?: string[]) {
  const user = userEvent.setup();
  const result = render(<MemoryRouter initialEntries={initialEntries}><WorkspaceProvider><Probe compact={compact} /></WorkspaceProvider></MemoryRouter>);
  await user.click(screen.getByText("Fill"));
  await user.upload(screen.getByLabelText("files"), new File(["a".repeat(100)], "kaynak.txt", { type: "text/plain" }));
  return { user, ...result };
}

function leavingIsPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.read.mockResolvedValue({ exists: () => true, data: () => ({ status: "uploading" }) });
  api.listeners.clear(); api.listenerErrors.clear(); api.unsubscribedCount = 0;
  create = deferred(); prepare = deferred(); uploads = [];
  api.create.mockImplementation(() => create.promise);
  api.prepare.mockImplementation(() => prepare.promise);
  api.upload.mockImplementation(() => {
    let current: typeof uploads[number];
    return {
      on: (_event: string, progress: typeof current.progress, reject: typeof current.reject, finish: typeof current.finish) => { current = { progress, reject, finish }; uploads.push(current); },
      cancel: () => current.reject(Object.assign(new Error("Cancelled"), { code: "storage/canceled" })),
    };
  });
});

describe("Gerçek hazırlama aşamaları ve taslak", () => {
  it("yeni kayıt açılırken önceki çalışmanın bağlantısını aktif işlem gibi göstermez", async () => {
    const { user } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "previous-analysis", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(screen.getByRole("link", { name: "İşlemi izle" })).toHaveAttribute("href", "/app/analyses/previous-analysis");
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: true } }));
    expect(screen.getByRole("link", { name: "Hazırlık özetini aç" })).toHaveAttribute("href", "/app/analyses/previous-analysis");
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), new File(["b".repeat(100)], "ikinci.txt", { type: "text/plain" }));
    create = deferred();
    await user.click(screen.getByText("Start"));
    expect(screen.getByTestId("phase")).toHaveTextContent("creating");
    expect(screen.queryByRole("link", { name: "Hazırlık özetini aç" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "İşlemi izle" })).not.toBeInTheDocument();
    await user.click(screen.getByText("Cancel"));
    await act(async () => create.resolve({ data: { id: "previous-analysis", paths: ["path-1"] } }));
  });

  it("oluşturma/aktarım/hazırlığı ayırır; %100 aktarım tamamlanmış rapor sayılmaz; başarıda yalnızca gönderilen taslağı temizler", async () => {
    const { user, unmount } = await setup(true);
    expect(leavingIsPrevented()).toBe(true);
    await user.click(screen.getByText("Start"));
    expect(screen.getByText("Çalışma oluşturuluyor")).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    await act(async () => create.resolve({ data: { id: "analysis-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(screen.getByText("Dosyalar yükleniyor")).toBeVisible();
    act(() => uploads[0].progress({ bytesTransferred: 50 }));
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "50");
    act(() => uploads[0].progress({ bytesTransferred: 100 }));
    expect(screen.getByTestId("phase")).toHaveTextContent("uploading");
    expect(api.prepare).not.toHaveBeenCalled();
    await act(async () => uploads[0].finish());
    expect(screen.getByText("Belgeler hazırlanıyor")).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    await act(async () => prepare.resolve({ data: { ready: true } }));
    expect(screen.getByTestId("phase")).toHaveTextContent("idle");
    expect(screen.getByTestId("count")).toHaveTextContent("0");
    expect(screen.getByTestId("title")).toHaveTextContent("");
    expect(screen.getByTestId("objective")).toHaveTextContent("");
    expect(screen.getByTestId("business")).toHaveTextContent("Sentetik işletme");
    expect(screen.getByTestId("active-id")).toHaveTextContent("analysis-1");
    expect(screen.getByRole("link", { name: "Hazırlık özetini aç" })).toHaveAttribute("href", "/app/analyses/analysis-1");
    expect(leavingIsPrevented()).toBe(false);
    unmount();
    expect(leavingIsPrevented()).toBe(false);
  });

  it("hazırlama sürerken kullanıcı taslağı değiştirirse geç gelen başarı yeni taslağı temizlemez", async () => {
    const { user } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "analysis-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await user.click(screen.getByText("EditTitle"));
    await act(async () => prepare.resolve({ data: { ready: true } }));
    expect(screen.getByTestId("title")).toHaveTextContent("Yeni yerel taslak");
    expect(screen.getByTestId("count")).toHaveTextContent("1");
  });

  it("inceleme gerektiren veya iptal/hata ile biten işi hazır gibi göstermez; kapatılabilir gerçek sonuç sunar", async () => {
    const { user } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "review-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false, needsReview: true } }));
    expect(screen.getByText("Bazı belgeler inceleme bekliyor")).toBeVisible();
    expect(screen.getByRole("link", { name: "İncelemeyi aç" })).toHaveAttribute("href", "/app/analyses/review-1");
    expect(screen.queryByText("Belgeleriniz hazır")).not.toBeInTheDocument();
    expect(screen.getByTestId("draft-analysis-id")).toHaveTextContent("review-1");

    await user.click(screen.getByRole("button", { name: "Kapat" }));
    expect(screen.queryByText("Bazı belgeler inceleme bekliyor")).not.toBeInTheDocument();

    prepare = deferred();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "fail-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    await act(async () => uploads[1].finish());
    await act(async () => prepare.reject(Object.assign(new Error("Unavailable"), { code: "functions/unavailable" })));
    expect(screen.getByText("Belgeler hazırlanamadı")).toBeVisible();
    expect(screen.getByRole("link", { name: "Yeni analize dön" })).toHaveAttribute("href", "/app/new-analysis");
    expect(screen.queryByText("Belgeleriniz hazır")).not.toBeInTheDocument();
  });

  it("kullanıcı zaten tamamlanan analizin sayfasındaysa kompakt ilerleme bannerını yinelemez", async () => {
    const { user } = await setup(true, ["/app/analyses/analysis-1"]);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "analysis-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: true } }));
    expect(screen.queryByText("Belgeleriniz hazır")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Hazırlık özetini aç" })).not.toBeInTheDocument();
  });

  it("yükleme iptalinde dosyaları korur; yeniden denemede aynı istek kimliğini kullanır", async () => {
    const { user } = await setup();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "analysis-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await user.click(screen.getByText("Cancel"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Yükleme iptal edildi; dosyalarınız korundu.");
    expect(screen.getByTestId("phase")).toHaveTextContent("idle");
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(leavingIsPrevented()).toBe(true);
    expect(api.prepare).not.toHaveBeenCalled();
    await user.click(screen.getByText("Start"));
    await waitFor(() => expect(uploads).toHaveLength(2));
    expect(api.create.mock.calls[0][0].requestId).toBe(api.create.mock.calls[1][0].requestId);
    await act(async () => uploads[1].finish());
    await act(async () => prepare.reject(Object.assign(new Error("Unavailable"), { code: "functions/unavailable" })));
    expect(screen.getByTestId("phase")).toHaveTextContent("idle");
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(leavingIsPrevented()).toBe(true);
  });

  it("ilk kayıt açılırken iptal edilirse aktarım başlatmaz; unmount ayrılma uyarısını kaldırır", async () => {
    const { user, unmount } = await setup();
    await user.click(screen.getByText("Start"));
    await user.click(screen.getByText("Cancel"));
    await act(async () => create.resolve({ data: { id: "analysis-1", paths: ["path-1"] } }));
    expect(api.upload).not.toHaveBeenCalled();
    expect(api.prepare).not.toHaveBeenCalled();
    expect(screen.getByTestId("phase")).toHaveTextContent("idle");
    expect(screen.getByRole("alert")).toHaveTextContent("Yükleme iptal edildi; dosyalarınız korundu.");
    unmount();
    expect(leavingIsPrevented()).toBe(false);
  });

  it("A inceleme taslağı temizlenip B oluşturulurken B createAnalysis beklese ve hata verse bile B taslağını ve yeniden deneme kimliğini korur", async () => {
    const { user } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "review-a", paths: ["path-a"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false, needsReview: true } }));
    expect(screen.getByTestId("draft-analysis-id")).toHaveTextContent("review-a");

    // A'nın dosyaları tamamen temizlenip yeni B dosyası seçilince A'nın sahipliği geri gelmez.
    await user.click(screen.getByText("Clear"));
    expect(screen.getByTestId("draft-analysis-id")).toBeEmptyDOMElement();
    await user.click(screen.getByText("FillB"));
    await user.upload(screen.getByLabelText("files"), new File(["bbb"], "b-dosya.txt", { type: "text/plain" }));
    expect(screen.getByTestId("draft-analysis-id")).toBeEmptyDOMElement();

    // B'nin createAnalysis isteği beklerken A kısmi onayı tamamlansa bile B taslağı ve requestId korunur.
    create = deferred();
    await user.click(screen.getByText("Start"));
    expect(screen.getByTestId("active-id")).toHaveTextContent("review-a");
    await user.click(screen.getByText("CompleteA"));
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(screen.getByTestId("title")).toHaveTextContent("B çalışması");
    expect(screen.getByTestId("objective")).toHaveTextContent("B hedefi");

    await act(async () => create.reject(Object.assign(new Error("Unavailable"), { code: "functions/unavailable" })));
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(screen.getByTestId("title")).toHaveTextContent("B çalışması");
    expect(screen.getByTestId("objective")).toHaveTextContent("B hedefi");

    // B yeniden denendiğinde ilk B çağrısındaki aynı requestId kullanılır.
    create = deferred();
    await user.click(screen.getByText("Start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(3));
    expect(api.create.mock.calls[2][0].requestId).toBe(api.create.mock.calls[1][0].requestId);
    expect(api.create.mock.calls[2][0].requestId).not.toBe(api.create.mock.calls[0][0].requestId);
    await act(async () => create.resolve({ data: { id: "analysis-b", paths: ["path-b"] } }));
  });

  it("ready: false yanıtında needsReview yokken körü körüne inceleme göstermez; gerçek iş kaydına göre davranır", async () => {
    const { user } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));

    expect(screen.queryByText("Bazı belgeler inceleme bekliyor")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "İncelemeyi aç" })).not.toBeInTheDocument();
    expect(screen.queryByText("Belgeleriniz hazır")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "İşlemi izle" })).toHaveAttribute("href", "/app/analyses/proc-1");
    expect(api.read).toHaveBeenCalledTimes(1);
    // Sunucu callable ile kabul ettikten sonra eski cache yokluğu ve yerel yazım sonucu dikkate alınmaz.
    await act(async () => {
      for (const listen of api.listeners) {
        listen({ exists: () => false, data: () => ({}), metadata: { fromCache: true, hasPendingWrites: false } });
        listen({ exists: () => true, data: () => ({ status: "completed" }), metadata: { fromCache: false, hasPendingWrites: true } });
      }
    });
    expect(screen.getByRole("link", { name: "İşlemi izle" })).toBeVisible();
    expect(screen.getByTestId("count")).toHaveTextContent("1");

    // Kayıt gerçekten failed durumundaysa failed olarak bildirilir.
    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "failed-2", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    await act(async () => uploads[1].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await act(async () => {
      for (const listen of api.listeners) listen({ exists: () => true, data: () => ({ status: "failed", error: "Sunucu ayrıştırması tamamlanamadı." }) });
    });
    expect(screen.getByText("Belgeler hazırlanamadı")).toBeVisible();
    expect(screen.getByRole("link", { name: "Yeni analize dön" })).toHaveAttribute("href", "/app/new-analysis");
    expect(screen.queryByText("Bazı belgeler inceleme bekliyor")).not.toBeInTheDocument();

    // Kayıt review durumundaysa (veya açık needsReview: true geldiyse) inceleme gösterilir.
    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "review-3", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(3));
    await act(async () => uploads[2].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await act(async () => {
      for (const listen of api.listeners) listen({ exists: () => true, data: () => ({ status: "review" }) });
    });
    expect(screen.getByText("Bazı belgeler inceleme bekliyor")).toBeVisible();
    expect(screen.getByRole("link", { name: "İncelemeyi aç" })).toHaveAttribute("href", "/app/analyses/review-3");
  });

  it("takip hatasında işi kayıp veya başarısız saymaz ve geç terminal veriyi yok sayar", async () => {
    const { user } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "track-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    const [stale] = api.listeners;
    await act(async () => { for (const error of api.listenerErrors) error(); });
    await act(async () => { stale({ exists: () => true, data: () => ({ status: "completed" }) }); });
    expect(screen.getByText("Hazırlama durumu alınamadı")).toBeVisible();
    expect(screen.getByRole("link", { name: "Çalışmayı aç" })).toHaveAttribute("href", "/app/analyses/track-1");
    expect(screen.queryByText("Belgeler hazırlanamadı")).not.toBeInTheDocument();
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(api.listeners.size).toBe(0);
  });

  it("B hazırlama hatasından sonra tümü temizlenip aynı A dosyaları ve başlık/hedef yeniden seçildiğinde eski A onayı yeni taslağı temizlemez", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><WorkspaceProvider><Probe compact /></WorkspaceProvider></MemoryRouter>);
    const sharedFile = new File(["aaaa"], "ozgun.txt", { type: "text/plain", lastModified: 1700000000000 });
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), sharedFile);

    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "review-a", paths: ["path-a"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false, needsReview: true } }));

    // Dosyaları değiştirmeden yalnız başlığı B'ye çevirip başarısız olan B hazırlığını başlat.
    await user.click(screen.getByText("FillB"));
    create = deferred();
    prepare = deferred();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "failed-b", paths: ["path-b"] } }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    await act(async () => uploads[1].finish());
    await act(async () => prepare.reject(Object.assign(new Error("Unavailable"), { code: "functions/unavailable" })));

    // Tümünü temizle ve aynı özgün dosya + A başlığı/hedefini yeni taslak örneği olarak yeniden seç.
    await user.click(screen.getByText("Clear"));
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), sharedFile);
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(screen.getByTestId("title")).toHaveTextContent("Sentetik analiz");

    // Eski A kısmi onayı tamamlansa bile yeni taslak örneği kesinlikle temizlenmez.
    await user.click(screen.getByText("CompleteA"));
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(screen.getByTestId("title")).toHaveTextContent("Sentetik analiz");
    expect(screen.getByTestId("objective")).toHaveTextContent("Gelir değişimini incele");
  });

  it("bekleme bildirimini canlı Firestore kaydıyla günceller ve sonuç, silinme, kapatma ile unmount sonrasında dinleyiciyi bırakır", async () => {
    const { user, unmount } = await setup(true);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-live-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));

    expect(screen.getByRole("link", { name: "İşlemi izle" })).toHaveAttribute("href", "/app/analyses/proc-live-1");
    await waitFor(() => expect(api.listeners.size).toBe(1));

    // Kayıt completed olduğunda üst bildirim otomatik Hazırlık özetini aç olur ve dinleyici bırakılır.
    await act(async () => {
      for (const listener of api.listeners) listener({ exists: () => true, data: () => ({ status: "completed" }) });
    });
    expect(screen.getByText("Belgeleriniz hazır")).toBeVisible();
    expect(screen.getByRole("link", { name: "Hazırlık özetini aç" })).toHaveAttribute("href", "/app/analyses/proc-live-1");
    expect(api.listeners.size).toBe(0);
    expect(api.unsubscribedCount).toBe(1);

    // Yeni bekleme kaydı silindiğinde bildirim kapanır ve dinleyici bırakılır.
    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), new File(["bb"], "ikinci.txt", { type: "text/plain" }));
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-live-2", paths: ["path-2"] } }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    await act(async () => uploads[1].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await waitFor(() => expect(api.listeners.size).toBe(1));

    await act(async () => {
      for (const listener of api.listeners) listener({ exists: () => false, data: () => ({}) });
    });
    expect(screen.queryByRole("link", { name: "İşlemi izle" })).not.toBeInTheDocument();
    expect(api.listeners.size).toBe(0);
    expect(api.unsubscribedCount).toBe(2);

    // Bildirim kapatıldığında ve oturum/bileşen unmount olduğunda takip durur.
    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-live-3", paths: ["path-3"] } }));
    await waitFor(() => expect(uploads).toHaveLength(3));
    await act(async () => uploads[2].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await waitFor(() => expect(api.listeners.size).toBe(1));

    await user.click(screen.getByRole("button", { name: "Kapat" }));
    expect(api.listeners.size).toBe(0);
    expect(api.unsubscribedCount).toBe(3);

    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-live-4", paths: ["path-4"] } }));
    await waitFor(() => expect(uploads).toHaveLength(4));
    await act(async () => uploads[3].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await waitFor(() => expect(api.listeners.size).toBe(1));

    unmount();
    expect(api.listeners.size).toBe(0);
    expect(api.unsubscribedCount).toBe(4);
  });

  it("dismissOutcome ile rapor açıldığında arka plan tamamlama takibi sürer ve eşleşen taslağı temizler; yenilenen aynı taslağı ve yeni işi korur", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={["/app/history"]}><WorkspaceProvider><Probe compact /></WorkspaceProvider></MemoryRouter>);
    const sharedFile = new File(["aaaa"], "ozgun.txt", { type: "text/plain", lastModified: 1700000000000 });
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), sharedFile);

    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-open-1", paths: ["path-1"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await waitFor(() => expect(api.listeners.size).toBe(1));

    // "İşlemi izle" bağlantısına tıklamak (dismissOutcome) bildirimi gizler ancak tamamlama takibini kesmez.
    await user.click(screen.getByRole("link", { name: "İşlemi izle" }));
    expect(screen.queryByRole("link", { name: "İşlemi izle" })).not.toBeInTheDocument();
    expect(api.listeners.size).toBe(1);

    await act(async () => {
      for (const listener of api.listeners) listener({ exists: () => true, data: () => ({ status: "completed" }) });
    });
    expect(screen.getByTestId("count")).toHaveTextContent("0");
    expect(screen.getByTestId("title")).toHaveTextContent("");
    expect(screen.getByTestId("objective")).toHaveTextContent("");
    expect(screen.getByTestId("business")).toHaveTextContent("Sentetik işletme");
    expect(screen.queryByRole("link", { name: "Hazırlık özetini aç" })).not.toBeInTheDocument();
    expect(api.listeners.size).toBe(0);

    // Bekleyen iş raporunda dismissOutcome sonrası kullanıcı birebir aynı dosyalarla yeni taslak kurarsa korunur.
    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), sharedFile);
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-open-2", paths: ["path-2"] } }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    await act(async () => uploads[1].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await waitFor(() => expect(api.listeners.size).toBe(1));

    await user.click(screen.getByRole("link", { name: "İşlemi izle" }));
    await user.click(screen.getByText("Clear"));
    await user.click(screen.getByText("Fill"));
    await user.upload(screen.getByLabelText("files"), sharedFile);

    await act(async () => {
      for (const listener of api.listeners) listener({ exists: () => true, data: () => ({ status: "completed" }) });
    });
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(screen.getByTestId("title")).toHaveTextContent("Sentetik analiz");
    expect(screen.getByTestId("objective")).toHaveTextContent("Gelir değişimini incele");
    expect(api.listeners.size).toBe(0);

    // Eski iş sürerken yeni bir iş başlatılıp hata verse bile eski işin dinleyicisi bırakılır ve yeni bildirimi ezmez.
    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Start"));
    await act(async () => create.resolve({ data: { id: "proc-old-3", paths: ["path-3"] } }));
    await waitFor(() => expect(uploads).toHaveLength(3));
    await act(async () => uploads[2].finish());
    await act(async () => prepare.resolve({ data: { ready: false } }));
    await waitFor(() => expect(api.listeners.size).toBe(1));
    const staleListeners = Array.from(api.listeners);

    create = deferred();
    prepare = deferred();
    api.prepare.mockClear();
    await user.click(screen.getByText("Clear"));
    await user.click(screen.getByText("FillB"));
    await user.upload(screen.getByLabelText("files"), new File(["bbb"], "yeni-b.txt", { type: "text/plain" }));
    await user.click(screen.getByText("Start"));
    expect(api.listeners.size).toBe(0);
    await act(async () => create.resolve({ data: { id: "proc-new-4", paths: ["path-4"] } }));
    await waitFor(() => expect(uploads).toHaveLength(4));
    await act(async () => uploads[3].finish());
    await act(async () => prepare.reject(Object.assign(new Error("Unavailable"), { code: "functions/unavailable" })));
    expect(screen.getByText("Belgeler hazırlanamadı")).toBeVisible();

    await act(async () => {
      for (const listener of staleListeners) listener({ exists: () => true, data: () => ({ status: "completed" }) });
    });
    expect(screen.getByText("Belgeler hazırlanamadı")).toBeVisible();
    expect(screen.queryByText("Belgeleriniz hazır")).not.toBeInTheDocument();
  });

  it("reuseSetup transfers only business and objective without clearing local files or carrying over old analysis IDs", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><WorkspaceProvider><Probe /></WorkspaceProvider></MemoryRouter>);
    await user.upload(screen.getByLabelText("files"), new File(["x".repeat(40)], "yeni-dosya.csv", { type: "text/csv" }));
    await user.click(screen.getByText("ReuseSetup"));
    expect(screen.getByTestId("business")).toHaveTextContent("Yeni İşletme A.Ş.");
    expect(screen.getByTestId("objective")).toHaveTextContent("Yeni dönem gelirini özetle");
    expect(screen.getByTestId("title")).toHaveTextContent("");
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    expect(screen.getByTestId("draft-analysis-id")).toHaveTextContent("");
  });

  it("resumes interrupted upload skipping server-verified uploadedKeys and rejecting manifest size/type mismatches", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><WorkspaceProvider><Probe /></WorkspaceProvider></MemoryRouter>);

    // 156: Manifest boyutu uyuşmuyorsa upload başlatmadan reddeder.
    await user.click(screen.getByText("ResumeMismatch"));
    await act(async () => create.resolve({ data: { id: "11111111-1111-4111-8111-111111111111", paths: ["p0", "p1"], uploadedKeys: ["file-0"] } }));
    expect(uploads).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent(/eşleşmiyor/);

    // 154 & 158: Sunucudaki file-0 korunur ve yalnız file-1 yüklenip hazırlanır; iptal sonrası geç callback prepare çağırmaz.
    create = deferred();
    prepare = deferred();
    await user.click(screen.getByText("ResumeValid"));
    await act(async () => create.resolve({ data: { id: "11111111-1111-4111-8111-111111111111", paths: ["p0", "p1"], uploadedKeys: ["file-0"] } }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(api.upload).toHaveBeenCalledTimes(1);
    await act(async () => uploads[0].finish());
    await act(async () => prepare.resolve({ data: { ready: true } }));
    expect(api.prepare).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Belgeleriniz hazır")).toBeVisible();
  });

  it("blocks resume on sha256 mismatch, unreadable server objects, and legacy-unverified uploads", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><WorkspaceProvider><Probe /></WorkspaceProvider></MemoryRouter>);

    // 011: Aynı ad, boyut ve türde farklı içerik özeti reddedilir.
    await user.click(screen.getByText("ResumeHashMismatch"));
    await act(async () => create.resolve({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        paths: ["p0", "p1"],
        uploadedKeys: ["file-0"],
        fileChecks: [{ key: "file-0", state: "verified" }, { key: "file-1", state: "missing" }],
      },
    }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/özetiyle eşleşmiyor/));
    expect(uploads).toHaveLength(0);

    // 016: Okunamayan sunucu nesnesinin üzerine yazılmaz.
    create = deferred();
    await user.click(screen.getByText("ResumeValid"));
    await act(async () => create.resolve({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        paths: ["p0", "p1"],
        uploadedKeys: [],
        fileChecks: [{ key: "file-0", state: "unreadable" }, { key: "file-1", state: "missing" }],
      },
    }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/üzerine yazmadan/));
    expect(uploads).toHaveLength(0);

    // 014: İçerik özeti olmayan eski yarım yükleme güvenli yeniden başlatmaya yönlendirilir.
    create = deferred();
    await user.click(screen.getByText("ResumeValid"));
    await act(async () => create.resolve({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        paths: ["p0", "p1"],
        uploadedKeys: [],
        fileChecks: [{ key: "file-0", state: "legacy-unverified" }, { key: "file-1", state: "missing" }],
      },
    }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/yeni bir analiz başlatın/));
    expect(uploads).toHaveLength(0);
  });

  it("011: passes checkOnly:true during resumeUpload and reports deleted record without uploading", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><WorkspaceProvider><Probe /></WorkspaceProvider></MemoryRouter>);
    await user.click(screen.getByText("ResumeValid"));
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ checkOnly: true, requestId: "11111111-1111-4111-8111-111111111111" }));
    await act(async () => create.reject(Object.assign(new Error("Analiz bulunamadı."), { code: "functions/not-found" })));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/bulunamadı/));
    expect(uploads).toHaveLength(0);
    expect(api.prepare).not.toHaveBeenCalled();
  });
});
