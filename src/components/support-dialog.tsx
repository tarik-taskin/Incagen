import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, Copy, Headphones, LoaderCircle, Mail, X } from "lucide-react";
import { useOutsideDismiss } from "../hooks/use-outside-dismiss";
import { getLocale, t, useLocale } from "../i18n/runtime";
import { hasOpenPopover } from "../lib/popover-layers";
import { Button } from "./ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { buildSupportDiagnosticSnippet, getSupportConfig, sendSupportMessage, supportMailto, supportTopics, supportTopicLabels, type SupportTopic } from "../features/support/support";

const questions = [
  [
    "Hangi belge türlerini birlikte kullanabilirim?",
    "PDF, Word, Excel, CSV, TSV, PowerPoint, metin, JSON ve desteklenen görselleri aynı çalışmada bir araya getirebilirsiniz. Aynı dönem, konu veya iş sorusuyla ilişkili dosyaları birlikte seçin. Kalan belge ve boyut kapasitesi yükleme alanında gösterilir; hazırlığa başlamadan önce seçiminizi düzenleyebilirsiniz."
  ],
  [
    "Analiz hedefini nasıl netleştirebilirim?",
    "Yanıt aradığınız soruyu; dönem, karşılaştırma ve karar bağlamıyla belirtin. Örneğin “Son iki dönemde gelir ve maliyetler nasıl değişti, hangi hizmet alanları öne çıktı?” gibi bir hedef, incelemenin odağını belirler. Birbiriyle ilişkili belgeleri seçin ve tek bir ana soruya odaklanın; hedefiniz çalışmanızla birlikte saklanır."
  ],
  [
    "Örnek raporları nasıl değerlendirebilirim?",
    "Önce yönetici özetini ve temel göstergeleri inceleyin; ardından ilgili grafik, tablo ve bulguların dayanaklarını açın. Örnek dosyaları indirerek rapordaki verilerle karşılaştırabilirsiniz. Ticari performans örneği finansal görünümü, müşteri deneyimi örneği ise analiz sonrası geri bildirimlerin değerlendirilmesini gösterir."
  ],
  [
    "Çalışmalarımı ve kaynak belgelerimi nasıl yönetirim?",
    "Geçmiş bölümünde çalışmalarınızı başlık, analiz hedefi veya dosya adıyla bulun; tarih ve durum filtreleriyle listeyi daraltın. Hazırlanan çalışmayı yeniden açabilir, kaynak belgelerine ulaşabilir ve ihtiyacınız olmayan kayıtları kaynaklarıyla birlikte silebilirsiniz. Henüz hazırlamadığınız yerel dosyalar için sayfayı yenileme veya çıkış sonrasında yeniden seçim gerekir."
  ],
  [
    "Sonuçların dayanaklarını nasıl doğrularım?",
    "Örnek raporda bir metrik, grafik değeri veya Kaynakları incele bağlantısı üzerinden ilgili belgeyi açın. Kaynak görünümü, dosya türüne göre özgün satır, sayfa ya da metin bölümünü korur; indirdiğiniz belgeyle karşılaştırabilirsiniz. Kendi çalışmalarınızda belge kapsamını ve okuma notlarını hazırlık özetinden kontrol edin."
  ]
];

// Yardımı kısa yanıtlarla açar; mesajı ayrı bir adımda toplar ve yalnız doğrulanan gönderimi başarılı gösterir.
export function SupportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useLocale();
  const reducedMotion = useReducedMotion();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  // Konu listesi diyaloğun üst katmanında açılabilsin diye öğe state'te de tutulur.
  const [dialogElement, setDialogElement] = useState<HTMLDialogElement | null>(null);
  const dialogRef = useCallback((node: HTMLDialogElement | null) => { dialog.current = node; setDialogElement(node); }, []);
  const closeButton = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const [compose, setCompose] = useState(false);
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState<SupportTopic>("question");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [diagCopied, setDiagCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [diagTimestamp, setDiagTimestamp] = useState(() => new Date().toISOString());
  const config = getSupportConfig();
  const diagnosticSnippet = buildSupportDiagnosticSnippet({
    topic,
    locale: getLocale(),
    pathname: typeof window !== "undefined" ? window.location.pathname : "/",
    timestamp: diagTimestamp,
  });

  // 161 & 164: Önizleme ve pano tek kaynaktan gerçek saatle üretilir; pano reddedilirse açık hata ve manuel seçim kalır.
  async function copyDiagnostic() {
    const nextTimestamp = new Date().toISOString();
    setDiagTimestamp(nextTimestamp);
    const snippet = buildSupportDiagnosticSnippet({
      topic,
      locale: getLocale(),
      pathname: typeof window !== "undefined" ? window.location.pathname : "/",
      timestamp: nextTimestamp,
    });
    if (!navigator.clipboard?.writeText) {
      setDiagCopied("failed");
      return;
    }
    try {
      await navigator.clipboard.writeText(snippet);
      setDiagCopied("copied");
    } catch {
      setDiagCopied("failed");
    }
  }
  useOutsideDismiss(dialog, onClose, open);
  useEffect(() => {
    if (open && !dialog.current?.open) { dialog.current?.showModal(); closeButton.current?.focus(); }
    else if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);
  useEffect(() => () => { controller.current?.abort(); controller.current = null; lock.current = false; }, []);

  // Çift tıklamayı kilitler; servis hatasında yazılan alanları korur ve yeniden denemeyi kullanıcıya bırakır.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !config.accessKey) return;
    lock.current = true; setState("sending");
    const abort = new AbortController(); controller.current = abort;
    const timeout = setTimeout(() => abort.abort(), 20_000);
    try {
      await sendSupportMessage({ email, topic, message }, config.accessKey, abort.signal);
      if (controller.current === abort && !abort.signal.aborted) { setState("sent"); setMessage(""); }
    }
    catch { if (controller.current === abort) setState("error"); }
    finally { clearTimeout(timeout); if (controller.current === abort) { controller.current = null; lock.current = false; } }
  }

  return <dialog ref={dialogRef} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onCancel={event => { if (hasOpenPopover()) event.preventDefault(); else onClose(); }} onClose={onClose} className="surface w-[min(92vw,34rem)] overscroll-contain max-w-none overflow-y-auto rounded-[1.75rem] border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-slate-950/45 backdrop:backdrop-blur-sm">
    <div className="p-5 sm:p-8">
      <div className="flex items-start justify-between gap-4"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/[0.07] text-primary dark:bg-secondary/10 dark:text-secondary"><Headphones className="h-5 w-5" aria-hidden="true" /></span><button ref={closeButton} type="button" aria-label={t("Kapat")} onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><X className="h-4 w-4" aria-hidden="true" /></button></div>
      <h2 id={`${id}-title`} className="mt-5 text-2xl font-semibold tracking-tight">{t("Destek ve yardım")}</h2><p id={`${id}-description`} className="mt-2 text-sm leading-6 text-muted-foreground">{t("Takıldığınız yerden birlikte ilerleyelim.")}</p>
      {state === "sent" ? <motion.div role="status" initial={{ opacity: reducedMotion ? 1 : 0, y: reducedMotion ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : 0.22 }} className="mt-7 rounded-2xl border border-emerald-500/15 bg-gradient-to-b from-emerald-500/[0.06] via-card to-card px-5 py-7 text-center dark:from-emerald-400/[0.08]">
        <span className="mx-auto flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full border border-emerald-500/10 bg-emerald-500/[0.06] p-2 dark:border-emerald-400/15"><span className="flex h-full w-full items-center justify-center rounded-full border border-emerald-500/15 bg-card text-emerald-700 shadow-[0_3px_12px_-6px_rgba(16,185,129,0.4)] dark:text-emerald-300"><motion.svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><motion.path d="m5 12 4 4L19 6" initial={{ pathLength: reducedMotion ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: reducedMotion ? 0 : 0.3, delay: reducedMotion ? 0 : 0.08, ease: "easeOut" }} /></motion.svg></span></span>
        <h3 className="mt-5 text-lg font-semibold tracking-tight">{t("Mesajınız bize ulaştı")}</h3><p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-muted-foreground">{t("Yanıtımızı belirttiğiniz e-posta adresine göndereceğiz.")}</p><Button className="mt-6 min-h-11 w-full rounded-xl" onClick={() => { setState("idle"); setCompose(false); }}>{t("Tamam")}</Button>
      </motion.div> : compose ? <form onSubmit={submit} className="mt-6 space-y-4" aria-busy={state === "sending"}>
        <button type="button" onClick={() => setCompose(false)} className="inline-flex min-h-9 items-center gap-2 rounded text-xs font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><ArrowLeft className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />{t("Yardıma dön")}</button>
        <fieldset disabled={state === "sending"} className="space-y-4"><label className="block text-sm font-medium">{t("E-posta")}<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} className="form-control mt-1.5" /></label><div className="text-sm font-medium"><span id={`${id}-topic`}>{t("Konu")}</span><Select value={topic} onValueChange={value => { setTopic(value as SupportTopic); setDiagCopied("idle"); }}><SelectTrigger aria-labelledby={`${id}-topic`} className="mt-1.5 h-11 font-normal"><SelectValue /></SelectTrigger><SelectContent container={dialogElement}>{supportTopics.map(value => <SelectItem key={value} value={value}>{t(supportTopicLabels[value])}</SelectItem>)}</SelectContent></Select></div><label className="block text-sm font-medium">{t("Mesajınız")}<textarea aria-label={t("Mesajınız")} required maxLength={2000} rows={4} value={message} onChange={event => setMessage(event.target.value)} className="form-control mt-1.5 min-h-28 resize-y" /></label></fieldset>
        {state === "error" && <p role="alert" className="text-sm leading-6 text-red-700 dark:text-red-300">{t("Gönderimi doğrulayamadık. Mesajınız korundu; yeniden deneyebilir veya bize e-posta yazabilirsiniz.")}</p>}
        {config.accessKey ? <Button type="submit" disabled={state === "sending" || !message.trim()} className="min-h-11 w-full gap-2">{state === "sending" && <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}{state === "sending" ? t("Gönderiliyor…") : t("Mesajı gönder")}</Button> : config.email && <Button type="button" className="min-h-11 w-full" onClick={event => { if (event.currentTarget.closest("form")?.reportValidity()) window.location.href = supportMailto(config.email, { email, topic, message }); }}>{t("E-postada aç")}</Button>}
        <p className="text-xs leading-5 text-muted-foreground">{config.accessKey ? t("Mesajınız yalnız destek ekibine iletilir. Analiz belgelerinizi veya parolanızı paylaşmayın.") : t("Göndermeyi e-posta uygulamanızda tamamlayın.")}</p>
        <div className="space-y-2 border-t border-border/70 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-xl text-xs" onClick={copyDiagnostic}>
              {diagCopied === "copied" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {diagCopied === "copied" ? t("Tanı bilgisi kopyalandı") : t("Tanı bilgisini kopyala")}
            </Button>
            <span className="text-[11px] text-muted-foreground">{t("Kişisel e-posta veya belge içeriği içermez.")}</span>
          </div>
          {diagCopied === "failed" && <p role="alert" className="text-[11px] text-destructive">{t("Tanı bilgisi panoya kopyalanamadı; aşağıdan elle seçebilirsiniz.")}</p>}
          <details open={diagCopied === "failed"} className="text-[11px] text-muted-foreground">
            <summary className="w-fit cursor-pointer rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t("Tanı bilgisini önizle")}</summary>
            <pre className="mt-2 select-all overflow-x-auto rounded-xl border border-border bg-muted/50 p-2.5 font-mono text-[10px] leading-5 text-foreground">{diagnosticSnippet}</pre>
          </details>
        </div>
      </form> : <><div className="mt-6 divide-y divide-border/70">{questions.map(([question, answer]) => <details name={`${id}-faq`} key={question} className="group py-1"><summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-xl px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">{t(question)}<ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" /></summary><p className="px-2 pb-4 text-sm leading-7 text-muted-foreground">{t(answer)}</p></details>)}</div><div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5"><Link to="/" onClick={onClose} className="inline-flex min-h-10 items-center gap-2 rounded text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-secondary">{t("Nasıl çalışır?")}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>{(config.email || config.accessKey) && <Button onClick={() => setCompose(true)} className="gap-2"><Mail className="h-4 w-4" aria-hidden="true" />{t("Bize yazın")}</Button>}</div></>}
      {config.email && <a href={supportMailto(config.email)} className="mt-5 block w-fit max-w-full break-all rounded text-xs text-muted-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{config.email}</a>}
    </div>
  </dialog>;
}
