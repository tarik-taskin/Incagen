import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { setLocale } from "../i18n/runtime";

// jsdom kaydırma düzeni hesaplamaz; gerçek viewport davranışı tarayıcı testlerinde sınanır.
window.scrollTo = () => undefined;

// Her bileşen testinden sonra oluşturulan DOM ağacını ve etkin dili temizler.
afterEach(() => {
  cleanup();
  setLocale("tr");
});

// jsdom File.text eksikliğini tarayıcı FileReader davranışıyla tamamlar.
if (!File.prototype.text) {
  File.prototype.text = function () {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(this);
    });
  };
}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});
