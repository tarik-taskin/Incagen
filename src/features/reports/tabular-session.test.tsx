import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Analysis } from "../../../functions/src/contracts";
import type { AnalysisTable, AiJob } from "../../../functions/src/analysis/tabular-contract";
import { TabularAnalysisPanel } from "./tabular-analysis-panel";
import { resetAnalysisResultLoader } from "./analysis-result-loader";

const mocks = vi.hoisted(() => ({ user: { uid: "owner-a" }, tables: vi.fn(), result: vi.fn(), start: vi.fn() }));
vi.mock("../../lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("../../lib/firebase", () => ({ getServices: () => ({ functions: {} }) }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_functions: unknown, name: string) => name === "startAnalysis" ? mocks.start : name === "getAnalysisResult" ? mocks.result : mocks.tables }));
vi.mock("./live-analysis-report", () => ({ default: ({ artifact }: { artifact: { result: { objective: string } } }) => <p>{artifact.result.objective}</p> }));

const sourceA: AnalysisTable = { sourceId: "file-0", fileName: "revenue.xlsx", sheet: "Q1", columns: ["Team", "Amount", "Region"], rows: 10 };
const sourceB: AnalysisTable = { sourceId: "file-1", fileName: "costs.xlsx", sheet: "Q1", columns: ["Team", "Cost"], rows: 20 };
const limits = { rows: 5000, groups: 12, attempts: 3 };
const failed: AiJob = { status: "failed", attemptId: "attempt-a", attempts: 1, maxAttempts: 3, startedAt: 1, leaseUntil: 1, stage: "calculating", locale: "tr", sourceId: "file-0",
  selection: { sheet: "Q1", valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "USD" } };
const analysis = { id: "analysis-a", status: "completed", createdAt: 1, updatedAt: 1 } as Analysis;

beforeEach(() => {
  mocks.user = { uid: "owner-a" }; mocks.tables.mockReset(); mocks.result.mockReset(); mocks.start.mockReset();
  mocks.tables.mockResolvedValue({ data: { access: "available", tables: [sourceA, sourceB], limits } });
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
  HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  resetAnalysisResultLoader();
  vi.restoreAllMocks();
});

// Kullanıcı gerçek Radix seçeneklerini seçer; sayfa/sütun değerleri testte kestirmeden atanmaz.
async function choose(label: string, option: string) {
  await userEvent.click(await screen.findByRole("combobox", { name: label }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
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
  await userEvent.click(await screen.findByRole("button", { name: "Yeniden dene" }));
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
  await userEvent.click(await screen.findByRole("button", { name: "Yeniden dene" }));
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
  let resolveResult!: (value: { data: { result: { objective: string } } }) => void;
  mocks.result.mockReturnValue(new Promise(resolve => { resolveResult = resolve; }));
  const ready = { ...analysis, ai: { ...failed, status: "completed" as const, artifactSha256: "digest-1" } };

  render(<>
    <TabularAnalysisPanel analysis={ready} />
    <TabularAnalysisPanel analysis={ready} />
  </>);

  await waitFor(() => expect(mocks.result).toHaveBeenCalledTimes(1));
  await act(async () => { resolveResult({ data: { result: { objective: "Shared verified report" } } }); });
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
  await userEvent.click(screen.getByRole("button", { name: "Analizi oluştur" }));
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
  await userEvent.click(screen.getByRole("button", { name: "Yeniden yükle" }));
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
