import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { Check, Upload, TriangleAlert } from "lucide-react";
import type { Analysis, CreateAnalysis, UploadFileCheck } from "../../../functions/src/contracts";
import { Button } from "../ui/button";
import { computeFileSha256 } from "../../features/files/file-hash";
import { formatFileSize } from "../../features/files/file-rules";
import { getServices } from "../../lib/firebase";
import { useAuth } from "../../lib/auth-context";
import { useWorkspace } from "../../lib/workspace-context";
import { userError } from "../../lib/errors";
import { t } from "../../i18n/runtime";

// Kesintiye uğrayan bir analizin sunucu manifestini kayıt açmadan kontrol eder ve eksik dosyaları içerik özetiyle doğrular.
export function ResumeUploadSection({ analysis }: { analysis: Analysis }) {
  const { user } = useAuth();
  const workspace = useWorkspace();
  const [uploadedKeys, setUploadedKeys] = useState<string[] | null>(null);
  const [fileChecks, setFileChecks] = useState<Record<string, UploadFileCheck>>({});
  const [filesByKey, setFilesByKey] = useState<Record<string, File>>({});
  const [checkError, setCheckError] = useState("");
  const [mismatchError, setMismatchError] = useState("");
  const [validating, setValidating] = useState(false);
  const hashAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => { hashAbortRef.current?.abort(); }, []);

  const entries = useMemo(() => {
    if (!analysis.manifest) return [];
    return Object.entries(analysis.manifest).sort(
      ([a], [b]) => Number(a.replace("file-", "")) - Number(b.replace("file-", "")),
    );
  }, [analysis.manifest]);

  const inFlightCheckRef = useRef<{
    key: string;
    promise: Promise<{ uploadedKeys: string[]; fileChecks: UploadFileCheck[] }>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (!user?.uid || !entries.length || !analysis.objective) return;
    const checkKey = `${user.uid}:${analysis.id}`;
    if (inFlightCheckRef.current?.key !== checkKey) {
      const promise = httpsCallable<CreateAnalysis, { id: string; paths: string[]; uploadedKeys?: string[]; fileChecks?: UploadFileCheck[] }>(
        getServices().functions,
        "createAnalysis",
      )({
        requestId: analysis.id,
        title: analysis.title,
        business: analysis.business,
        objective: analysis.objective,
        checkOnly: true,
        files: entries.map(([, item]) => item),
      }).then(res => ({
        uploadedKeys: res.data.uploadedKeys ?? [],
        fileChecks: res.data.fileChecks ?? [],
      }));
      inFlightCheckRef.current = { key: checkKey, promise };
    }
    inFlightCheckRef.current.promise
      .then(result => {
        if (!active) return;
        setUploadedKeys(result.uploadedKeys);
        setFileChecks(Object.fromEntries(result.fileChecks.map(item => [item.key, item])));
        setCheckError("");
      })
      .catch(err => {
        if (inFlightCheckRef.current?.key === checkKey) inFlightCheckRef.current = null;
        if (!active) return;
        setCheckError(userError(err));
      });
    return () => { active = false; };
  }, [analysis.id, analysis.title, analysis.business, analysis.objective, entries, user?.uid]);

  if (!entries.length) return null;

  const uploadedSet = new Set(uploadedKeys ?? []);
  const hasUnreadable = Object.values(fileChecks).some(item => item.state === "unreadable");
  const hasLegacyUnverified = Object.values(fileChecks).some(item => item.state === "legacy-unverified");
  const blocked = hasUnreadable || hasLegacyUnverified || Boolean(checkError);
  const missingEntries = entries.filter(([key]) => !uploadedSet.has(key));
  const readyToResume = uploadedKeys !== null && !blocked && !validating && missingEntries.every(([key]) => Boolean(filesByKey[key]));

  async function handleSelectFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setMismatchError("");
    setValidating(true);
    hashAbortRef.current?.abort();
    const controller = new AbortController();
    hashAbortRef.current = controller;
    try {
      const next = { ...filesByKey };
      const errors: string[] = [];

      for (const file of Array.from(list)) {
        const candidateType = file.type || "application/octet-stream";
        const candidates = missingEntries.filter(([key, entry]) =>
          !next[key] && entry.name === file.name && entry.size === file.size && entry.contentType === candidateType,
        );
        if (candidates.length === 0) {
          const sameName = missingEntries.find(([, entry]) => entry.name === file.name);
          if (sameName) {
            errors.push(
              t("{0}: Dosya boyutu veya türü orijinal manifest ile eşleşmiyor ({1} bekleniyordu).", file.name, formatFileSize(sameName[1].size)),
            );
          } else {
            errors.push(t("{0}: Bu dosya beklenen eksik belgeler arasında yer almıyor.", file.name));
          }
          continue;
        }
        const candidateHash = await computeFileSha256(file, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const matched = candidates.find(([, entry]) => !entry.sha256 || entry.sha256 === candidateHash);
        if (matched) {
          next[matched[0]] = file;
        } else {
          errors.push(t("{0}: Dosya içeriği orijinal manifest özetiyle eşleşmiyor.", file.name));
        }
      }

      setFilesByKey(next);
      if (errors.length) setMismatchError(errors.join(" "));
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError" || controller.signal.aborted) return;
      throw err;
    } finally {
      if (!controller.signal.aborted) setValidating(false);
    }
  }

  async function submitResume() {
    if (!analysis.manifest || !analysis.objective || !workspace.resumeUpload || blocked) return;
    setMismatchError("");
    await workspace.resumeUpload({
      analysisId: analysis.id,
      title: analysis.title,
      business: analysis.business,
      objective: analysis.objective,
      manifest: analysis.manifest,
      filesByKey,
    });
  }

  return (
    <section
      className="surface mt-5 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6"
      aria-labelledby="resume-upload-title"
      data-testid="resume-upload-section"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:text-secondary">
          <Upload className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="resume-upload-title" className="text-lg font-semibold tracking-tight">
            {t("Kesintiye uğrayan yüklemeyi sürdür")}
          </h2>
          <p className="mt-1 text-xs leading-6 text-muted-foreground">
            {t("Sunucuda korunan dosyalar tekrar yüklenmez. Yalnız eksik dosyaları yerel cihazınızdan yeniden seçin.")}
          </p>
        </div>
      </div>

      <ul className="mt-4 divide-y divide-border rounded-2xl border border-border" aria-label={t("Manifest dosyaları")}>
        {entries.map(([key, entry]) => {
          const check = fileChecks[key];
          const onServer = uploadedSet.has(key);
          const selectedLocally = Boolean(filesByKey[key]);
          const stateLabel = uploadedKeys === null
            ? t("Kontrol ediliyor…")
            : check?.state === "unreadable"
              ? t("Okunamıyor · üzerine yazılmadı")
              : check?.state === "legacy-unverified"
                ? t("İçerik özeti yok · yeniden başlatın")
                : onServer
                  ? t("Sunucuda korundu")
                  : selectedLocally
                    ? t("Yüklemeye hazır")
                    : t("Eksik · yeniden seçin");
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                {onServer || selectedLocally ? (
                  <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                ) : (
                  <TriangleAlert className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                )}
                <span className="break-all font-medium text-foreground">
                  <bdi dir="auto">{entry.name}</bdi>
                </span>
                <span className="text-muted-foreground">({formatFileSize(entry.size)})</span>
              </div>
              <span className="text-muted-foreground">{stateLabel}</span>
            </li>
          );
        })}
      </ul>

      {hasLegacyUnverified && (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-100">
          <span>{t("Bu eski yarım yüklemenin içerik özeti bulunmuyor. Güvenli devam etmek için yeni bir analiz başlatın.")}</span>
          <Button asChild size="sm" variant="outline">
            <Link to="/app/new-analysis">{t("Yeni analiz başlat")}</Link>
          </Button>
        </div>
      )}
      {hasUnreadable && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {t("Sunucudaki dosya şu an doğrulanamadı; üzerine yazmadan yeniden deneyin.")}
        </p>
      )}
      {checkError && <p role="alert" className="mt-3 text-xs text-destructive">{t(checkError)}</p>}
      {mismatchError && <p role="alert" className="mt-3 text-xs text-destructive">{mismatchError}</p>}

      {!hasLegacyUnverified && missingEntries.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-4 py-2 text-xs font-medium hover:bg-muted">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{validating ? t("İçerik doğrulanıyor…") : t("Eksik dosyaları seç")}</span>
            <input
              type="file"
              multiple
              disabled={validating || hasUnreadable}
              className="sr-only"
              onChange={event => {
                void handleSelectFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </label>
          <Button
            type="button"
            disabled={!readyToResume || workspace.busy}
            onClick={() => { void submitResume(); }}
          >
            {workspace.busy ? t("Yükleme sürdürülüyor…") : t("Yüklemeyi sürdür")}
          </Button>
          {workspace.busy && (
            <Button type="button" variant="outline" onClick={workspace.cancel}>
              {t("Aktarımı durdur")}
            </Button>
          )}
        </div>
      )}
      {!blocked && uploadedKeys !== null && missingEntries.length === 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={workspace.busy} onClick={() => { void submitResume(); }}>
            {workspace.busy ? t("Belgeler hazırlanıyor…") : t("Hazırlamayı tamamla")}
          </Button>
          {workspace.busy && (
            <Button type="button" variant="outline" onClick={workspace.cancel}>
              {t("Aktarımı durdur")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
