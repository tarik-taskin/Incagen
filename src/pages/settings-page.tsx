import { OperationStatus } from "../components/operation-status";
import { useOutsideDismiss } from "../hooks/use-outside-dismiss";
import { t, useLocale, localeTag } from "../i18n/runtime";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, sendPasswordResetEmail, signOut } from "firebase/auth";
import { collection, onSnapshot } from "firebase/firestore";
import { useWorkspaceDeletion } from "../lib/workspace-deletion-context";
import { ArrowRight, BarChart3, CheckCircle2, Database, Eye, EyeOff, KeyRound, Link2, LogOut, Mail, MousePointer2, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Analysis } from "../../functions/src/contracts";
import { Button } from "../components/ui/button";
import { useDailyQuota } from "../hooks/use-daily-quota";
import { useAuth } from "../lib/auth-context";
import { createGoogleProvider, isDismissedPopup, signInMethods } from "../lib/auth-providers";
import { getServices } from "../lib/firebase";
import { userError } from "../lib/errors";
import { tr } from "../i18n/tr";
import { authOnlyPreview } from "../lib/deployment-mode";

// Kullanıcının çalışma alanındaki kayıtlı analiz ve belge envanterini yalnız Firestore hazırsa canlı özetler.
function useWorkspaceInventory() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<{ uid: string; total: number; ready: number; files: number } | null>(null);

  useEffect(() => {
    if (!user?.uid || authOnlyPreview) return;
    let db: ReturnType<typeof getServices>["db"] | undefined;
    try {
      db = getServices().db;
    } catch {
      return;
    }
    if (!db) return;
    return onSnapshot(
      collection(db, "users", user.uid, "analyses"),
      snap => {
        let ready = 0;
        let files = 0;
        for (const docSnap of snap.docs) {
          const data = docSnap.data() as Partial<Analysis>;
          if (data.status === "completed") ready += 1;
          files += data.report?.fileCount ?? data.report?.sources.length ?? ((data.preparationReview?.ready.length ?? 0) + (data.preparationReview?.rejected.length ?? 0));
        }
        setSummary({ uid: user.uid, total: snap.size, ready, files });
      },
      () => {
        setSummary(current => (current?.uid === user.uid ? null : current));
      },
    );
  }, [user?.uid]);

  if (!user?.uid || !summary || summary.uid !== user.uid) return null;
  return summary;
}

type ResetStatus = "idle" | "sending" | "sent";

// Hesap bilgilerini, parola yenilemeyi ve güvenli çıkışı geniş bir ayarlar görünümünde sunar.
export function SettingsPage() {
  useLocale();
  const { user } = useAuth();
  const inventory = useWorkspaceInventory();
  const quota = useDailyQuota();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [resetStatus, setResetStatus] = useState<ResetStatus>("idle");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { progress, accountPending, eraseAccount } = useWorkspaceDeletion();
  const [verifying, setVerifying] = useState(false);
  const deletePending = verifying || accountPending;
  const verification = useRef<object | null>(null);
  const resetPending = useRef(false);
  const logoutPending = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  useLayoutEffect(() => () => {
    verification.current = null;
  }, [user?.uid]);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const methods = signInMethods(user);
  useOutsideDismiss(deleteDialogRef, closeDeleteDialog, deleteOpen && !deletePending);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deleteOpen && !dialog.open) dialog.showModal();
    else if (!deleteOpen && dialog.open) dialog.close();
  }, [deleteOpen]);

  // Oturumdaki e-posta için Firebase parola sıfırlama isteği oluşturur.
  async function requestPasswordReset() {
    if (!user?.email || resetPending.current) return;
    resetPending.current = true;

    setError("");
    setResetStatus("sending");
    try {
      await sendPasswordResetEmail(getServices().auth, user.email);
      setResetStatus("sent");
    } catch (resetError) {
      setResetStatus("idle");
      setError(userError(resetError));
    } finally {
      resetPending.current = false;
    }
  }

  // Firebase oturumunu kapattıktan sonra kullanıcıyı modal açmadan landing sayfasına taşır.
  async function logout() {
    if (logoutPending.current || verification.current || accountPending) return;
    logoutPending.current = true;
    setLoggingOut(true);
    setError("");
    navigate(location.pathname, { replace: true, state: { logoutPending: true }, flushSync: true });
    try {
      await signOut(getServices().auth);
      navigate("/", { replace: true, state: null, flushSync: true });
    } catch (logoutError) {
      navigate(location.pathname, { replace: true, state: null, flushSync: true });
      setError(userError(logoutError));
    } finally {
      logoutPending.current = false;
      setLoggingOut(false);
    }
  }

  // Hesabın giriş yöntemiyle yeniden kimlik doğrulayıp onaylı silme işlevini çağırır; başarılıysa oturumu kapatır.
  // Parolası olan hesap parolayla, yalnız Google kullanan hesap Google penceresiyle doğrulanır.
  async function deleteAccount() {
    if (authOnlyPreview) return;
    const email = user?.email;
    if (!user || deleteConfirmation !== t("HESABIMI SİL") || verification.current || accountPending || progress || logoutPending.current) return;
    if (methods.password && (!email || !deletePassword)) return;
    setDeleteError("");
    const request = {};
    verification.current = request;
    setVerifying(true);
    try {
      if (methods.password && email) await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, deletePassword));
      else await reauthenticateWithPopup(user, createGoogleProvider());
      await user.getIdToken(true);
      if (verification.current !== request || getServices().auth.currentUser?.uid !== user.uid) return;
      setDeleteOpen(false);
      setDeletePassword("");
      setDeleteConfirmation("");
      setShowDeletePassword(false);
      await eraseAccount();
    } catch (actionError) {
      if (verification.current === request && !isDismissedPopup(actionError)) setDeleteError(userError(actionError));
    } finally {
      if (verification.current === request) {
        verification.current = null;
        setVerifying(false);
      }
    }
  }

  // İptalde şifreyi ve onay metnini bellekte tutmaz; işlem sürerken diyalogu kapatmaz ve açıcıya odak döndürür.
  function closeDeleteDialog() {
    if (deletePending) return;
    verification.current = null;
    setVerifying(false);
    setDeleteOpen(false);
    setDeletePassword("");
    setDeleteConfirmation("");
    setShowDeletePassword(false);
    setDeleteError("");
    requestAnimationFrame(() => deleteTriggerRef.current?.focus());
  }

  return (
    <section className="mx-auto w-full max-w-6xl" aria-labelledby="settings-title">
      <div className="surface relative overflow-hidden rounded-[2rem] border border-border bg-gradient-to-br from-card via-card to-primary/[0.07] p-6 shadow-sm dark:to-secondary/[0.05] sm:p-8">
        <span className="pointer-events-none absolute -end-16 -top-28 h-72 w-72 rounded-full border border-primary/10 bg-primary/[0.035] dark:border-secondary/10 dark:bg-secondary/[0.025]" aria-hidden="true" />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary">{t("Hesap merkezi")}</p>
            <h1 id="settings-title" className="mt-2 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">{t("Çalışma alanı ayarları")}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Hesabınız, veri kaynaklarınız ve oturum kontrolünüz tek bir düzenli alanda.")}</p>
          </div>
          <span className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />  {t("Oturum açık")} </span>
        </div>
      </div>

      {error && <p role="alert" className="mt-6 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{t(error)}</p>}

      <div className="mt-6 grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
        <article className="surface rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-7" aria-labelledby="account-summary-title">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary">{t("01 / Kimlik")}</p>
          <div className="mt-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:bg-secondary/10 dark:text-secondary">
            <UserRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 id="account-summary-title" className="mt-5 text-xl font-semibold tracking-[-0.025em]">{t("Hesap özeti")}</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("Çalışmalarınız bu hesapla ilişkilendirilir.")}</p>

          <dl className="mt-6 space-y-4">
            <div className="rounded-2xl border border-border/80 bg-muted/45 p-4">
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"><Mail className="h-4 w-4" aria-hidden="true" />  {t("Bağlı e-posta")}</dt>
              <dd className="mt-2 break-all text-sm font-semibold">{user?.email}</dd>
            </div>
            <div className="rounded-2xl border border-border/80 bg-muted/45 p-4">
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"><ShieldCheck className="h-4 w-4" aria-hidden="true" />  {t("Giriş yöntemi")}</dt>
              <dd className="mt-2 text-sm font-semibold">{methods.google && methods.password ? t("Google ve e-posta/parola") : methods.google ? t("Google") : t("E-posta ve parola")}</dd>
            </div>
          </dl>

        </article>

        <article className="surface flex h-full flex-col rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-7" aria-labelledby="password-settings-title">
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary">{t("02 / Güvenlik")}</p>
            <div className="flex flex-col gap-5">
              <div className="flex gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:bg-secondary/10 dark:text-secondary">
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="password-settings-title" className="text-lg font-semibold">{t("Şifre değiştir")}</h2>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">{methods.password ? t("Bağlı e-posta adresinize güvenli bir şifre değiştirme bağlantısı gönderin. Mevcut şifrenizi bu ekranda paylaşmanız gerekmez.") : t("Bu hesap Google ile giriş yapıyor. Parolanızı Google hesabınızdan yönetirsiniz.")}</p>
                </div>
              </div>
              {methods.password && <Button type="button" variant="outline" className="h-11 w-fit rounded-xl px-5" disabled={!user?.email || resetStatus === "sending"} onClick={requestPasswordReset}>
                <Mail className="me-2 h-4 w-4" aria-hidden="true" />
                {resetStatus === "sending" ? t("Gönderiliyor…") : resetStatus === "sent" ? t("Tekrar gönder") : t("E-postaya bağlantı gönder")}
              </Button>}
            </div>

            {resetStatus === "sent" && (
              <div role="status" className="mt-5 flex gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{t("Şifre değiştirme isteği hazırlandı")}</p>
                  <p className="mt-1 leading-6">{t("Canlı ortamda bağlantı")} <strong>{user?.email}</strong>  {t("adresine gönderilir. Yerel Firebase emülatörü gerçek e-posta teslim etmez.")}</p>
                </div>
              </div>
            )}
            {methods.password && <div className="mt-auto border-t border-border pt-5">
              <div className="flex items-start gap-3 rounded-2xl bg-muted/40 p-4">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary dark:text-secondary" aria-hidden="true" />
                <p className="text-xs leading-5 text-muted-foreground">{t("Şifre bağlantısı yalnızca bağlı e-posta adresinize gönderilir. Parolanız bu ekranda görüntülenmez.")}</p>
              </div>
            </div>}
        </article>
      </div>

      {(inventory || quota.ready) && (
        <section className="surface mt-6 rounded-[2rem] border border-border bg-card p-6 shadow-sm sm:p-8" aria-labelledby="workspace-inventory-title">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary"><Database className="h-4 w-4" aria-hidden="true" />  {t("Çalışma alanı özeti")}</span>
              <h2 id="workspace-inventory-title" className="mt-2 text-xl font-semibold tracking-tight">{t("Veri ve kota durumu")}</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{t("Kayıtlı analizleriniz yalnızca hesabınıza özeldir; dilediğiniz zaman geçmişten yönetebilirsiniz.")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/app/history" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t("Geçmişi aç")}<ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" /></Link>
              <Link to="/app/plan" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t("Plan ayrıntıları")}<ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" /></Link>
            </div>
          </div>
          <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {inventory && (
              <>
                <div className="rounded-2xl border border-border/80 bg-muted/40 p-4">
                  <dt className="text-xs text-muted-foreground">{t("Toplam analiz")}</dt>
                  <dd className="mt-1.5 text-2xl font-semibold tabular-nums">{inventory.total.toLocaleString(localeTag())}</dd>
                </div>
                <div className="rounded-2xl border border-border/80 bg-muted/40 p-4">
                  <dt className="text-xs text-muted-foreground">{t("Analize hazır")}</dt>
                  <dd className="mt-1.5 text-2xl font-semibold tabular-nums">{inventory.ready.toLocaleString(localeTag())}</dd>
                </div>
                <div className="rounded-2xl border border-border/80 bg-muted/40 p-4">
                  <dt className="text-xs text-muted-foreground">{t("Kayıtlı belge")}</dt>
                  <dd className="mt-1.5 text-2xl font-semibold tabular-nums">{inventory.files.toLocaleString(localeTag())}</dd>
                </div>
              </>
            )}
            {quota.ready && (
              <div className="rounded-2xl border border-border/80 bg-muted/40 p-4">
                <dt className="text-xs text-muted-foreground">{t("Bugünkü analiz hakkı")}</dt>
                <dd className="mt-1.5 text-2xl font-semibold tabular-nums">{quota.used.toLocaleString(localeTag())} / {quota.limit.toLocaleString(localeTag())}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <section className="surface mt-6 overflow-hidden rounded-[2rem] border border-border bg-card shadow-sm" aria-labelledby="connections-title">
        <div className="border-b border-border bg-gradient-to-r from-primary/[0.07] via-card to-secondary/[0.12] p-6 dark:from-primary/20 dark:to-secondary/[0.05] sm:p-8">
          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary"><Link2 className="h-4 w-4" aria-hidden="true" />  {t("03 / Veri kaynakları")}</span>
          <h2 id="connections-title" className="mt-2 text-2xl font-semibold tracking-tight">{t("Kaynakları bir araya getirin")}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Bağlantılar eklendiğinde trafik ve davranış verilerini çalışmalarınızla aynı yerde yönetebileceksiniz.")}</p>
        </div>
        <div className="grid gap-4 p-5 sm:p-7 lg:grid-cols-2">
          {[
            { name: "Google Analytics", subtitle: "Ziyaretçi ve trafik verileri", icon: BarChart3, tone: "from-amber-400/20 to-orange-500/10 text-amber-700 dark:text-amber-300" },
            { name: "Microsoft Clarity", subtitle: "Oturum ve davranış içgörüleri", icon: MousePointer2, tone: "from-sky-400/20 to-blue-500/10 text-sky-700 dark:text-sky-300" },
          ].map(({ name, subtitle, icon: Icon, tone }) => <article key={name} className="flex min-w-0 flex-col rounded-3xl border border-border bg-background/70 p-5 transition-colors hover:border-primary/25 dark:hover:border-secondary/25">
            <div className="flex items-start justify-between gap-3"><span className={"flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br " + tone}><Icon className="h-6 w-6" aria-hidden="true" /></span><span className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">{t("Harici kaynak")}</span></div>
            <h3 className="mt-5 text-lg font-semibold">{t(name)}</h3><p className="mt-1 text-sm text-muted-foreground">{t(subtitle)}</p>
            <button type="button" disabled className="mt-6 min-h-11 w-full cursor-not-allowed rounded-xl border border-border bg-muted/60 px-4 text-sm font-semibold text-muted-foreground">{t("Hesabı bağla")}</button>
          </article>)}
        </div>
      </section>

      <section className="surface mt-6 rounded-[2rem] border border-border bg-card p-6 shadow-sm sm:p-8" aria-labelledby="session-settings-title">
        <p className="mb-5 text-xs font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary">{t("04 / Oturum")}</p>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><LogOut className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h2 id="session-settings-title" className="text-lg font-semibold">{t("Aktif oturum")}</h2>
              <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">{t("Çıkışta devam eden yükleme durdurulur ve seçili yerel dosyalar temizlenir. Tamamlanan raporlar hesabınızda kalır.")}</p>
            </div>
          </div>
          <Button type="button" className="h-11 shrink-0 rounded-xl px-5" disabled={loggingOut || deletePending} aria-busy={loggingOut} onClick={logout}>{loggingOut ? t("Oturum kapatılıyor…") : t(tr.auth.logout)}</Button>
        </div>
      </section>

      <section className="mt-6 flex flex-col gap-5 rounded-[2rem] border border-red-500/20 bg-red-500/[0.035] p-6 dark:bg-red-500/[0.06] sm:flex-row sm:items-center sm:justify-between sm:p-8" aria-labelledby="delete-account-title">
        <div className="flex items-start gap-4"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-500/10 text-red-700 dark:text-red-300"><Trash2 className="h-5 w-5" aria-hidden="true" /></span><div><p className="text-xs font-semibold uppercase tracking-[0.15em] text-red-700 dark:text-red-300">{t("Tehlikeli alan")}</p><h2 id="delete-account-title" className="mt-1 text-lg font-semibold">{t("Hesabı sil")}</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Hesabınız, analiz geçmişiniz ve yüklediğiniz belgeler kalıcı olarak silinir. Bu işlem geri alınamaz.")}</p></div></div>
        <Button ref={deleteTriggerRef} type="button" variant="outline" className="h-11 shrink-0 scroll-mb-28 scroll-mt-24 rounded-xl border-red-500/30 px-5 text-red-700 hover:bg-red-500/10 dark:text-red-300" disabled={deletePending || loggingOut || Boolean(progress)} onClick={() => authOnlyPreview ? setError("Bu önizlemede hesap silme henüz etkin değil.") : setDeleteOpen(true)}>{t("Hesabı sil")}</Button>
      </section>

      {!deleteOpen && deleteError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{t(deleteError)}</p>}
      <dialog ref={deleteDialogRef} role="alertdialog" aria-labelledby="delete-account-dialog-title" aria-describedby="delete-account-dialog-description" onCancel={event => { event.preventDefault(); closeDeleteDialog(); }} onClose={closeDeleteDialog}
        className="surface w-[min(92vw,32rem)] max-w-none overscroll-contain rounded-[2rem] border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-slate-950/60 backdrop:backdrop-blur-sm">
        <div className="p-6 sm:p-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-700 dark:text-red-300"><Trash2 className="h-5 w-5" aria-hidden="true" /></span>
          <h2 id="delete-account-dialog-title" className="mt-5 text-2xl font-semibold tracking-tight">{t("Hesabınızı kalıcı olarak silin")}</h2>
          <p id="delete-account-dialog-description" className="mt-2 text-sm leading-6 text-muted-foreground">{methods.password ? t("Bu işlem hesabınızı, tüm analizlerinizi ve belgelerinizi siler. Devam etmek için parolanızı ve aşağıdaki onay metnini girin.") : t("Bu işlem hesabınızı, tüm analizlerinizi ve belgelerinizi siler. Onay metnini girin; ardından açılan Google penceresinde kimliğinizi doğrulayın.")}</p>
          {verifying && <div className="mt-4"><OperationStatus>{t("Kimliğiniz doğrulanıyor…")}</OperationStatus></div>}
          <form className="mt-6 space-y-4" onSubmit={event => { event.preventDefault(); void deleteAccount(); }}>
            {methods.password && <div><label htmlFor="delete-account-password" className="text-sm font-medium">{t("Mevcut parola")}</label><div className="relative mt-2"><input id="delete-account-password" name="delete-account-password" type={showDeletePassword ? "text" : "password"} autoComplete="current-password" value={deletePassword} onChange={event => setDeletePassword(event.target.value)} disabled={deletePending} className="h-12 w-full rounded-xl border border-input bg-background px-4 pe-12 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" /><button type="button" aria-label={showDeletePassword ? t("Parolayı gizle") : t("Parolayı göster")} className="absolute end-1 top-1 flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" onClick={() => setShowDeletePassword(value => !value)}>{showDeletePassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}</button></div></div>}
            <div><label htmlFor="delete-account-confirmation" className="text-sm font-medium">{t("Onaylamak için")} <strong>{t("HESABIMI SİL")}</strong>  {t("yazın")}</label><input id="delete-account-confirmation" name="delete-account-confirmation" type="text" autoComplete="off" spellCheck={false} value={deleteConfirmation} onChange={event => setDeleteConfirmation(event.target.value)} disabled={deletePending} className="mt-2 h-12 w-full rounded-xl border border-input bg-background px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" /></div>
            {deleteError && <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{t(deleteError)}</p>}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" className="rounded-xl" disabled={deletePending} onClick={closeDeleteDialog}>{t("Vazgeç")}</Button><Button type="submit" className="rounded-xl bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-700" disabled={deletePending || (methods.password && !deletePassword) || deleteConfirmation !== t("HESABIMI SİL")}>{deletePending ? t("Kimliğiniz doğrulanıyor…") : t("Hesabı kalıcı olarak sil")}</Button></div>
          </form>
        </div>
      </dialog>
    </section>
  );
}
