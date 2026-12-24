// TASK-0042/001-010: Tablo önizlemesinde yerel satış köprüsü (hacim ve fiyat etkisi) hesaplayıcısı.
import { useState } from "react";
import { t, useLocale } from "../../i18n/runtime";
import { computeSalesBridge } from "../files/sales-bridge";

// Kullanıcının girdiği eski/yeni miktar ve birim fiyat değerlerinden çift saymayan ciro farkını gösterir.
export function SalesBridgeControl() {
  useLocale();
  const [product, setProduct] = useState("Örnek Ürün");
  const [baseQty, setBaseQty] = useState("10");
  const [basePrice, setBasePrice] = useState("20");
  const [endQty, setEndQty] = useState("12");
  const [endPrice, setEndPrice] = useState("25");

  const result = computeSalesBridge([
    {
      product: product.trim() || "Ürün",
      baseQty: Number(baseQty) || 0,
      baseUnitPrice: Number(basePrice) || 0,
      endQty: Number(endQty) || 0,
      endUnitPrice: Number(endPrice) || 0,
    },
  ]);

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Satış köprüsü (hacim / fiyat etkisi)")}</summary>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1">
          <span>{t("Ürün")}</span>
          <input
            type="text"
            className="w-24 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={product}
            onChange={e => setProduct(e.target.value)}
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Eski adet")}</span>
          <input
            type="number"
            className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground tabular-nums"
            value={baseQty}
            onChange={e => setBaseQty(e.target.value)}
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Eski fiyat")}</span>
          <input
            type="number"
            className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground tabular-nums"
            value={basePrice}
            onChange={e => setBasePrice(e.target.value)}
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Yeni adet")}</span>
          <input
            type="number"
            className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground tabular-nums"
            value={endQty}
            onChange={e => setEndQty(e.target.value)}
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Yeni fiyat")}</span>
          <input
            type="number"
            className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground tabular-nums"
            value={endPrice}
            onChange={e => setEndPrice(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        <span>{t("Başlangıç cirosu")}: {result.baseRevenue}</span>
        <span>{t("Bitiş cirosu")}: {result.endRevenue}</span>
        <span>{t("Hacim etkisi")}: {result.volumeEffect}</span>
        <span>{t("Fiyat etkisi")}: {result.priceEffect}</span>
        <span>{t("Toplam fark")}: {result.totalDelta}</span>
        <span className={result.reconciles ? "font-medium text-foreground" : "font-medium text-destructive"}>
          {result.reconciles ? t("Mutabakat sağlandı") : t("Mutabakat uyuşmadı")}
        </span>
      </div>
    </details>
  );
}
