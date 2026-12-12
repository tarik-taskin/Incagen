import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

const usageMessage = "Kullanım: INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy [-- --diagnostic-only | --retention-only | --rollback-closed] | [INCAGEN_INVITE_BETA_DEPLOY=1] npm run backend:functions:deploy -- --invite-beta [--plan] [--evidence <dosya>]";

// Dağıtım kiplerini kesin ve birbirini dışlayan biçimde ayrıştırır.
export function parseDeployArgs(args) {
  if (args.length === 0) return { mode: "closed" };
  if (args.length === 1 && args[0] === "--diagnostic-only") return { mode: "diagnostic-only" };
  if (args.length === 1 && args[0] === "--retention-only") return { mode: "retention-only" };
  if (args.length === 1 && args[0] === "--rollback-closed") return { mode: "rollback-closed" };
  if (args[0] === "--invite-beta") {
    let planOnly = false;
    let evidencePath;
    for (let i = 1; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === "--plan") {
        if (planOnly) throw new Error(usageMessage);
        planOnly = true;
      } else if (arg === "--evidence") {
        const value = args[i + 1];
        if (evidencePath !== undefined || !value || value.startsWith("--")) throw new Error(usageMessage);
        evidencePath = value;
        i += 1;
      } else if (arg.startsWith("--evidence=")) {
        const value = arg.slice("--evidence=".length);
        if (evidencePath !== undefined || !value) throw new Error(usageMessage);
        evidencePath = value;
      } else {
        throw new Error(usageMessage);
      }
    }
    return { mode: "invite-beta", planOnly, ...(evidencePath ? { evidencePath } : {}) };
  }
  throw new Error(usageMessage);
}

// Davetli dağıtım öncesi ürün kararı veya önceki davetli yayın kanıtının proje, SHA ve onay durumunu doğrular.
export function validateInviteReleaseEvidence(evidence, expectedCommit) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) {
    throw new Error("Davetli yayın kanıtı geçersiz.");
  }
  const sha = evidence.commit ?? evidence.revision?.commit;
  if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error("Davetli yayın kanıtında 40 karakterlik SHA eksik.");
  }
  if (expectedCommit && sha !== expectedCommit) {
    throw new Error("Davetli yayın kanıtındaki SHA güncel aday ile eşleşmiyor.");
  }
  if (evidence.project !== undefined && evidence.project !== project) {
    throw new Error("Davetli yayın kanıtındaki proje kimliği eşleşmiyor.");
  }
  // Karar dosyası veya önceki davetli yayın kanıtı ayrıştırılır; eksik/reddedilmiş karar reddedilir.
  const isPriorInviteRelease = evidence.beta === "invite-only" && typeof evidence.deployId === "string" && evidence.deployId.length > 0;
  const isApprovedDecision = evidence.decision === "approve" || evidence.launchReady === true || evidence.status === "ready";
  if (!isPriorInviteRelease && !isApprovedDecision) {
    throw new Error("Davetli yayın için onaylı ürün kararı veya doğrulanmış önceki davetli kanıtı gerekli.");
  }
  return {
    kind: isPriorInviteRelease ? "prior-invite-release" : "approved-decision",
    commit: sha,
    deployId: isPriorInviteRelease ? evidence.deployId : null,
  };
}

// Ortak .env dosyasının üretim ortamını gölgelemesini veya çelişkili env anahtarlarını önler.
function assertCleanSharedEnv(root, deps, readEnv) {
  const sharedPath = join(root, "functions", ".env");
  if ((deps.hasSharedEnv ?? existsSync)(sharedPath)) {
    const shared = parseEnv(readEnv(sharedPath));
    if (["GEMINI_API_KEY", "INCAGEN_TABULAR_ANALYSIS_ENABLED", "INCAGEN_PYTHON_WORKER_URL", "INCAGEN_BACKEND_RELEASE_SHA"].some(key => Object.hasOwn(shared, key))) {
      throw new Error("Ortak Functions ortamı üretim kontrolünü gölgeliyor.");
    }
  }
}

// Yalnız açık geri kapatma geçişinde analiz uçlarını (ve açıksa createAnalysis'i) ile özel worker kimliğini salt okunur denetler.
async function inspectRollbackPreflight(root, deps) {
  const { commit } = (deps.verifyGit ?? verifyGitStatus)({ cwd: root });
  const functionsDir = join(root, "functions");
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const { workerOrigin } = inspectClosedEnvironment(readEnv(join(functionsDir, `.env.${project}`)), { inviteBeta: false });
  assertCleanSharedEnv(root, deps, readEnv);
  const request = deps.request ?? cloudRequest(root);
  const [worker, baseRecords, createRecord] = await Promise.all([
    inspectWorker(request),
    Promise.all(selectedFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
    request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/createAnalysis`).catch(() => null),
  ]);
  if (worker.report.uri?.replace(/\/$/, "") !== workerOrigin) {
    throw new Error("Canlı worker adresi kapalı ortamla eşleşmiyor.");
  }
  const includeCreate = createRecord?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "true";
  const targetFunctions = includeCreate ? inviteBetaFunctions : selectedFunctions;
  const records = includeCreate ? [createRecord, ...baseRecords] : baseRecords;
  const functions = verifyRollbackFunctions(records, workerOrigin, targetFunctions);
  return {
    commit,
    project,
    region,
    workerOrigin,
    targetFunctions,
    worker: { revision: worker.report.revision, digest: worker.report.digest },
    functions,
  };
}

// Davetli üretim yolu için salt okunur ön kontrol ve plan üretir; createAnalysis ve dört analiz ucunu birlikte okur.
export async function inspectInviteBetaPreflight(root, deps = {}) {
  const { commit } = (deps.verifyGit ?? verifyGitStatus)({ cwd: root });
  const functionsDir = join(root, "functions");
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const envText = readEnv(join(functionsDir, `.env.${project}`));
  // Davetli dağıtım hem kapalı (.env.incagen-eeef4 = false) hem açık başlangıç dosyasından güvenli worker adresini okuyabilir.
  let workerOrigin;
  try {
    ({ workerOrigin } = inspectClosedEnvironment(envText, { inviteBeta: false }));
  } catch {
    ({ workerOrigin } = inspectClosedEnvironment(envText, { inviteBeta: true }));
  }
  assertCleanSharedEnv(root, deps, readEnv);
  const request = deps.request ?? cloudRequest(root);
  const [worker, records, diagnosticRecord] = await Promise.all([
    inspectWorker(request),
    Promise.all(inviteBetaFunctions.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`))),
    request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`).catch(() => null),
  ]);
  if (worker.report.uri?.replace(/\/$/, "") !== workerOrigin) {
    throw new Error("Canlı worker adresi üretim ortamıyla eşleşmiyor.");
  }
  const functions = verifyRollbackFunctions(records, workerOrigin, inviteBetaFunctions);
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
    diagnosticRevisionBefore: diagnosticRecord?.serviceConfig?.revision ?? null,
    diagnosticEnabledBefore: diagnosticRecord?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED ?? null,
  };
}

// Temiz revizyondaki Functions kaynaklarını ve güvenli kapalı/davetli yayın ortamını hazırlar; geri kapatma ve teşhis yollarını ayrı tutar.
export async function deployClosedFunctions(args, deps = {}) {
  const parsedArgs = parseDeployArgs(args);
  const { mode } = parsedArgs;
  const env = deps.env ?? process.env;
  const root = deps.root ?? process.cwd();
  const request = deps.request ?? cloudRequest(root);
  const runExec = deps.runExec ?? execFileSync;
  const readEnv = deps.readEnvFile ?? (path => readFileSync(path, "utf8"));
  const planDeps = {
    request,
    verifyGit: deps.verifyGit,
    readEnvFile: deps.readEnvFile,
    hasSharedEnv: deps.hasSharedEnv,
  };

  const inviteBetaMode = mode === "invite-beta";
  const rollbackMode = mode === "rollback-closed";
  const diagnosticOnly = mode === "diagnostic-only";
  const retentionOnly = mode === "retention-only";

  if (inviteBetaMode) {
    const plan = await inspectInviteBetaPreflight(root, planDeps);
    let verifiedEvidence = null;
    if (parsedArgs.evidencePath) {
      const raw = (deps.readEvidenceFile ?? (path => readFileSync(resolve(root, path), "utf8")))(parsedArgs.evidencePath);
      verifiedEvidence = validateInviteReleaseEvidence(JSON.parse(raw), plan.commit);
    }
    if (parsedArgs.planOnly) {
      return {
        ...plan,
        planOnly: true,
        analysisEnabled: true,
        evidence: verifiedEvidence,
      };
    }
    assert.equal(env.INCAGEN_INVITE_BETA_DEPLOY, "1", "Davetli beta Functions dağıtımı açık onay gerektirir (INCAGEN_INVITE_BETA_DEPLOY=1).");
    const targets = inviteBetaFunctions;
    const only = targets.map(name => `functions:${name}`).join(",");
    const targetEnvContent = `INCAGEN_TABULAR_ANALYSIS_ENABLED=true\nINCAGEN_PYTHON_WORKER_URL=${plan.workerOrigin}\nINCAGEN_BACKEND_RELEASE_SHA=${plan.commit}\n`;
    const work = mkdtempSync(join(tmpdir(), "incagen-functions-invite-release-"));
    let deployError;
    try {
      if (deps.prepareAndDeploy) {
        try {
          await deps.prepareAndDeploy({ work, commit: plan.commit, project, targets, only, targetEnvContent });
        } catch (error) {
          deployError = error;
        }
      } else {
        const archive = runExec("git", ["archive", "--format=tar", plan.commit, "--", "firebase.json", "functions", "firestore.rules", "firestore.indexes.json", "storage.rules"], {
          cwd: root, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024,
        });
        runExec("tar", ["-x", "-C", work], { input: archive, stdio: ["pipe", "ignore", "ignore"] });
        writeFileSync(join(work, "functions", `.env.${project}`), targetEnvContent, { flag: "wx", mode: 0o600 });
        runExec("npm", ["--prefix", "functions", "ci", "--no-audit", "--no-fund"], { cwd: work, stdio: "inherit" });
        runExec("npm", ["--prefix", "functions", "run", "build"], { cwd: work, stdio: "inherit" });
        try {
          runExec(process.execPath, [resolve(root, "node_modules/firebase-tools/lib/bin/firebase.js"), "deploy", "--project", project, "--only", only, "--non-interactive"], {
            cwd: work, stdio: "inherit",
          });
        } catch (error) {
          deployError = error;
        }
      }
      const unreadableNames = new Set();
      const [postWorkerResult, postRecords, postDiagnostic] = await Promise.all([
        inspectWorker(request).then(worker => ({ ok: true, worker }), () => ({ ok: false, worker: null })),
        Promise.all(targets.map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`).catch(() => {
          unreadableNames.add(name);
          return null;
        }))),
        request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`).catch(() => null),
      ]);
      const summary = summarizeRollbackStatus(postRecords, plan.workerOrigin, plan.commit, unreadableNames, {
        targetFunctions: targets,
        expectedEnabled: true,
      });
      const workerUnchanged = postWorkerResult.ok ? postWorkerResult.worker.report.digest === plan.worker.digest : null;
      const workerStatus = !postWorkerResult.ok ? "unreadable" : workerUnchanged ? "verified" : "changed";
      const diagnosticUnchanged = postDiagnostic === null
        ? plan.diagnosticRevisionBefore === null
        : postDiagnostic.serviceConfig?.revision === plan.diagnosticRevisionBefore
          && postDiagnostic.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "false";
      if (deployError || !summary.allClosed || workerStatus !== "verified" || !diagnosticUnchanged) {
        const error = new Error(workerStatus === "changed"
          ? "Davetli dağıtım sırasında worker image değişti."
          : !diagnosticUnchanged
            ? "Davetli dağıtım sırasında checkGemini teşhis sınırı beklenmedik biçimde değişti."
            : "Davetli dağıtım tamamlanamadı; tüm uçlar açık ve beklenen SHA’da doğrulanmadı.");
        error.deploySummary = {
          mode,
          commit: plan.commit,
          rollbackCommand: "INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed",
          workerStatus,
          workerUnchanged,
          diagnosticUnchanged,
          previousStates: plan.functions.map(({ name, analysisEnabled, releaseCommit }) => ({ name, analysisEnabled, releaseCommit })),
          succeededEndpoints: summary.closedEndpoints,
          pendingEndpoints: summary.pendingEndpoints,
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
        diagnosticUnchanged,
        evidence: verifiedEvidence,
        worker: { revision: postWorkerResult.worker.report.revision, digest: postWorkerResult.worker.report.digest },
        previousStates: plan.functions.map(({ name, analysisEnabled, releaseCommit }) => ({ name, analysisEnabled, releaseCommit })),
        functions: summary.closedEndpoints,
      };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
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
    : diagnosticOnly ? ["checkGemini"] : retentionOnly ? ["createAnalysis", "deleteAnalysis", "cleanupBetaAnalyses"] : selectedFunctions;
  const only = targets.map(name => `functions:${name}`).join(",");
  const targetEnvContent = `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${workerOrigin}\nINCAGEN_BACKEND_RELEASE_SHA=${plan.commit}\n`;

  const work = mkdtempSync(join(tmpdir(), "incagen-functions-release-"));
  let deployError;
  try {
    if (deps.prepareAndDeploy) {
      try {
        await deps.prepareAndDeploy({ work, commit: plan.commit, project, targets, only, targetEnvContent });
      } catch (error) {
        deployError = error;
      }
    } else {
      const archive = runExec("git", ["archive", "--format=tar", plan.commit, "--", "firebase.json", "functions", "firestore.rules", "firestore.indexes.json", "storage.rules"], {
        cwd: root, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024,
      });
      runExec("tar", ["-x", "-C", work], { input: archive, stdio: ["pipe", "ignore", "ignore"] });
      writeFileSync(join(work, "functions", `.env.${project}`), targetEnvContent, { flag: "wx", mode: 0o600 });
      runExec("npm", ["--prefix", "functions", "ci", "--no-audit", "--no-fund"], { cwd: work, stdio: "inherit" });
      runExec("npm", ["--prefix", "functions", "run", "build"], { cwd: work, stdio: "inherit" });
      try {
        // CLI proje ve uç listesi sabittir. Kurallar, Auth ve diğer işlevler dağıtılmaz.
        runExec(process.execPath, [resolve(root, "node_modules/firebase-tools/lib/bin/firebase.js"), "deploy", "--project", project, "--only", only, "--non-interactive"], {
          cwd: work, stdio: "inherit",
        });
      } catch (error) {
        deployError = error;
      }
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
      const rollbackSummary = summarizeRollbackStatus(postRecords, workerOrigin, plan.commit, unreadableNames, { targetFunctions: targets });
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
        previousStates: plan.functions.map(({ name, analysisEnabled, releaseCommit }) => ({ name, analysisEnabled, releaseCommit })),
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
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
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
