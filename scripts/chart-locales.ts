import type { Plugin } from "vite";

// Grafik kitaplığının uygulamanın kullanmadığı yerleşik sözlüğünü yayın paketinden çıkarır.
export function chartLocales(): Plugin {
  return {
    name: "incagen-chart-locales",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (id.endsWith("/echarts/lib/core/locale.js")) {
        const scoped = code
          .replace(/^import lang(?!EN\b)[A-Z]{2} from '\.\.\/i18n\/lang[A-Z]{2}\.js';\s*$/gm, "")
          .replace(/^var LOCALE_(?!EN\b)[A-Z]{2} = '[A-Z]{2}';\s*$/gm, "")
          .replace(/^export var SYSTEM_LANG = [\s\S]*?(?=\nexport function registerLocale)/m, "export var SYSTEM_LANG = DEFAULT_LOCALE;")
          .replace(/locale === LOCALE_(?!EN\b)[A-Z]{2} \|\| /g, "")
          .replace(/^registerLocale\(LOCALE_(?!EN\b)[A-Z]{2}, lang[A-Z]{2}\);\s*$/gm, "");
        if (scoped === code || /\b(?:LOCALE_|lang)(?!EN\b)[A-Z]{2}\b/.test(scoped)) {
          this.error("Grafik kitaplığının yayın dili doğrulanamadı.");
        }
        return scoped;
      }
      if (id.endsWith("/zrender/lib/contain/text.js")) {
        // Aynı tam genişlik özelliğini taşıyan nötr bir harfle SVG boyut ölçümünü korur.
        return code.replace(/(stWideCharWidth: platformApi\.measureText\()'.'(?=, font\))/u, "$1'Ｍ'");
      }
      if (id.endsWith("/echarts/lib/model/globalDefault.js")) {
        return code.replace(/fontFamily: platform\.match\(\/\^Win\/\) \? '[^']+' : 'sans-serif'/, "fontFamily: 'sans-serif'");
      }
    },
  };
}
