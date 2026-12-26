import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Analysis } from "../../../functions/src/contracts";
import type { AnalysisTable, AiJob } from "../../../functions/src/analysis/tabular-contract";
import { TabularAnalysisPanel } from "./tabular-analysis-panel";
import { resetAnalysisResultLoader } from "./analysis-result-loader";

const mocks = vi.hoisted(() => ({ user: { uid: "owner-a" }, tables: vi.fn(), result: vi.fn(), start: vi.fn(), chunkBroken: false }));
vi.mock("../../lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("../../lib/firebase", () => ({ getServices: () => ({ functions: {} }) }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_functions: unknown, name: string) => name === "startAnalysis" ? mocks.start : name === "getAnalysisResult" ? mocks.result : mocks.tables }));
vi.mock("./live-analysis-report", () => ({
  default: ({ artifact }: { artifact: { result: { objective: string } } }) => {
    if (mocks.chunkBroken) {
      throw new Error("Simulated lazy chunk load failure");
    }
    return <p>{artifact.result.objective}</p>;
  },
}));

const sourceA: AnalysisTable = { sourceId: "file-0", fileName: "revenue.xlsx", sheet: "Q1", columns: ["Team", "Amount", "Region"], rows: 10 };
const sourceB: AnalysisTable = { sourceId: "file-1", fileName: "costs.xlsx", sheet: "Q1", columns: ["Team", "Cost"], rows: 20 };
const limits = { rows: 5000, groups: 12, attempts: 3 };
const failed: AiJob = { status: "failed", attemptId: "attempt-a", attempts: 1, maxAttempts: 3, startedAt: 1, leaseUntil: 1, stage: "calculating", locale: "tr", sourceId: "file-0",
  selection: { sheet: "Q1", valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "USD" } };
const analysis = { id: "analysis-a", status: "completed", createdAt: 1, updatedAt: 1 } as Analysis;

beforeEach(() => {
  mocks.user = { uid: "owner-a" }; mocks.tables.mockReset(); mocks.result.mockReset(); mocks.start.mockReset(); mocks.chunkBroken = false;
  mocks.tables.mockResolvedValue({ data: { access: "available", tables: [sourceA, sourceB], limits } });
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
  HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  resetAnalysisResultLoader();
  vi.restoreAllMocks();
});

// Kullanıcı gerçek Radix seçeneklerini seçer; sayfa/sütun değerleri testte kestirmeden atanmaz.
const sharedUser = userEvent.setup({ delay: null });
const user = () => sharedUser;

async function choose(label: string, option: string) {
  await sharedUser.click(await screen.findByRole("combobox", { name: label }));
  await sharedUser.click(await screen.findByRole("option", { name: option }));
}

it.each([sourceB, { ...sourceA, sheet: "Q2" }])("keeps $fileName / $sheet when a refreshed table list changes order", async table => {
  mocks.tables.mockResolvedValue({ data: { access: "available", tables: [sourceA, table], limits } });
  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: failed }} />);
  await choose("Analiz tablosu", `${table.fileName} · ${table.sheet}`);
  await choose("Hesaplama", "Kayıt sayısı");
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "running", leaseUntil: Date.now() + 10000 } }} />);
  mocks.tables.mockResolvedValue({ data: { access: "available", tables: [table, sourceA], limits } });
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: failed }} />);
  await waitFor(() => expect(mocks.tables).toHaveBeenCalledTimes(2));
  await user().click(await screen.findByRole("button", { name: "Yeniden dene" }));
  expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ sourceId: table.sourceId, selection: expect.objectContaining({ sheet: table.sheet, aggregation: "count" }) }));
});

it("does not silently select a different source when the selected source disappears", async () => {
  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: failed }} />);
  await choose("Analiz tablosu", "costs.xlsx · Q1");
  await choose("Hesaplama", "Kayıt sayısı");
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "running", leaseUntil: Date.now() + 10000 } }} />);
  mocks.tables.mockResolvedValue({ data: { access: "available", tables: [sourceA], limits } });
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: failed }} />);
  await waitFor(() => expect(mocks.tables).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole("button", { name: "Yeniden dene" })).toBeDisabled());
  expect(screen.getByText("Devam etmek için bir tablo seçin.")).toBeVisible();
  expect(mocks.start).not.toHaveBeenCalled();
});

it.each(["measure", "group"])("rejects a saved selection with a missing %s column", async missing => {
  const job = { ...failed, selection: { ...failed.selection, [missing === "measure" ? "valueColumn" : "groupColumn"]: 7 } };
  render(<TabularAnalysisPanel analysis={{ ...analysis, ai: job }} />);
  const retry = await screen.findByRole("button", { name: "Yeniden dene" });
  expect(retry).toBeDisabled();
  expect(screen.getByText(missing === "measure" ? "Hesaplanacak ölçüm alanını seçin." : "Gruplama alanını yeniden seçin.")).toBeVisible();
  expect(mocks.start).not.toHaveBeenCalled();
});

it("initializes a new attempt from its own stored selection rather than the previous form", async () => {
  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: failed }} />);
  await screen.findByLabelText("Kapsam özeti");
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, attemptId: "attempt-b", sourceId: "file-1", selection: { ...failed.selection, unit: "EUR" } } }} />);
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Analiz tablosu" })).toHaveTextContent("costs.xlsx"));
  expect(screen.getByRole("combobox", { name: "Birim" })).toHaveTextContent("EUR");
});

it.each(["account", "record"])("ignores an old start failure after changing %s", async boundary => {
  let reject!: (error: unknown) => void;
  mocks.start.mockReturnValue(new Promise((_yes, no) => { reject = no; }));
  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: failed }} />);
  await user().click(await screen.findByRole("button", { name: "Yeniden dene" }));
  expect(screen.getByRole("heading", { name: "Analiziniz hazırlanıyor" })).toBeVisible();
  if (boundary === "account") mocks.user = { uid: "owner-b" };
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, id: boundary === "record" ? "analysis-b" : analysis.id, ai: failed }} />);
  await act(async () => { reject({ code: "functions/unavailable" }); });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Yeniden dene" })).toBeEnabled();
});

it("does not show the previous account's saved artifact while the new result is loading", async () => {
  mocks.result.mockResolvedValueOnce({ data: { result: { objective: "Private report A" } } }).mockReturnValue(new Promise(() => {}));
  const ready = { ...analysis, ai: { ...failed, status: "completed" as const } };
  const view = render(<TabularAnalysisPanel analysis={ready} />);
  expect(await screen.findByText("Private report A")).toBeVisible();
  mocks.user = { uid: "owner-b" };
  view.rerender(<TabularAnalysisPanel analysis={ready} />);
  expect(screen.queryByText("Private report A")).not.toBeInTheDocument();
  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(2));
});

it("coalesces concurrent getAnalysisResult calls for two consumers of the same report fingerprint", async () => {
  let resolveResult!: (value: { data: { result: { objective: string }; meta?: { attemptId: string; artifactSha256: string } } }) => void;
  mocks.result.mockReturnValue(new Promise(resolve => { resolveResult = resolve; }));
  const ready = { ...analysis, ai: { ...failed, status: "completed" as const, artifactSha256: "digest-1" } };

  render(<>
    <TabularAnalysisPanel analysis={ready} />
    <TabularAnalysisPanel analysis={ready} />
  </>);

  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(1));
  await act(async () => { resolveResult({ data: { result: { objective: "Shared verified report" }, meta: { attemptId: failed.attemptId, artifactSha256: "digest-1" } } }); });
  expect(await screen.findAllByText("Shared verified report")).toHaveLength(2);
  expect(mocks.result).toHaveBeenCalledTimes(1);
});

it("ignores a late report A response after navigating to report B", async () => {
  let resolveA!: (value: { data: { result: { objective: string } } }) => void;
  mocks.result
    .mockReturnValueOnce(new Promise(resolve => { resolveA = resolve; }))
    .mockResolvedValueOnce({ data: { result: { objective: "Report B content" } } });
  const readyA = { ...analysis, id: "analysis-a", ai: { ...failed, status: "completed" as const, attemptId: "att-a" } };
  const readyB = { ...analysis, id: "analysis-b", ai: { ...failed, status: "completed" as const, attemptId: "att-b" } };

  const view = render(<TabularAnalysisPanel analysis={readyA} />);
  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(1));
  view.rerender(<TabularAnalysisPanel analysis={readyB} />);
  expect(await screen.findByText("Report B content")).toBeVisible();

  await act(async () => { resolveA({ data: { result: { objective: "Late Report A content" } } }); });
  expect(screen.getByText("Report B content")).toBeVisible();
  expect(screen.queryByText("Late Report A content")).not.toBeInTheDocument();
});

it("keeps loading transition instead of flashing the setup form when startAnalysis completes before Firestore snapshot arrives", async () => {
  mocks.start.mockResolvedValue({ data: { id: analysis.id, status: "completed", reused: false } });
  const readyBase = { ...analysis, ai: undefined };
  render(<TabularAnalysisPanel analysis={readyBase} />);
  await choose("Analiz tablosu", "revenue.xlsx · Q1");
  await choose("Hesaplama", "Kayıt sayısı");
  await user().click(screen.getByRole("button", { name: "Analizi oluştur" }));
  await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("status", { name: "Analiz yükleniyor…" })).toHaveAttribute("aria-busy", "true");
  expect(screen.queryByRole("heading", { name: "Tablodan net bir özet." })).not.toBeInTheDocument();
});

it("separates unavailable (recoverable with reload), not-found, and permission-denied result states", async () => {
  const ready = { ...analysis, ai: { ...failed, status: "completed" as const } };
  mocks.result
    .mockRejectedValueOnce({ code: "functions/unavailable" })
    .mockResolvedValueOnce({ data: { result: { objective: "Recovered after reload" } } });
  const view = render(<TabularAnalysisPanel analysis={ready} />);
  const alert = await screen.findByRole("alert");
  expect(alert.closest("[data-result-error]")).toHaveAttribute("data-result-error", "recoverable");
  await user().click(screen.getByRole("button", { name: "Yeniden yükle" }));
  expect(await screen.findByText("Recovered after reload")).toBeVisible();

  mocks.result.mockRejectedValueOnce(Object.assign(new Error("Analiz bulunamadı."), { code: "functions/not-found" }));
  view.rerender(<TabularAnalysisPanel analysis={{ ...ready, id: "analysis-missing" }} />);
  const notFoundAlert = await screen.findByRole("alert");
  expect(notFoundAlert.closest("[data-result-error]")).toHaveAttribute("data-result-error", "not-found");
  expect(screen.queryByRole("button", { name: "Yeniden yükle" })).not.toBeInTheDocument();

  mocks.result.mockRejectedValueOnce(Object.assign(new Error("Yetkiniz yok."), { code: "functions/permission-denied" }));
  view.rerender(<TabularAnalysisPanel analysis={{ ...ready, id: "analysis-denied" }} />);
  const deniedAlert = await screen.findByRole("alert");
  expect(deniedAlert.closest("[data-result-error]")).toHaveAttribute("data-result-error", "unauthorized");
  expect(screen.queryByRole("button", { name: "Yeniden yükle" })).not.toBeInTheDocument();
});

it("detaches previous report session when analysis is re-prepared with a new artifactAttempt", async () => {
  mocks.result.mockResolvedValueOnce({ data: { result: { objective: "Old prepared report" } } });
  const firstPrep = { ...analysis, artifactAttempt: "prep-1", ai: { ...failed, status: "completed" as const } };
  const view = render(<TabularAnalysisPanel analysis={firstPrep} />);
  expect(await screen.findByText("Old prepared report")).toBeVisible();

  const secondPrep = { ...analysis, artifactAttempt: "prep-2", ai: undefined };
  view.rerender(<TabularAnalysisPanel analysis={secondPrep} />);
  expect(screen.queryByText("Old prepared report")).not.toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "Tablodan net bir özet." })).toBeVisible();
});

it("offers read-only recovery without calling startAnalysis again when Firestore snapshot stalls", async () => {
  mocks.start.mockResolvedValue({ data: { id: analysis.id, status: "completed", reused: false } });
  mocks.result.mockResolvedValue({
    data: {
      sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
      scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
      locale: "tr",
      result: { objective: "Recovered when snapshot stalled" },
    },
  });
  render(<TabularAnalysisPanel analysis={{ ...analysis, ai: undefined }} snapshotTimeoutMs={25} />);
  await choose("Analiz tablosu", "revenue.xlsx · Q1");
  await choose("Hesaplama", "Kayıt sayısı");
  await user().click(screen.getByRole("button", { name: "Analizi oluştur" }));

  const recoverBtn = await screen.findByRole("button", { name: "Sonucu yeniden kontrol et" });
  expect(mocks.start).toHaveBeenCalledTimes(1);
  await user().click(recoverBtn);
  expect(await screen.findByText("Recovered when snapshot stalled")).toBeVisible();
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(mocks.result).toHaveBeenCalledTimes(1);
});

it("detaches old artifact immediately when artifactSha256 changes and ignores late old-SHA responses", async () => {
  let resolveOld!: (value: { data: { result: { objective: string }; meta?: { attemptId: string; artifactSha256: string } } }) => void;
  mocks.result
    .mockResolvedValueOnce({ data: { result: { objective: "Artifact SHA 1" }, meta: { attemptId: failed.attemptId, artifactSha256: "sha-1" } } })
    .mockResolvedValueOnce({ data: { result: { objective: "Artifact SHA 2" }, meta: { attemptId: failed.attemptId, artifactSha256: "sha-2" } } });
  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "completed" as const, artifactSha256: "sha-1" } }} />);
  expect(await screen.findByText("Artifact SHA 1")).toBeVisible();

  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "completed" as const, artifactSha256: "sha-2" } }} />);
  expect(screen.queryByText("Artifact SHA 1")).not.toBeInTheDocument();
  expect(await screen.findByText("Artifact SHA 2")).toBeVisible();

  // Eski SHA yanıtı yeni SHA'dan sonra gelse bile görünümü geri döndüremez.
  mocks.result.mockReset();
  mocks.result
    .mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce({ data: { result: { objective: "Newest SHA 4" }, meta: { attemptId: failed.attemptId, artifactSha256: "sha-4" } } });
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "completed" as const, artifactSha256: "sha-3" } }} />);
  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(1));
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "completed" as const, artifactSha256: "sha-4" } }} />);
  expect(await screen.findByText("Newest SHA 4")).toBeVisible();
  await act(async () => { resolveOld({ data: { result: { objective: "Stale SHA 3" }, meta: { attemptId: failed.attemptId, artifactSha256: "sha-3" } } }); });
  expect(screen.getByText("Newest SHA 4")).toBeVisible();
  expect(screen.queryByText("Stale SHA 3")).not.toBeInTheDocument();
});

it("catches lazy report view errors with ReportChunkBoundary and recovers without starting a new analysis", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.chunkBroken = true;
  mocks.result.mockResolvedValue({ data: { result: { objective: "Recovered report chunk" } } });
  render(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "completed" as const } }} />);

  const reopen = await screen.findByRole("button", { name: "Rapor görünümünü yeniden aç" });
  expect(reopen.closest("[data-chunk-error]")).toHaveAttribute("data-chunk-error", "true");
  mocks.chunkBroken = false;
  await user().click(reopen);
  expect(await screen.findByText("Recovered report chunk")).toBeVisible();
  expect(mocks.start).not.toHaveBeenCalled();
  spy.mockRestore();
});

it("clears visible report immediately on permission-denied and starts a fresh request when the same account re-signs in", async () => {
  mocks.result.mockResolvedValueOnce({ data: { result: { objective: "Authorized content" } } });
  const ready = { ...analysis, ai: { ...failed, status: "completed" as const } };
  const view = render(<TabularAnalysisPanel analysis={ready} />);
  expect(await screen.findByText("Authorized content")).toBeVisible();

  // permission-denied anında önceki rapor içeriğini gizler.
  mocks.user = { uid: "owner-a" };
  mocks.result.mockRejectedValueOnce(Object.assign(new Error("Yetki kalktı"), { code: "functions/permission-denied" }));
  view.rerender(<TabularAnalysisPanel analysis={ready} />);
  expect(screen.queryByText("Authorized content")).not.toBeInTheDocument();
  expect(await screen.findByRole("alert")).toBeVisible();

  // Aynı hesaba yeni oturum nesnesiyle yeniden giriş eski bekleyen Promise'i devralmaz.
  let resolveStale!: (value: { data: { result: { objective: string } } }) => void;
  mocks.user = { uid: "owner-a" };
  mocks.result
    .mockReturnValueOnce(new Promise(resolve => { resolveStale = resolve; }))
    .mockResolvedValueOnce({ data: { result: { objective: "Fresh login content" } } });
  view.rerender(<TabularAnalysisPanel analysis={ready} />);
  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(3));

  mocks.user = { uid: "owner-a" };
  view.rerender(<TabularAnalysisPanel analysis={ready} />);
  expect(await screen.findByText("Fresh login content")).toBeVisible();
  expect(mocks.result).toHaveBeenCalledTimes(4);

  await act(async () => { resolveStale({ data: { result: { objective: "Old session content" } } }); });
  expect(screen.getByText("Fresh login content")).toBeVisible();
  expect(screen.queryByText("Old session content")).not.toBeInTheDocument();
});

it("prevents delayed recheckResult recovery from overwriting a newer normal snapshot result or displaying stale recovered artifact while normal load runs", async () => {
  let resolveRecovery!: (value: unknown) => void;
  let resolveNormal!: (value: unknown) => void;
  mocks.start.mockResolvedValue({ data: { id: analysis.id, status: "completed", reused: false } });
  mocks.result
    .mockReturnValueOnce(new Promise(resolve => { resolveRecovery = resolve; }))
    .mockReturnValueOnce(new Promise(resolve => { resolveNormal = resolve; }));

  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: undefined }} snapshotTimeoutMs={20} />);
  await choose("Analiz tablosu", "revenue.xlsx · Q1");
  await choose("Hesaplama", "Kayıt sayısı");
  await user().click(screen.getByRole("button", { name: "Analizi oluştur" }));

  // 1. Toparlanma isteği başlatılır ve havada beklerken normal Firestore completed snapshot'ı gelir.
  const recoverBtn = await screen.findByRole("button", { name: "Sonucu yeniden kontrol et" });
  await user().click(recoverBtn);
  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(1));

  const readySnapshot = {
    ...analysis,
    ai: { ...failed, status: "completed" as const, attemptId: "att-fresh", artifactSha256: "sha-fresh" },
  };
  view.rerender(<TabularAnalysisPanel analysis={readySnapshot} snapshotTimeoutMs={20} />);
  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(2));

  // Normal snapshot sonucu yüklenir.
  await act(async () => {
    resolveNormal({
      data: {
        sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
        scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
        locale: "tr",
        meta: { attemptId: "att-fresh", artifactSha256: "sha-fresh", preparationAttempt: "prep-1" },
        result: { objective: "Fresh normal snapshot artifact" },
      },
    });
  });
  expect(await screen.findByText("Fresh normal snapshot artifact")).toBeVisible();

  // Geciken eski recovery yanıtı gelirse normal sonucu ezemez.
  await act(async () => {
    resolveRecovery({
      data: {
        sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
        scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
        locale: "tr",
        meta: { attemptId: "att-old", artifactSha256: "sha-old", preparationAttempt: "prep-1" },
        result: { objective: "Stale delayed recovery artifact" },
      },
    });
  });
  expect(screen.getByText("Fresh normal snapshot artifact")).toBeVisible();
  expect(screen.queryByText("Stale delayed recovery artifact")).not.toBeInTheDocument();

  // Yeni bir deneme (att-2) başlatılıp normal yükleme sürerken eski recovered artifact görünmez.
  const readyNewer = {
    ...analysis,
    ai: { ...failed, status: "completed" as const, attemptId: "att-2", artifactSha256: "sha-2" },
  };
  mocks.result.mockReturnValueOnce(new Promise(() => {}));
  view.rerender(<TabularAnalysisPanel analysis={readyNewer} />);
  expect(screen.queryByText("Fresh normal snapshot artifact")).not.toBeInTheDocument();
  expect(mocks.start).toHaveBeenCalledTimes(1);
});

it("clears both recovered and normal artifacts on permission-denied without invoking startAnalysis", async () => {
  mocks.start.mockResolvedValue({ data: { id: analysis.id, status: "completed", reused: false } });
  mocks.result.mockResolvedValueOnce({
    data: {
      sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
      scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
      locale: "tr",
      meta: { attemptId: "att-rec", artifactSha256: "sha-rec", preparationAttempt: "prep-1" },
      result: { objective: "Recovered report visible before auth loss" },
    },
  });

  const view = render(<TabularAnalysisPanel analysis={{ ...analysis, ai: undefined }} snapshotTimeoutMs={20} />);
  await choose("Analiz tablosu", "revenue.xlsx · Q1");
  await choose("Hesaplama", "Kayıt sayısı");
  await user().click(screen.getByRole("button", { name: "Analizi oluştur" }));
  await user().click(await screen.findByRole("button", { name: "Sonucu yeniden kontrol et" }));
  expect(await screen.findByText("Recovered report visible before auth loss")).toBeVisible();

  // Yetki kaybında toparlanmış görünüm de temizlenir ve yeni startAnalysis çağrılmaz.
  mocks.result.mockRejectedValueOnce(Object.assign(new Error("Yetki kalktı"), { code: "functions/permission-denied" }));
  view.rerender(<TabularAnalysisPanel analysis={{ ...analysis, ai: { ...failed, status: "completed" as const, attemptId: "att-next", artifactSha256: "sha-next" } }} />);
  expect(screen.queryByText("Recovered report visible before auth loss")).not.toBeInTheDocument();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(mocks.start).toHaveBeenCalledTimes(1);
});

it("keeps already-completed reports readable when invite access or quota blocks starting a new run", async () => {
  const completedAnalysis = {
    ...analysis,
    ai: { ...failed, status: "completed" as const, attemptId: "att-completed", artifactSha256: "sha-completed" },
  };
  mocks.result.mockResolvedValue({
    data: {
      sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
      scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
      locale: "tr",
      meta: { attemptId: "att-completed", artifactSha256: "sha-completed", preparationAttempt: "prep-1" },
      result: { objective: "Previously completed report remains readable under quota exhaustion" },
    },
  });
  mocks.start.mockRejectedValue(Object.assign(new Error("Davet veya günlük kota sınırında."), { code: "functions/permission-denied" }));

  render(<TabularAnalysisPanel analysis={completedAnalysis} />);
  expect(await screen.findByText("Previously completed report remains readable under quota exhaustion")).toBeVisible();
});

it("evicts artifacts when artifactSha256 or preparationAttempt mismatches even with the same attemptId", async () => {
  // 033: Aynı attemptId fakat farklı artifactSha256 geldiğinde sonuç reddedilir.
  mocks.result.mockResolvedValueOnce({
    data: {
      sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
      scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
      locale: "tr",
      meta: { attemptId: "att-same", artifactSha256: "sha-wrong", preparationAttempt: "prep-1" },
      result: { objective: "Wrong SHA artifact must not render" },
    },
  });
  const base = {
    ...analysis,
    artifactAttempt: "prep-1",
    ai: { ...failed, status: "completed" as const, attemptId: "att-same", artifactSha256: "sha-expected" },
  };
  const view = render(<TabularAnalysisPanel analysis={base} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(/eşleşmedi/);
  expect(screen.queryByText("Wrong SHA artifact must not render")).not.toBeInTheDocument();

  // 034: Aynı attemptId ve SHA fakat farklı preparationAttempt geldiğinde sonuç reddedilir.
  mocks.result.mockResolvedValueOnce({
    data: {
      sources: [{ sourceId: "file-0", fileName: "revenue.xlsx", sha256: "a".repeat(64) }],
      scope: { rows: 10, emptyRows: 0, groups: 0, sheet: "Q1", selection: failed.selection },
      locale: "tr",
      meta: { attemptId: "att-same", artifactSha256: "sha-expected", preparationAttempt: "prep-old" },
      result: { objective: "Stale preparationAttempt artifact must not render" },
    },
  });
  view.rerender(<TabularAnalysisPanel analysis={{ ...base, artifactAttempt: "prep-new" }} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(/eşleşmedi/);
  expect(screen.queryByText("Stale preparationAttempt artifact must not render")).not.toBeInTheDocument();
});
