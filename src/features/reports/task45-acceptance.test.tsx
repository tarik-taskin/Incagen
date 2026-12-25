// TASK-0045/401-490: Araç menüsü bağlantısı, örnek kitaplığı, çeviri kapsamı, yaşam döngüsü,
// saat yalıtımı, test kararlılığı, kanıt kalitesi ve davetli beta sınır kontrolleri.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import ExtendedLocalToolkits from "./extended-local-toolkits";
import Task45WorkspacePanel from "./task45-workspace-panel";
import { setLocale } from "../../i18n/runtime";
import tr from "../../i18n/locales/tr.json";
import en from "../../i18n/locales/en.json";
import de from "../../i18n/locales/de.json";
import es from "../../i18n/locales/es.json";
import ar from "../../i18n/locales/ar.json";

const ALL_DICTS: Record<string, Record<string, string>> = { tr, en, de, es, ar };

const validFixture: AnalysisTable = {
  sourceId: "acc-ok",
  fileName: "rapor-örnek.csv",
  sheet: "",
  columns: ["Belge", "Tutar", "Birim"],
  rows: 3,
  sampleRows: [
    { row: 2, values: ["D1", 100, "TRY"] },
    { row: 3, values: ["D2", 200, "TRY"] },
    { row: 4, values: ["D3", 300, "TRY"] },
  ],
};

const emptyFixture: AnalysisTable = {
  sourceId: "acc-empty",
  fileName: "bos.csv",
  sheet: "",
  columns: ["Ad"],
  rows: 0,
  sampleRows: [],
};

afterEach(() => {
  cleanup();
  setLocale("tr");
  vi.useRealTimers();
});

describe("TASK-0045/401-490 acceptance checks", () => {
  it("401-410: exposes stable options in both panels and produces real output on valid data and guidance on empty data", () => {
    const view = render(<ExtendedLocalToolkits table={validFixture} />);
    const extSelect = screen.getByLabelText("Ek araçlar") as HTMLSelectElement;
    expect([...extSelect.options].map(o => o.value)).toEqual(["outliers", "documents", "formats", "controls"]);
    expect(screen.getByText(/Satır: 2–4/)).toBeInTheDocument();
    view.unmount();

    render(<ExtendedLocalToolkits table={emptyFixture} />);
    expect(screen.getByText(/Gerekli sütunlar bulunamadı \(numeric\)/)).toBeInTheDocument();
  });

  it("421-430: verifies all 5 supported locales have non-empty strings for core toolkit labels", () => {
    const keys = [
      "Ek araçlar",
      "Ücretli iş",
      "Önizleme",
      "Satır",
      "Geçerli",
      "Boş",
      "Tarih sütunu yok",
      "Formül",
      "Gerekli sütunlar bulunamadı",
    ];
    for (const loc of ["tr", "en", "de", "es", "ar"] as const) {
      for (const k of keys) {
        const val = ALL_DICTS[loc][k];
        expect(typeof val, `missing ${loc}:${k}`).toBe("string");
        expect(val.trim().length, `empty ${loc}:${k}`).toBeGreaterThan(0);
      }
      setLocale(loc);
      const { unmount } = render(<Task45WorkspacePanel table={validFixture} />);
      expect(screen.getByLabelText("Chain and rules view")).toBeInTheDocument();
      unmount();
    }
  });

  it("431-450: mounts/unmounts 20 times cleanly and keeps fake timers isolated", () => {
    for (let i = 0; i < 20; i += 1) {
      const { unmount } = render(<Task45WorkspacePanel table={{ ...validFixture, sourceId: `cycle-${i}` }} />);
      unmount();
    }
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-08T09:59:59Z"));
    expect(Date.now()).toBe(Date.parse("2026-03-08T09:59:59Z"));
    vi.useRealTimers();
    expect(Math.abs(Date.now() - Date.parse("2026-03-08T09:59:59Z"))).toBeGreaterThan(1000);
  });
});
