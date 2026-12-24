import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import {
  callerIdentity,
  closedBackendPlan,
  cloudRequest,
  inspectClosedEnvironment,
  inspectWorker,
  inviteBetaFunctions,
  project,
  region,
  revisionScope,
  selectedFunctions,
  siteUrl,
  summarizeRollbackStatus,
  verifyRollbackFunctions,
} from "./closed-backend.mjs";
import { verifyGitStatus } from "./verify-release.mjs";
import { inspectCoordinatedRetention } from "./check-beta-operations.mjs";
import { validateCanonicalLaunchDecision } from "./beta-launch-readiness.mjs";

const shaPattern = /^[a-f0-9]{40}$/;
const expectedRepoSlug = "tarik-taskin/Incagen";
const retentionTargets = ["deleteAnalysis", "cleanupBetaAnalyses"];
const maxFutureClockSkewMs = 5 * 60_000;
const defaultNetlifySiteId = "9a03e44c-44d8-4c0b-8443-91fba5b9abf9";
const usageMessage = "Kullanım: INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy [-- --diagnostic-only | --retention-only [--plan] | --rollback-closed] | [INCAGEN_INVITE_BETA_DEPLOY=1] npm run backend:functions:deploy -- --retention-only --invite-beta [--plan] | [INCAGEN_INVITE_BETA_DEPLOY=1] npm run backend:functions:deploy -- --invite-beta [--plan] [--prior-evidence <dosya> | --launch-decision <dosya> | --evidence <dosya>] [--acceptance-evidence <dosya>] [--ci-evidence <dosya>] [--expected-live-commit <40-karakter-SHA>] | npm run backend:functions:deploy -- --verify-manifest-pair --deploy-record <dosya> [--expected-commit <40-karakter-SHA>] [--expected-site-id <id>]";

// Dağıtım kiplerini ve kanıt bayraklarını kesin ve birbirini dışlayan biçimde ayrıştırır.
export function parseDeployArgs(args) {
  if (args.length === 0) return { mode: "closed" };
  if (args.length === 1 && args[0] === "--diagnostic-only") return { mode: "diagnostic-only" };
  if (args.length === 1 && args[0] === "--rollback-closed") return { mode: "rollback-closed" };
  if (args[0] === "--retention-only") {
    let inviteBeta = false;
    let planOnly = false;
    for (let i = 1; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === "--invite-beta" && !inviteBeta) inviteBeta = true;
      else if (arg === "--plan" && !planOnly) planOnly = true;
      else throw new Error(usageMessage);
    }
    return { mode: "retention-only", inviteBeta, planOnly };
  }
  if (args[0] === "--verify-manifest-pair") {
    let deployRecordPath;
    let expectedCommit;
    let expectedSiteId;
    const takeValue = (index, flag) => {
      const eq = args[index].startsWith(`${flag}=`);
      const value = eq ? args[index].slice(flag.length + 1) : args[index + 1];
      if (!value || (!eq && value.startsWith("--"))) throw new Error(usageMessage);
      return { value, advance: eq ? 0 : 1 };
    };
    for (let i = 1; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === "--deploy-record" || arg.startsWith("--deploy-record=")) {
        if (deployRecordPath) throw new Error(usageMessage);
        const res = takeValue(i, "--deploy-record");
        deployRecordPath = res.value;
        i += res.advance;
      } else if (arg === "--expected-commit" || arg.startsWith("--expected-commit=")) {
        if (expectedCommit !== undefined) throw new Error(usageMessage);
        const res = takeValue(i, "--expected-commit");
        if (!shaPattern.test(res.value)) throw new Error(usageMessage);
        expectedCommit = res.value;
        i += res.advance;
      } else if (arg === "--expected-site-id" || arg.startsWith("--expected-site-id=")) {
        if (expectedSiteId !== undefined) throw new Error(usageMessage);
        const res = takeValue(i, "--expected-site-id");
        expectedSiteId = res.value;
        i += res.advance;
      } else {
        throw new Error(usageMessage);
      }
    }
    if (!deployRecordPath) throw new Error(usageMessage);
    return {
      mode: "verify-manifest-pair",
      deployRecordPath,
      ...(expectedCommit ? { expectedCommit } : {}),
      expectedSiteId: expectedSiteId ?? defaultNetlifySiteId,
    };
  }
  if (args[0] === "--invite-beta") {
    let planOnly = false;
    let priorEvidencePath;
    let launchDecisionPath;
    let acceptanceEvidencePath;
    let ciEvidencePath;
    let expectedLiveCommit;
    const takeValue = (index, flag) => {
      const eq = args[index].startsWith(`${flag}=`);
      const value = eq ? args[index].slice(flag.length + 1) : args[index + 1];
      if (!value || (!eq && value.startsWith("--"))) throw new Error(usageMessage);
      return { value, advance: eq ? 0 : 1 };
    };
    for (let i = 1; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === "--plan") {
        if (planOnly) throw new Error(usageMessage);
        planOnly = true;
      } else if (arg === "--prior-evidence" || arg.startsWith("--prior-evidence=")) {
        if (priorEvidencePath || launchDecisionPath) throw new Error(usageMessage);
        const res = takeValue(i, "--prior-evidence");
        priorEvidencePath = res.value;
        i += res.advance;
      } else if (arg === "--evidence" || arg.startsWith("--evidence=")) {
        if (priorEvidencePath || launchDecisionPath) throw new Error(usageMessage);
        const res = takeValue(i, "--evidence");
        priorEvidencePath = res.value;
        i += res.advance;
      } else if (arg === "--launch-decision" || arg.startsWith("--launch-decision=")) {
        if (priorEvidencePath || launchDecisionPath) throw new Error(usageMessage);
        const res = takeValue(i, "--launch-decision");
        launchDecisionPath = res.value;
        i += res.advance;
      } else if (arg === "--acceptance-evidence" || arg.startsWith("--acceptance-evidence=")) {
        if (acceptanceEvidencePath) throw new Error(usageMessage);
        const res = takeValue(i, "--acceptance-evidence");
        acceptanceEvidencePath = res.value;
        i += res.advance;
      } else if (arg === "--ci-evidence" || arg.startsWith("--ci-evidence=")) {
        if (ciEvidencePath) throw new Error(usageMessage);
        const res = takeValue(i, "--ci-evidence");
        ciEvidencePath = res.value;
        i += res.advance;
      } else if (arg === "--expected-live-commit" || arg.startsWith("--expected-live-commit=")) {
        if (expectedLiveCommit !== undefined) throw new Error(usageMessage);
        const res = takeValue(i, "--expected-live-commit");
        if (!shaPattern.test(res.value)) throw new Error(usageMessage);
        expectedLiveCommit = res.value;
        i += res.advance;
      } else {
        throw new Error(usageMessage);
      }
    }
    return {
      mode: "invite-beta",
      planOnly,
      ...(priorEvidencePath ? { priorEvidencePath, evidencePath: priorEvidencePath } : {}),
      ...(launchDecisionPath ? { launchDecisionPath } : {}),
      ...(acceptanceEvidencePath ? { acceptanceEvidencePath } : {}),
      ...(ciEvidencePath ? { ciEvidencePath } : {}),
      ...(expectedLiveCommit ? { expectedLiveCommit } : {}),
    };
  }
  throw new Error(usageMessage);
}

// Kanıt nesnesindeki zaman damgasının geçerli ve gelecekte olmadığını doğrular.
function assertNonFutureTimestamp(raw, now, label) {
  if (raw === undefined) return;
  const parsed = typeof raw === "string" ? Date.parse(raw) : NaN;
  if (!Number.isFinite(parsed) || parsed > now + maxFutureClockSkewMs) {
    throw new Error(`${label} zaman damgası geçersiz veya gelecekte.`);
  }
}

// Önceki canlı davetli Netlify/beta yayınının proje, site, mod, deploy ve SHA bilgilerini doğrular.
export function validatePriorInviteEvidence(evidence, expectedLiveCommit, { now = Date.now() } = {}) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) {
    throw new Error("Önceki davetli yayın kanıtı geçersiz.");
  }
  const sha = evidence.commit ?? evidence.revision?.commit;
  if (typeof sha !== "string" || !shaPattern.test(sha)) {
    throw new Error("Önceki davetli yayın kanıtında 40 karakterlik SHA eksik.");
  }
  if (expectedLiveCommit && sha !== expectedLiveCommit) {
    throw new Error("Önceki davetli yayın kanıtı mevcut canlı sürüm SHA’sı ile eşleşmiyor.");
  }
  if (evidence.project !== undefined && evidence.project !== project) {
    throw new Error("Önceki davetli yayın kanıtındaki proje kimliği eşleşmiyor.");
  }
  if (evidence.site !== undefined && evidence.site !== siteUrl) {
    throw new Error("Önceki davetli yayın kanıtındaki site adresi eşleşmiyor.");
  }
  const deployId = typeof evidence.deployId === "string" ? evidence.deployId.trim() : "";
  // 051: Tek karakterli tekrar veya sahte hex dizgileri reddedilir.
  if (evidence.beta !== "invite-only" || !/^[a-f0-9]{8,24}$/.test(deployId) || /^(.)\1+$/.test(deployId)) {
    throw new Error("Önceki davetli yayın kanıtı invite-only modu ve geçerli hex deployId içermelidir.");
  }
  assertNonFutureTimestamp(evidence.verifiedAt ?? evidence.observedAt, now, "Önceki davetli yayın kanıtı");
  return {
    kind: "prior-invite-release",
    commit: sha,
    deployId,
    site: evidence.site ?? siteUrl,
    project: evidence.project ?? project,
  };
}

// Resmî beta açılış kararını kanonik doğrulayıcı ile doğrular; geçmiş karar yeni aday SHA'sına kopyalanamaz.
export function validateLaunchDecisionEvidence(evidence, candidateCommit, { expectedAcceptanceSha256, now = Date.now() } = {}) {
  return validateCanonicalLaunchDecision(evidence, {
    expectedCommit: candidateCommit,
    expectedAcceptanceSha256,
    now,
    allowPending: false,
  });
}

// Önceki davetli yayın kanıtı ile açık ürün açılış kararını ayrı doğrular (tekil yardımcı giriş noktası).
export function validateInviteReleaseEvidence(evidence, expectedCommit, opts = {}) {
  if (evidence && typeof evidence === "object" && !Array.isArray(evidence) && evidence.beta === "invite-only") {
    return validatePriorInviteEvidence(evidence, opts.expectedLiveCommit, opts);
  }
  return validateLaunchDecisionEvidence(evidence, expectedCommit, opts);
}

// GitHub koşusunun tarik-taskin/Incagen deposuna ait olduğunu url veya repository alanından doğrular.
function isExpectedRepository(run) {
  const repoValue = typeof run.repository === "string"
    ? run.repository
    : typeof run.repository?.nameWithOwner === "string"
      ? run.repository.nameWithOwner
      : null;
  if (repoValue !== null && repoValue !== expectedRepoSlug) return false;
  if (typeof run.url === "string" && !run.url.startsWith(`https://github.com/${expectedRepoSlug}/actions/runs/`)) {
    return false;
  }
  return repoValue === expectedRepoSlug || (typeof run.url === "string" && run.url.startsWith(`https://github.com/${expectedRepoSlug}/actions/runs/`));
}

// Aday SHA için main dalındaki Quality işinin tamamlanmış ve başarılı olduğunu doğrular; depo/dal/SHA/sonuç kontrolü zorunludur.
export function validateQualityRunEvidence(runOrList, candidateCommit) {
  const candidates = Array.isArray(runOrList) ? runOrList : runOrList ? [runOrList] : [];
  if (candidates.length === 0) {
    throw new Error("Aday SHA için GitHub Quality koşusu bulunamadı.");
  }
  const matching = candidates.filter(run =>
    run && typeof run === "object"
    && (run.workflowName ?? run.name) === "Quality"
    && run.headBranch === "main"
    && (run.headSha ?? run.commit) === candidateCommit);
  if (matching.length === 0) {
    throw new Error("GitHub Quality kaydı main dalı ve güncel aday SHA’sı ile eşleşmiyor.");
  }
  const repoMatched = matching.filter(isExpectedRepository);
  if (repoMatched.length === 0) {
    throw new Error(`GitHub Quality kaydı ${expectedRepoSlug} deposuna ait değil.`);
  }
  const sorted = [...repoMatched].sort((a, b) => {
    const idA = Number(a.databaseId ?? 0);
    const idB = Number(b.databaseId ?? 0);
    if (idA !== idB) return idB - idA;
    const tA = typeof a.createdAt === "string" ? Date.parse(a.createdAt) : 0;
    const tB = typeof b.createdAt === "string" ? Date.parse(b.createdAt) : 0;
    return tB - tA;
  });
  const latest = sorted[0];
  if (latest.status === "completed" && latest.conclusion === "success") {
    return {
      status: "verified",
      repository: expectedRepoSlug,
      workflowName: "Quality",
      branch: "main",
      commit: candidateCommit,
      runId: latest.databaseId ?? null,
      url: latest.url ?? null,
    };
  }
  if (latest.status !== "completed") {
    throw new Error(`Aday SHA’nın en güncel GitHub Quality koşusu henüz tamamlanmadı (status: ${latest.status ?? "unknown"}).`);
  }
  throw new Error(`Aday SHA’nın en güncel GitHub Quality koşusu başarılı değil (conclusion: ${latest.conclusion ?? "unknown"}).`);
}

// GitHub Quality koşusunu salt okunur planda --ci-evidence ile, gerçek mutasyonda resmî gh erişimiyle doğrular.
export function checkGitHubQuality(candidateCommit, deps = {}) {
  if (deps.checkQuality) {
    return deps.checkQuality(candidateCommit);
  }
  try {
    const execFn = deps.runExec ?? execFileSync;
    if (deps.ciEvidencePath) {
      const readRaw = deps.readEvidenceFile ?? (path => readFileSync(path, "utf8"));
      const parsed = JSON.parse(readRaw(deps.ciEvidencePath));
      const localVerified = validateQualityRunEvidence(parsed, candidateCommit);
      if (deps.planOnly) {
        return { ...localVerified, source: "ci-evidence-file" };
      }
      if (!localVerified.runId) {
        throw new Error("GitHub Quality yerel kanıtında mutasyon doğrulaması için runId eksik.");
      }
      const rawRun = execFn("gh", [
        "run", "view", String(localVerified.runId),
        "--repo", expectedRepoSlug,
        "--json", "workflowName,headBranch,headSha,status,conclusion,databaseId,url",
      ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15_000 });
      const liveVerified = validateQualityRunEvidence(JSON.parse(rawRun), candidateCommit);
      return { ...liveVerified, source: "gh-reverified" };
    }
    const raw = execFn("gh", [
      "run", "list",
      "--repo", expectedRepoSlug,
      "--workflow", "Quality",
      "--branch", "main",
      "--commit", candidateCommit,
      "--limit", "10",
      "--json", "workflowName,headBranch,headSha,status,conclusion,databaseId,url",
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15_000 });
    return { ...validateQualityRunEvidence(JSON.parse(raw), candidateCommit), source: "gh-run-list" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub Quality sonucu okunamadı.";
    if (message.includes("GitHub Quality") || message.includes("Quality")) {
      return { status: "failed", reason: message };
    }
    return { status: "unreadable", reason: "GitHub Quality sonucu okunamadı; mutasyon başlatılmadı." };
  }
}

// Ortak .env dosyasının üretim ortamını gölgelemesini veya çelişkili env anahtarlarını önler.
function assertCleanSharedEnv(root, deps, readEnv) {
  const sharedPath = join(root, "functions", ".env");
  if ((deps.hasSharedEnv ?? existsSync)(sharedPath)) {
    const shared = parseEnv(readEnv(sharedPath));
    if (["GEMINI_API_KEY", "OPENAI_API_KEY", "INCAGEN_NARRATIVE_PROVIDER", "INCAGEN_TABULAR_ANALYSIS_ENABLED", "INCAGEN_PYTHON_WORKER_URL", "INCAGEN_BACKEND_RELEASE_SHA"].some(key => Object.hasOwn(shared, key))) {
      throw new Error("Ortak Functions ortamı üretim kontrolünü gölgeliyor.");
    }
  }
}

// Okunabilirlik hatası ile gerçek HTTP 404 eksikliği birbirinden ayrılır.
function isHttpNotFound(error) {
  return /^Google Cloud isteği reddedildi \(HTTP 404\)\.$/.test(error?.message ?? "");
}

// Yalnız açık geri kapatma geçişinde analiz uçlarını (ve okunabiliyorsa createAnalysis'i) ile worker'ı denetler.
async function inspectRollbackPreflight(root, deps) {
  const { commit } = (deps.verifyGit ?? verifyGitStatus)({ cwd: root });
  const functionsDir = join(root, "functions");
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const { workerOrigin } = inspectClosedEnvironment(readEnv(join(functionsDir, `.env.${project}`)), { inviteBeta: false });
  assertCleanSharedEnv(root, deps, readEnv);
  const request = deps.request ?? cloudRequest(root);
  const [worker, baseRecords, createProbe] = await Promise.all([
    inspectWorker(request),
    Promise.all(selectedFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
    request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/createAnalysis`)
      .then(record => ({ status: "ok", record }))
      .catch(error => {
        if (isHttpNotFound(error)) return { status: "missing", record: null };
        throw new Error("createAnalysis okunamadı; geri kapatma kapsamı daraltılamaz.");
      }),
  ]);
  if (worker.report.uri?.replace(/\/$/, "") !== workerOrigin) {
    throw new Error("Canlı worker adresi kapalı ortamla eşleşmiyor.");
  }
  const createRecord = createProbe.record;
  const includeCreate = Boolean(createRecord)
    && createRecord?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "true";
  const targetFunctions = includeCreate ? inviteBetaFunctions : selectedFunctions;
  const records = includeCreate ? [createRecord, ...baseRecords] : baseRecords;
  const functions = verifyRollbackFunctions(records, workerOrigin, targetFunctions);
  const previousRevisions = Object.fromEntries(functions.map(fn => [fn.name, fn.revision]));
  return {
    commit,
    project,
    region,
    workerOrigin,
    targetFunctions,
    worker: { revision: worker.report.revision, digest: worker.report.digest },
    functions,
    previousRevisions,
  };
}

// Worker origin'ini .env.<project> içinden kapalı/açık bayrak fark etmeksizin güvenle okur.
function readWorkerOrigin(root, deps, readEnv) {
  const envText = readEnv(join(root, "functions", `.env.${project}`));
  try {
    return inspectClosedEnvironment(envText, { inviteBeta: false }).workerOrigin;
  } catch {
    return inspectClosedEnvironment(envText, { inviteBeta: true }).workerOrigin;
  }
}

// 052-058: Üretim manifesti ile değişmez dağıtım manifestini ve gerçek Netlify dağıtım kaydını karşılaştırır.
export function validateLiveManifestPair({
  prodManifest,
  deployManifest,
  prodRawText,
  deployRawText,
  deployRecord,
  expectedSiteId,
  expectedDeployId,
  expectedCommit,
  expectedMode = "cloud-preview",
  diagnosticEnabled = false,
  endpointStates = [],
  expectedEndpoints,
  expectedEndpointEnabled,
}) {
  if (!deployRecord || typeof deployRecord !== "object") {
    throw new Error("Gerçek Netlify dağıtım kaydı eksik.");
  }
  const siteId = deployRecord.site_id ?? deployRecord.siteId;
  const deployId = deployRecord.id ?? deployRecord.deployId;
  if (!siteId || (expectedSiteId && siteId !== expectedSiteId)) {
    throw new Error("Netlify site kimliği dağıtım kaydıyla eşleşmiyor.");
  }
  if (typeof deployId !== "string" || !/^[a-f0-9]{8,24}$/.test(deployId) || /^(.)\1+$/.test(deployId)) {
    throw new Error("Netlify dağıtım kimliği geçersiz.");
  }
  if (expectedDeployId && deployId !== expectedDeployId) {
    throw new Error("Netlify dağıtım kimliği beklenen yayınla eşleşmiyor.");
  }
  // 053: Taslak dağıtım üretim kanıtı olarak kabul edilmez.
  if (deployRecord.context !== "production") {
    throw new Error("Yalnız production bağlamındaki dağıtım kabul edilir.");
  }
  const expectedDeployUrl = `https://${deployId}--incagen.netlify.app`;
  const declaredDeployUrl = deployRecord.deploy_ssl_url ?? deployRecord.deploy_url;
  if (declaredDeployUrl !== undefined && declaredDeployUrl !== null) {
    if (typeof declaredDeployUrl !== "string" || declaredDeployUrl.replace(/\/$/, "") !== expectedDeployUrl) {
      throw new Error("Netlify dağıtım URL’si beklenen değişmez dağıtım adresiyle eşleşmiyor.");
    }
  }
  if (!prodManifest || !deployManifest) {
    throw new Error("Üretim veya değişmez dağıtım manifesti eksik.");
  }
  const countManifestFiles = (manifest, label) => {
    const files = manifest?.files;
    if (Array.isArray(files)) {
      if (files.length === 0) throw new Error(`Manifest (${label}) dosya listesi boş.`);
      return files.length;
    }
    if (files && typeof files === "object") {
      const keys = Object.keys(files);
      if (keys.length === 0) throw new Error(`Manifest (${label}) dosya sözlüğü boş.`);
      return keys.length;
    }
    throw new Error(`Manifest (${label}) dosya listesi veya sözlüğü eksik.`);
  };
  let fileCount = 0;
  for (const [label, manifest] of [["üretim", prodManifest], ["değişmez", deployManifest]]) {
    if (typeof manifest?.revision?.dirty !== "boolean" || manifest.revision.dirty === true) {
      throw new Error(`Manifest (${label}) dirty alanı eksik veya kirli ağaç bildiriyor.`);
    }
    if (manifest?.mode !== expectedMode) {
      throw new Error(`Manifest (${label}) kipi beklenenden farklı.`);
    }
    if (expectedCommit && manifest?.revision?.commit !== expectedCommit) {
      throw new Error(`Manifest (${label}) commit SHA değeri eşleşmiyor.`);
    }
    const count = countManifestFiles(manifest, label);
    if (label === "üretim") fileCount = count;
  }
  if (typeof prodRawText === "string" && typeof deployRawText === "string") {
    if (!Buffer.from(prodRawText, "utf8").equals(Buffer.from(deployRawText, "utf8"))) {
      throw new Error("Üretim ve değişmez dağıtım manifest ham baytları eşleşmiyor.");
    }
  } else if (JSON.stringify(prodManifest) !== JSON.stringify(deployManifest)) {
    throw new Error("Üretim ve değişmez dağıtım manifest baytları eşleşmiyor.");
  }
  if (diagnosticEnabled === true) {
    throw new Error("Teşhis ucu (checkGemini) açıkken dağıtım doğrulanamaz.");
  }
  if (Array.isArray(expectedEndpoints) && expectedEndpoints.length > 0) {
    const expectedSet = new Set(expectedEndpoints);
    const seen = new Set();
    for (const item of endpointStates) {
      if (!item?.name || seen.has(item.name) || !expectedSet.has(item.name)) {
        throw new Error("Doğrulanan uç kümesi beklenen davetli uç listesiyle eşleşmiyor.");
      }
      seen.add(item.name);
    }
    if (seen.size !== expectedSet.size) {
      throw new Error("Doğrulanan uç kümesi eksik; tüm beklenen uçlar gereklidir.");
    }
    for (const item of endpointStates) {
      if (typeof expectedEndpointEnabled === "boolean" && Boolean(item.enabled) !== expectedEndpointEnabled) {
        throw new Error(`Uç (${item.name}) beklenen kipte değil.`);
      }
    }
  }
  const modes = new Set(endpointStates.map(item => Boolean(item.enabled)));
  if (modes.size > 1) {
    throw new Error("Davetli analiz uçları arasında kip sapması tespit edildi.");
  }
  return {
    verified: true,
    siteId,
    deployId,
    commit: prodManifest.revision.commit,
    mode: prodManifest.mode,
    fileCount,
  };
}

// Gerçek Netlify dağıtım kaydını salt okunur API üzerinden doğrular; yerel fallback üretmez.
async function defaultFetchDeployRecord(deployId, { env, siteId = defaultNetlifySiteId } = {}) {
  const token = env?.NETLIFY_AUTH_TOKEN?.trim();
  if (!token) {
    throw new Error("Gerçek Netlify dağıtım kaydı okunamadı: NETLIFY_AUTH_TOKEN eksik; mutasyon başlatılmadı.");
  }
  const response = await fetch(`https://api.netlify.com/api/v1/sites/${siteId}/deploys/${deployId}`, {
    headers: { authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Gerçek Netlify dağıtım kaydı okunamadı (HTTP ${response.status}); mutasyon başlatılmadı.`);
  }
  return response.json();
}

// Canlı Netlify manifestini ham bayt metniyle birlikte salt okunur okur.
async function defaultFetchManifestRawByUrl(baseUrl) {
  const normalized = baseUrl.replace(/\/$/, "");
  const response = await fetch(`${normalized}/release-manifest.json`, { redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    throw new Error(`Canlı Netlify manifesti okunamadı (HTTP ${response.status}).`);
  }
  const rawText = await response.text();
  return { rawText, manifest: JSON.parse(rawText) };
}

async function defaultFetchManifestByUrl(baseUrl) {
  return (await defaultFetchManifestRawByUrl(baseUrl)).manifest;
}

async function defaultFetchLiveManifest() {
  return defaultFetchManifestByUrl(siteUrl);
}

// Davetli üretim yolu için salt okunur ön kontrol, tutarlı canlı baseline ve Netlify manifest doğrulaması üretir.
export async function inspectInviteBetaPreflight(root, deps = {}) {
  const { commit } = (deps.verifyGit ?? verifyGitStatus)({ cwd: root });
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const workerOrigin = readWorkerOrigin(root, deps, readEnv);
  assertCleanSharedEnv(root, deps, readEnv);
  const request = deps.request ?? cloudRequest(root);
  const readManifest = deps.fetchLiveManifest ?? defaultFetchLiveManifest;
  const [worker, records, diagnosticProbe, manifestProbe] = await Promise.all([
    inspectWorker(request),
    Promise.all(inviteBetaFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
    request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`)
      .then(record => ({ status: "verified", record }))
      .catch(error => ({ status: isHttpNotFound(error) ? "missing" : "unreadable", record: null })),
    Promise.resolve()
      .then(() => readManifest())
      .then(manifest => {
        const manifestCommit = manifest?.revision?.commit;
        if (typeof manifestCommit !== "string" || !shaPattern.test(manifestCommit)) {
          return { status: "unreadable", commit: null, error: "Canlı Netlify manifestinde 40 karakterlik SHA eksik." };
        }
        // 046: dirty ve iki bayrak açıkça boolean olmalıdır; eksik false örtülü kabul edilmez.
        if (
          typeof manifest?.revision?.dirty !== "boolean"
          || typeof manifest?.flags?.tabularAnalysisEnabled !== "boolean"
          || typeof manifest?.flags?.authOnlyPreview !== "boolean"
        ) {
          return { status: "unreadable", commit: manifestCommit, error: "Canlı Netlify manifestinde dirty veya bayrak boolean alanları eksik." };
        }
        return {
          status: "verified",
          commit: manifestCommit,
          dirty: manifest.revision.dirty,
          mode: manifest?.mode ?? null,
          tabularAnalysisEnabled: manifest.flags.tabularAnalysisEnabled,
          authOnlyPreview: manifest.flags.authOnlyPreview,
        };
      })
      .catch(error => ({
        status: "unreadable",
        commit: null,
        error: error instanceof Error ? error.message : "Canlı Netlify manifesti okunamadı.",
      })),
  ]);
  if (worker.report.uri?.replace(/\/$/, "") !== workerOrigin) {
    throw new Error("Canlı worker adresi üretim ortamıyla eşleşmiyor.");
  }
  const functions = verifyRollbackFunctions(records, workerOrigin, inviteBetaFunctions);
  const previousRevisions = Object.fromEntries(functions.map(fn => [fn.name, fn.revision]));
  const distinctLiveCommits = [...new Set(functions.map(fn => fn.releaseCommit).filter(Boolean))];
  const missingCommitEndpoints = functions.filter(fn => !fn.releaseCommit).map(fn => fn.name);
  const baselineConsistent = distinctLiveCommits.length === 1 && missingCommitEndpoints.length === 0;
  const liveReleaseCommit = baselineConsistent ? distinctLiveCommits[0] : null;
  const referenceCommit = liveReleaseCommit ?? manifestProbe.commit ?? distinctLiveCommits[0] ?? null;
  const endpointCommitDrift = functions
    .filter(fn => !fn.releaseCommit || (referenceCommit && fn.releaseCommit !== referenceCommit))
    .map(fn => ({ name: fn.name, releaseCommit: fn.releaseCommit, analysisEnabled: fn.analysisEnabled, revision: fn.revision }));
  return {
    mode: "invite-beta",
    commit,
    project,
    region,
    site: siteUrl,
    workerOrigin,
    targets: inviteBetaFunctions,
    worker: { revision: worker.report.revision, digest: worker.report.digest },
    functions,
    previousRevisions,
    liveReleaseCommit,
    baselineConsistent,
    distinctLiveCommits,
    missingCommitEndpoints,
    endpointCommitDrift,
    liveManifest: manifestProbe,
    diagnosticStatus: diagnosticProbe.status,
    diagnosticRevisionBefore: diagnosticProbe.record?.serviceConfig?.revision ?? null,
    diagnosticEnabledBefore: diagnosticProbe.record?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED ?? null,
  };
}

// Davetli modda yalnız deleteAnalysis ve cleanupBetaAnalyses saklama uçlarını salt okunur planlar.
async function inspectInviteRetentionPreflight(root, deps) {
  const { commit } = (deps.verifyGit ?? verifyGitStatus)({ cwd: root });
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const workerOrigin = readWorkerOrigin(root, deps, readEnv);
  assertCleanSharedEnv(root, deps, readEnv);
  const request = deps.request ?? cloudRequest(root);
  const [worker, openRecords, currentRetention] = await Promise.all([
    inspectWorker(request),
    Promise.all(inviteBetaFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
    Promise.all(retentionTargets.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
  ]);
  if (worker.report.uri?.replace(/\/$/, "") !== workerOrigin) {
    throw new Error("Canlı worker adresi üretim ortamıyla eşleşmiyor.");
  }
  const openFunctions = verifyRollbackFunctions(openRecords, workerOrigin, inviteBetaFunctions);
  if (openFunctions.some(fn => fn.analysisEnabled !== true)) {
    throw new Error("Davetli saklama bakımı için tüm analiz uçları ve createAnalysis açık (invite-beta) modda olmalıdır.");
  }
  const createBefore = openFunctions.find(fn => fn.name === "createAnalysis");
  if (!createBefore?.releaseCommit) {
    throw new Error("createAnalysis yayın SHA’sı okunamadı.");
  }
  const retentionBefore = verifyRollbackFunctions(currentRetention, workerOrigin, retentionTargets);
  return {
    mode: "retention-only",
    inviteBeta: true,
    commit,
    project,
    region,
    workerOrigin,
    targets: retentionTargets,
    worker: { revision: worker.report.revision, digest: worker.report.digest },
    createAnalysisBefore: createBefore,
    openFunctionsBefore: openFunctions,
    retentionBefore,
  };
}

// Geçici temiz Git arşivinden yalnız belirtilen Firebase Functions hedeflerini derleyip dağıtır.
async function executeArchiveFunctionsDeploy(root, commit, only, targetEnvContent, runExec, prepareAndDeploy, prefix) {
  const work = mkdtempSync(join(tmpdir(), prefix));
  try {
    if (prepareAndDeploy) {
      await prepareAndDeploy({ work, commit, project, only, targetEnvContent, targets: only.split(",").map(s => s.replace(/^functions:/, "")) });
      return;
    }
    const archive = runExec("git", ["archive", "--format=tar", commit, "--", "firebase.json", "functions", "firestore.rules", "firestore.indexes.json", "storage.rules"], {
      cwd: root, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024,
    });
    runExec("tar", ["-x", "-C", work], { input: archive, stdio: ["pipe", "ignore", "ignore"] });
    writeFileSync(join(work, "functions", `.env.${project}`), targetEnvContent, { flag: "wx", mode: 0o600 });
    runExec("npm", ["--prefix", "functions", "ci", "--no-audit", "--no-fund"], { cwd: work, stdio: "inherit" });
    runExec("npm", ["--prefix", "functions", "run", "build"], { cwd: work, stdio: "inherit" });
    runExec(process.execPath, [resolve(root, "node_modules/firebase-tools/lib/bin/firebase.js"), "deploy", "--project", project, "--only", only, "--non-interactive"], {
      cwd: work, stdio: "inherit",
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Ham bayt manifest okuyucusunu çözer; özel okuyucu verilmezse gerçek HTTPS okuyucuyu zorunlu kullanır.
function resolveManifestRawFetcher(deps) {
  if (deps.fetchManifestRawByUrl) return deps.fetchManifestRawByUrl;
  if (deps.fetchManifestByUrl) {
    return async url => {
      const manifest = await deps.fetchManifestByUrl(url);
      return { rawText: undefined, manifest };
    };
  }
  return defaultFetchManifestRawByUrl;
}

// Temiz revizyondaki Functions kaynaklarını ve güvenli kapalı/davetli yayın ortamını hazırlar; kanıt ve kalite kapılarını uygular.
export async function deployClosedFunctions(args, deps = {}) {
  const parsedArgs = parseDeployArgs(args);
  const { mode } = parsedArgs;
  const env = deps.env ?? process.env;
  const root = deps.root ?? process.cwd();
  const request = deps.request ?? cloudRequest(root);
  const runExec = deps.runExec ?? execFileSync;
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const readEvidence = deps.readEvidenceFile ?? (path => readFileSync(resolve(root, path), "utf8"));
  const planDeps = {
    request,
    verifyGit: deps.verifyGit,
    readEnvFile: deps.readEnvFile,
    hasSharedEnv: deps.hasSharedEnv,
    fetchLiveManifest: deps.fetchLiveManifest,
  };

  if (mode === "verify-manifest-pair") {
    const deployRecord = JSON.parse(readEvidence(parsedArgs.deployRecordPath));
    const deployId = deployRecord?.id ?? deployRecord?.deployId;
    const rawDeployUrl = deployRecord?.deploy_ssl_url ?? deployRecord?.deploy_url ?? (typeof deployId === "string" ? `https://${deployId}--incagen.netlify.app` : null);
    if (!rawDeployUrl || !rawDeployUrl.startsWith("https://")) {
      throw new Error("Değişmez dağıtım manifest URL’si geçersiz veya eksik.");
    }
    const fetchManifestRawByUrl = resolveManifestRawFetcher(deps);
    const [prodEntry, deployEntry, diagnosticRecord, endpointRecords] = await Promise.all([
      fetchManifestRawByUrl(siteUrl),
      fetchManifestRawByUrl(rawDeployUrl),
      request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`),
      Promise.all(inviteBetaFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
    ]);
    const diagnosticEnabled = diagnosticRecord?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "true";
    const endpointStates = endpointRecords.map((record, index) => ({
      name: inviteBetaFunctions[index],
      enabled: record?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "true",
    }));
    return validateLiveManifestPair({
      prodManifest: prodEntry.manifest,
      deployManifest: deployEntry.manifest,
      prodRawText: prodEntry.rawText,
      deployRawText: deployEntry.rawText,
      deployRecord,
      expectedSiteId: parsedArgs.expectedSiteId,
      expectedCommit: parsedArgs.expectedCommit,
      diagnosticEnabled,
      endpointStates,
      expectedEndpoints: inviteBetaFunctions,
      expectedEndpointEnabled: true,
    });
  }

  if (mode === "invite-beta") {
    const plan = await inspectInviteBetaPreflight(root, planDeps);
    const missingGates = [];
    let verifiedEvidence = null;
    let evidenceError = null;
    let expectedAcceptanceSha256;
    const expectedLive = parsedArgs.expectedLiveCommit ?? plan.liveReleaseCommit ?? undefined;

    if (parsedArgs.launchDecisionPath && !parsedArgs.acceptanceEvidencePath) {
      evidenceError = "İlk açılış mutasyonunda tam kabul kanıtı (--acceptance-evidence) zorunludur.";
      missingGates.push("release-evidence");
    } else if (parsedArgs.acceptanceEvidencePath) {
      try {
        const acceptanceRaw = readEvidence(parsedArgs.acceptanceEvidencePath);
        const acceptanceParsed = JSON.parse(acceptanceRaw);
        if (acceptanceParsed?.gitCommit !== plan.commit) {
          throw new Error("Tam kabul kanıtındaki SHA güncel aday ile eşleşmiyor.");
        }
        expectedAcceptanceSha256 = createHash("sha256").update(acceptanceRaw, "utf8").digest("hex");
      } catch (err) {
        evidenceError = err.message;
        missingGates.push("release-evidence");
      }
    }

    if (!evidenceError && (parsedArgs.priorEvidencePath || parsedArgs.launchDecisionPath)) {
      try {
        if (parsedArgs.priorEvidencePath) {
          const raw = readEvidence(parsedArgs.priorEvidencePath);
          verifiedEvidence = validatePriorInviteEvidence(JSON.parse(raw), expectedLive, { now: deps.now });
        } else {
          const raw = readEvidence(parsedArgs.launchDecisionPath);
          verifiedEvidence = validateLaunchDecisionEvidence(JSON.parse(raw), plan.commit, {
            expectedAcceptanceSha256,
            now: deps.now,
          });
        }
      } catch (err) {
        evidenceError = err.message;
        missingGates.push("release-evidence");
      }
    } else if (!evidenceError) {
      missingGates.push("release-evidence");
    }

    const qualityGate = checkGitHubQuality(plan.commit, {
      checkQuality: deps.checkQuality,
      ciEvidencePath: parsedArgs.ciEvidencePath ? resolve(root, parsedArgs.ciEvidencePath) : undefined,
      readEvidenceFile: path => readEvidence(path),
      runExec,
      planOnly: parsedArgs.planOnly,
    });
    if (!plan.baselineConsistent) missingGates.push("inconsistent-live-baseline");
    if (plan.liveManifest.status !== "verified") {
      missingGates.push("live-manifest-unreadable");
    } else if (
      (plan.liveReleaseCommit && plan.liveManifest.commit !== plan.liveReleaseCommit)
      || plan.liveManifest.dirty
      || (parsedArgs.priorEvidencePath && !plan.liveManifest.tabularAnalysisEnabled)
    ) {
      missingGates.push("live-manifest-mismatch");
    }
    if (verifiedEvidence?.kind === "prior-invite-release" && plan.liveManifest.status === "verified" && verifiedEvidence.commit !== plan.liveManifest.commit) {
      if (!missingGates.includes("live-manifest-mismatch")) missingGates.push("live-manifest-mismatch");
      evidenceError = evidenceError ?? "Önceki davetli yayın kanıtı canlı Netlify manifest SHA’sı ile eşleşmiyor.";
    }
    if (qualityGate.status !== "verified") missingGates.push("github-quality");
    if (plan.diagnosticStatus !== "verified") missingGates.push("diagnostic-checkgemini");
    if (parsedArgs.expectedLiveCommit && plan.liveReleaseCommit !== parsedArgs.expectedLiveCommit) {
      missingGates.push("expected-live-commit-mismatch");
    }

    if (parsedArgs.planOnly) {
      return {
        ...plan,
        planOnly: true,
        analysisEnabled: true,
        readyToDeploy: missingGates.length === 0,
        missingGates,
        ...(evidenceError ? { evidenceError } : {}),
        evidence: verifiedEvidence,
        qualityGate,
      };
    }

    assert.equal(env.INCAGEN_INVITE_BETA_DEPLOY, "1", "Davetli beta Functions dağıtımı açık onay gerektirir (INCAGEN_INVITE_BETA_DEPLOY=1).");
    if (missingGates.length > 0) {
      const driftNames = plan.endpointCommitDrift.map(item => `${item.name}(${item.releaseCommit ?? "eksik"})`).join(", ");
      const reasons = [
        evidenceError ?? (!verifiedEvidence ? "Davetli yayın için önceki yayın kanıtı (--prior-evidence) veya açılış kararı (--launch-decision) zorunludur." : null),
        !plan.baselineConsistent ? `Canlı beş Function tutarlı baseline oluşturmuyor (${driftNames}); rutin mutasyon engellendi, --rollback-closed veya hedefli toparlanma kullanın.` : null,
        plan.liveManifest.status !== "verified" ? (plan.liveManifest.error ?? "Canlı Netlify manifesti okunamadı.") : null,
        missingGates.includes("live-manifest-mismatch") && !evidenceError ? "Canlı Netlify manifesti ile Functions baseline veya bayrak durumu eşleşmiyor." : null,
        qualityGate.status !== "verified" ? qualityGate.reason : null,
        plan.diagnosticStatus !== "verified" ? `checkGemini ön kontrolü doğrulanamadı (${plan.diagnosticStatus}).` : null,
        parsedArgs.expectedLiveCommit && plan.liveReleaseCommit !== parsedArgs.expectedLiveCommit
          ? "Canlı sürüm beklentisiyle çakışma algılandı; operatör planı eskimiş."
          : null,
      ].filter(Boolean);
      throw new Error(reasons.join(" "));
    }

    // Plan ile mutasyon arasında eşzamanlı bir canlı değişiklik (SHA, bayrak, mod, worker veya revizyon) oluşmadığını doğrular.
    const preDeploySnapshot = await inspectInviteBetaPreflight(root, planDeps);
    if (
      preDeploySnapshot.commit !== plan.commit
      || preDeploySnapshot.worker.digest !== plan.worker.digest
      || preDeploySnapshot.liveReleaseCommit !== plan.liveReleaseCommit
      || preDeploySnapshot.liveManifest?.commit !== plan.liveManifest?.commit
      || preDeploySnapshot.liveManifest?.dirty !== plan.liveManifest?.dirty
      || preDeploySnapshot.liveManifest?.mode !== plan.liveManifest?.mode
      || preDeploySnapshot.liveManifest?.tabularAnalysisEnabled !== plan.liveManifest?.tabularAnalysisEnabled
      || preDeploySnapshot.liveManifest?.authOnlyPreview !== plan.liveManifest?.authOnlyPreview
      || preDeploySnapshot.diagnosticRevisionBefore !== plan.diagnosticRevisionBefore
      || preDeploySnapshot.diagnosticEnabledBefore !== plan.diagnosticEnabledBefore
      || JSON.stringify(preDeploySnapshot.previousRevisions) !== JSON.stringify(plan.previousRevisions)
    ) {
      throw new Error("Plan ile mutasyon arasında eşzamanlı canlı yayın değişikliği algılandı; yeni plan ile yeniden doğrulayın.");
    }
    // 0040/031-040: Mutasyon öncesi Quality CI sonucu yeniden doğrulanır; değiştiyse sıfır mutasyonla durur.
    const recheckedQuality = checkGitHubQuality(preDeploySnapshot.commit, {
      checkQuality: deps.checkQuality,
      ciEvidencePath: parsedArgs.ciEvidencePath ? resolve(root, parsedArgs.ciEvidencePath) : undefined,
      readEvidenceFile: path => readEvidence(path),
      runExec,
      planOnly: false,
    });
    if (recheckedQuality.status !== "verified") {
      throw new Error(recheckedQuality.reason ?? "Mutasyon öncesi GitHub Quality sonucu doğrulanamadı.");
    }
    // 0040/031-040: Önceki davetli yayın deployId biliniyorsa gerçek Netlify kaydı ve ham bayt manifest çifti zorunlu doğrulanır (yerel fallback yok).
    if (verifiedEvidence?.kind === "prior-invite-release" && verifiedEvidence.deployId) {
      const fetchManifestRawByUrl = resolveManifestRawFetcher(deps);
      const fetchDeployRecord = deps.fetchDeployRecord ?? (id => defaultFetchDeployRecord(id, { env, siteId: defaultNetlifySiteId }));
      const deployRecord = await fetchDeployRecord(verifiedEvidence.deployId);
      const deployUrl = deployRecord?.deploy_ssl_url
        ?? deployRecord?.deploy_url
        ?? `https://${verifiedEvidence.deployId}--incagen.netlify.app`;
      const [prodEntry, deployEntry] = await Promise.all([
        fetchManifestRawByUrl(siteUrl),
        fetchManifestRawByUrl(deployUrl),
      ]);
      const endpointStates = (preDeploySnapshot.functions ?? []).map(fn => ({
        name: fn.name,
        enabled: fn.analysisEnabled === true,
      }));
      validateLiveManifestPair({
        prodManifest: prodEntry.manifest,
        deployManifest: deployEntry.manifest,
        prodRawText: prodEntry.rawText,
        deployRawText: deployEntry.rawText,
        deployRecord,
        expectedSiteId: defaultNetlifySiteId,
        expectedDeployId: verifiedEvidence.deployId,
        expectedCommit: verifiedEvidence.commit,
        diagnosticEnabled: preDeploySnapshot.diagnosticEnabledBefore === true,
        endpointStates,
        expectedEndpoints: inviteBetaFunctions,
        expectedEndpointEnabled: true,
      });
    }

    const targets = inviteBetaFunctions;
    assert.deepEqual(targets, ["createAnalysis", "prepareAnalysis", "startAnalysis", "getAnalysisTables", "getAnalysisResult"]);
    const rawProvider = env.INCAGEN_NARRATIVE_PROVIDER?.trim();
    if (rawProvider && rawProvider !== "openai" && rawProvider !== "gemini") {
      throw new Error("Geçersiz INCAGEN_NARRATIVE_PROVIDER değeri (openai veya gemini olmalıdır).");
    }
    const narrativeProvider = rawProvider === "gemini" ? "gemini" : "openai";
    const only = targets.map(name => `functions:${name}`).join(",");
    const targetEnvContent = `INCAGEN_TABULAR_ANALYSIS_ENABLED=true\nINCAGEN_PYTHON_WORKER_URL=${plan.workerOrigin}\nINCAGEN_BACKEND_RELEASE_SHA=${plan.commit}\nINCAGEN_NARRATIVE_PROVIDER=${narrativeProvider}\n`;

    let deployError;
    try {
      await executeArchiveFunctionsDeploy(root, plan.commit, only, targetEnvContent, runExec, deps.prepareAndDeploy, "incagen-functions-invite-release-");
    } catch (error) {
      deployError = error;
    }

    const unreadableNames = new Set();
    const [postWorkerResult, postRecords, postDiagnostic] = await Promise.all([
      inspectWorker(request).then(worker => ({ ok: true, worker }), () => ({ ok: false, worker: null })),
      Promise.all(targets.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`).catch(() => {
        unreadableNames.add(name);
        return null;
      }))),
      request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`)
        .then(record => ({ status: "verified", record }))
        .catch(error => ({ status: isHttpNotFound(error) ? "missing" : "unreadable", record: null })),
    ]);

    const summary = summarizeRollbackStatus(postRecords, plan.workerOrigin, plan.commit, unreadableNames, {
      targetFunctions: targets,
      expectedEnabled: true,
      previousRevisions: plan.previousRevisions,
    });
    const workerUnchanged = postWorkerResult.ok ? postWorkerResult.worker.report.digest === plan.worker.digest : null;
    const workerStatus = !postWorkerResult.ok ? "unreadable" : workerUnchanged ? "verified" : "changed";
    const diagnosticUnchanged = postDiagnostic.status === "verified"
      && postDiagnostic.record.serviceConfig?.revision === plan.diagnosticRevisionBefore
      && postDiagnostic.record.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "false";
    const diagnosticAfterStatus = postDiagnostic.status !== "verified"
      ? postDiagnostic.status
      : diagnosticUnchanged ? "verified" : "changed";

    if (deployError || !summary.allClosed || workerStatus !== "verified" || diagnosticAfterStatus !== "verified") {
      const error = new Error(workerStatus === "changed"
        ? "Davetli dağıtım sırasında worker image değişti."
        : diagnosticAfterStatus !== "verified"
          ? `Davetli dağıtım sonrasında checkGemini doğrulanamadı (${diagnosticAfterStatus}).`
          : "Davetli dağıtım tamamlanamadı; tüm uçlar açık ve beklenen SHA’da doğrulanmadı.");
      error.deploySummary = {
        mode,
        commit: plan.commit,
        rollbackCommand: "INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed",
        workerStatus,
        workerUnchanged,
        diagnosticStatus: diagnosticAfterStatus,
        diagnosticUnchanged,
        previousStates: plan.functions.map(({ name, analysisEnabled, releaseCommit, revision }) => ({ name, analysisEnabled, releaseCommit, revision })),
        succeededEndpoints: summary.closedEndpoints,
        pendingEndpoints: summary.pendingEndpoints,
        endpointStates: summary.endpointStates,
      };
      throw error;
    }
    return {
      commit: plan.commit,
      project,
      region,
      site: siteUrl,
      mode,
      analysisEnabled: true,
      liveVerified: true,
      expectedCommit: plan.commit,
      commitMatched: true,
      targets,
      workerStatus,
      diagnosticStatus: diagnosticAfterStatus,
      diagnosticUnchanged,
      evidence: verifiedEvidence,
      qualityGate,
      worker: { revision: postWorkerResult.worker.report.revision, digest: postWorkerResult.worker.report.digest },
      previousStates: plan.functions.map(({ name, analysisEnabled, releaseCommit, revision }) => ({ name, analysisEnabled, releaseCommit, revision })),
      functions: summary.closedEndpoints,
      endpointStates: summary.endpointStates,
    };
  }

  if (mode === "retention-only" && parsedArgs.inviteBeta) {
    const plan = await inspectInviteRetentionPreflight(root, planDeps);
    if (parsedArgs.planOnly) {
      return { ...plan, planOnly: true, analysisEnabled: true };
    }
    assert.equal(env.INCAGEN_INVITE_BETA_DEPLOY, "1", "Davetli saklama dağıtımı açık onay gerektirir (INCAGEN_INVITE_BETA_DEPLOY=1).");
    const only = retentionTargets.map(name => `functions:${name}`).join(",");
    const targetEnvContent = `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${plan.workerOrigin}\nINCAGEN_BACKEND_RELEASE_SHA=${plan.commit}\n`;

    let deployError;
    try {
      await executeArchiveFunctionsDeploy(root, plan.commit, only, targetEnvContent, runExec, deps.prepareAndDeploy, "incagen-invite-retention-release-");
    } catch (error) {
      deployError = error;
    }

    const [postWorker, postOpenRecords, retention] = await Promise.all([
      inspectWorker(request),
      Promise.all(inviteBetaFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
      inspectCoordinatedRetention(request, plan.commit, { allowOpenCreateCommit: plan.createAnalysisBefore.releaseCommit }),
    ]);
    assert.equal(postWorker.report.digest, plan.worker.digest, "Saklama bakımı sırasında worker image değişti.");
    const openAfter = verifyRollbackFunctions(postOpenRecords, plan.workerOrigin, inviteBetaFunctions);
    assert.deepEqual(openAfter, plan.openFunctionsBefore, "Saklama bakımında createAnalysis veya analiz uçları beklenmedik biçimde değişti.");
    if (deployError) throw deployError;
    assert.equal(retention.status, "verified", "Davetli saklama zamanlayıcısı, indeks veya yayın SHA’sı doğrulanamadı.");
    return {
      mode,
      inviteBeta: true,
      commit: plan.commit,
      project,
      region,
      targets: retentionTargets,
      createAnalysisUnchanged: true,
      analysisEndpointsUnchanged: true,
      worker: { revision: postWorker.report.revision, digest: postWorker.report.digest },
      openFunctions: openAfter,
      retention,
    };
  }

  const rollbackMode = mode === "rollback-closed";
  const diagnosticOnly = mode === "diagnostic-only";
  const retentionOnly = mode === "retention-only";

  if (retentionOnly && parsedArgs.planOnly) {
    const plan = await closedBackendPlan(["--live"], root, planDeps);
    return { ...plan, mode, inviteBeta: false, planOnly: true, targets: ["createAnalysis", ...retentionTargets] };
  }

  assert.equal(env.INCAGEN_CLOSED_FUNCTIONS_DEPLOY, "1", "Kapalı Functions dağıtımı açık onay gerektirir.");
  const plan = rollbackMode
    ? await inspectRollbackPreflight(root, planDeps)
    : await closedBackendPlan(["--live"], root, planDeps);
  const workerOrigin = rollbackMode
    ? plan.workerOrigin
    : inspectClosedEnvironment(readEnv(join(root, "functions", `.env.${project}`))).workerOrigin;
  const targets = rollbackMode
    ? plan.targetFunctions
    : diagnosticOnly ? ["checkGemini"] : retentionOnly ? ["createAnalysis", ...retentionTargets] : selectedFunctions;
  const only = targets.map(name => `functions:${name}`).join(",");
  const targetEnvContent = `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${workerOrigin}\nINCAGEN_BACKEND_RELEASE_SHA=${plan.commit}\n`;

  let deployError;
  try {
    await executeArchiveFunctionsDeploy(root, plan.commit, only, targetEnvContent, runExec, deps.prepareAndDeploy, "incagen-functions-release-");
  } catch (error) {
    deployError = error;
  }

  if (rollbackMode) {
    const unreadableNames = new Set();
    const [postWorkerResult, postRecords] = await Promise.all([
      inspectWorker(request).then(
        worker => ({ ok: true, worker }),
        () => ({ ok: false, worker: null }),
      ),
      Promise.all(targets.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`).catch(() => {
        unreadableNames.add(name);
        return null;
      }))),
    ]);
    const rollbackSummary = summarizeRollbackStatus(postRecords, workerOrigin, plan.commit, unreadableNames, {
      targetFunctions: targets,
      previousRevisions: plan.previousRevisions,
    });
    const workerUnchanged = postWorkerResult.ok ? postWorkerResult.worker.report.digest === plan.worker.digest : null;
    const workerStatus = !postWorkerResult.ok ? "unreadable" : workerUnchanged ? "verified" : "changed";
    if (deployError || !rollbackSummary.allClosed || workerStatus !== "verified") {
      const error = new Error(workerStatus === "changed"
        ? "Geri kapatma sırasında worker image değişti."
        : workerStatus === "unreadable"
          ? "Geri kapatma sonrası worker durumu okunamadı; uç özetleri kontrol edilmelidir."
          : "Geri kapatma tamamlanamadı; tüm analiz uçları kapalı ve beklenen SHA’da doğrulanmadı.");
      error.rollbackSummary = {
        mode,
        commit: plan.commit,
        workerStatus,
        workerUnchanged,
        ...rollbackSummary,
      };
      throw error;
    }
    return {
      commit: plan.commit,
      project,
      region,
      mode,
      analysisEnabled: false,
      liveVerified: true,
      expectedCommit: plan.commit,
      commitMatched: true,
      targets,
      workerStatus,
      worker: { revision: postWorkerResult.worker.report.revision, digest: postWorkerResult.worker.report.digest },
      previousStates: plan.functions.map(({ name, analysisEnabled, releaseCommit, revision }) => ({ name, analysisEnabled, releaseCommit, revision })),
      ...rollbackSummary,
    };
  }

  if (deployError) throw deployError;
  const released = await closedBackendPlan(["--live"], root, planDeps);
  assert.equal(released.commit, plan.commit);
  assert.equal(released.worker.digest, plan.worker.digest, "Functions dağıtımı sırasında worker image değişti.");
  if (retentionOnly) {
    assert.deepEqual(released.functions, plan.functions, "Saklama uçları dışında analiz uçları değişti.");
    const retention = await inspectCoordinatedRetention(request, plan.commit);
    assert.equal(retention.status, "verified", "Saklama zamanlayıcısı, indeks veya yayın SHA'sı doğrulanamadı.");
    return { ...released, targets, retention };
  }
  if (diagnosticOnly) {
    assert.deepEqual(released.functions, plan.functions, "Teşhis dışında canlı analiz uçları değişti.");
    const { state, serviceConfig: config } = await request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`);
    const runtimeEnv = config?.environmentVariables;
    assert.ok(state === "ACTIVE" && config.timeoutSeconds === 330 && config.maxInstanceCount === 1
      && config.maxInstanceRequestConcurrency === 1 && config.serviceAccountEmail === callerIdentity
      && runtimeEnv?.INCAGEN_BACKEND_RELEASE_SHA === plan.commit && runtimeEnv.INCAGEN_TABULAR_ANALYSIS_ENABLED === "false"
      && runtimeEnv.INCAGEN_PYTHON_WORKER_URL?.replace(/\/$/, "") === workerOrigin
      && !Object.hasOwn(runtimeEnv, "GEMINI_API_KEY") && !config.secretEnvironmentVariables?.some(secret => secret.key === "GEMINI_API_KEY"),
    "Canlı Gemini teşhisinin süre, kota veya sürüm bilgisi doğrulanamadı.");
    return { ...released, targets, diagnosticRevision: config.revision };
  }
  assert.ok(released.functions.every(item => item.releaseCommit === plan.commit), "Canlı Functions yayın SHA’sı eksik veya farklı.");
  return released;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  deployClosedFunctions(process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    const payload = {
      status: "failed",
      reason: error.code && error.code !== "ERR_ASSERTION" ? "Functions dağıtımı tamamlanamadı." : error.message,
      ...(error.rollbackSummary ? { rollbackSummary: error.rollbackSummary } : {}),
      ...(error.deploySummary ? { deploySummary: error.deploySummary } : {}),
    };
    console.error(JSON.stringify(payload));
    process.exitCode = 1;
  });
}
