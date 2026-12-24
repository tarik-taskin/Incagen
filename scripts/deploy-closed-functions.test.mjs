import assert from "node:assert/strict";
import test from "node:test";
import {
  callerIdentity,
  imageName,
  inviteBetaFunctions,
  project,
  region,
  revisionScope,
  selectedFunctions,
  siteUrl,
  workerIdentity,
  workerResource,
} from "./closed-backend.mjs";
import {
  deployClosedFunctions,
  parseDeployArgs,
  validateInviteReleaseEvidence,
  validateLaunchDecisionEvidence,
  validateLiveManifestPair,
  validatePriorInviteEvidence,
  validateQualityRunEvidence,
} from "./deploy-closed-functions.mjs";

const origin = "https://worker-example.run.app";
const digest = "sha256:" + "a".repeat(64);
const acceptanceDigest = "b".repeat(64);
const servicePolicy = { bindings: [{ role: "roles/run.invoker", members: [`serviceAccount:${callerIdentity}`] }] };
const projectPolicy = { bindings: [] };
const headSha = "f".repeat(40);
const prevSha = "e".repeat(40);
const closedEnv = `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${origin}\n`;

function makeCanonicalDecision(overrides = {}) {
  const checks = Object.fromEntries(
    [
      "timeout-alert",
      "model-rejection-alert",
      "server-error-alert",
      "retention-deletion",
      "cohort-approval",
      "rollback-rehearsal",
    ].map(key => [key, { decision: "approved", reference: `ref-${key}`, decidedAt: "2026-12-14T07:00:00.000Z" }]),
  );
  return {
    schemaVersion: 1,
    project,
    gitCommit: headSha,
    acceptanceSha256: acceptanceDigest,
    checks,
    ...overrides,
  };
}

// Sahte Cloud Run worker gövdesi üretir.
function makeWorker(overrideDigest = digest) {
  const revision = "incagen-extract-00002-pld";
  return {
    name: workerResource,
    uri: origin,
    reconciling: false,
    latestCreatedRevision: revision,
    latestReadyRevision: revision,
    trafficStatuses: [{ revision, percent: 100 }],
    template: {
      serviceAccount: workerIdentity,
      maxInstanceRequestConcurrency: 1,
      timeout: "90s",
      scaling: { maxInstanceCount: 1 },
      containers: [{ image: `${imageName}@${overrideDigest}`, resources: { limits: { cpu: "1", memory: "1Gi" } } }],
    },
  };
}

// Dört analiz ucu için sahte Functions v2 metadata kayıtları üretir.
function makeFunctionRecords(states, overrides = {}) {
  return selectedFunctions.map((name, index) => {
    const state = states[index];
    return {
      name: `${revisionScope}/functions/${name}`,
      state: state.state ?? "ACTIVE",
      updateTime: "2026-11-28T08:00:00Z",
      serviceConfig: {
        revision: `${name}-00${index + 1}`,
        serviceAccountEmail: state.serviceAccountEmail ?? callerIdentity,
        environmentVariables: {
          INCAGEN_TABULAR_ANALYSIS_ENABLED: String(state.enabled),
          INCAGEN_PYTHON_WORKER_URL: state.workerOrigin ?? origin,
          ...(state.sha ? { INCAGEN_BACKEND_RELEASE_SHA: state.sha } : {}),
          ...(state.extraEnv ?? {}),
        },
        ...(overrides.secretEnvironmentVariables ? { secretEnvironmentVariables: overrides.secretEnvironmentVariables } : {}),
      },
    };
  });
}

// checkGemini teşhis ucu için sahte Functions v2 metadata kaydı üretir.
function makeDiagnosticRecord(sha, enabled = false) {
  return {
    name: `${revisionScope}/functions/checkGemini`,
    state: "ACTIVE",
    updateTime: "2026-11-28T08:00:00Z",
    serviceConfig: {
      revision: "checkgemini-00014-test",
      serviceAccountEmail: callerIdentity,
      timeoutSeconds: 330,
      maxInstanceCount: 1,
      maxInstanceRequestConcurrency: 1,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: String(enabled),
        INCAGEN_PYTHON_WORKER_URL: origin,
        INCAGEN_BACKEND_RELEASE_SHA: sha,
      },
    },
  };
}

test("normal closed deploy blocks closing from open invite-beta mode while --rollback-closed succeeds safely from open or mixed state", async () => {
  const openRecords = makeFunctionRecords([
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
  ]);
  let currentRecords = openRecords;
  let deployCalls = 0;
  let capturedDeploy;

  const request = async url => {
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (url.endsWith("/functions/createAnalysis")) throw new Error("Google Cloud isteği reddedildi (HTTP 404).");
    const index = selectedFunctions.findIndex(name => url.endsWith(`/functions/${name}`));
    if (index >= 0) return currentRecords[index];
    throw new Error(`Unexpected URL: ${url}`);
  };

  const baseDeps = {
    env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request,
    prepareAndDeploy: async info => {
      deployCalls += 1;
      capturedDeploy = info;
      currentRecords = makeFunctionRecords([
        { enabled: false, sha: headSha },
        { enabled: false, sha: headSha },
        { enabled: false, sha: headSha },
        { enabled: false, sha: headSha },
      ]);
    },
  };

  // 1. Mevcut normal kapalı dağıtım, canlı uçlar açık (true) iken geri kapatmayı engeller.
  await assert.rejects(() => deployClosedFunctions([], baseDeps), /doğrulanamadı/);
  assert.equal(deployCalls, 0);

  // 2. Açıkça seçilen --rollback-closed tüm açık uçları kapalı + güncel SHA hedefine geçirir.
  const rolledBack = await deployClosedFunctions(["--rollback-closed"], baseDeps);
  assert.equal(deployCalls, 1);
  assert.equal(rolledBack.mode, "rollback-closed");
  assert.equal(rolledBack.allClosed, true);
  assert.equal(rolledBack.analysisEnabled, false);
  assert.equal(rolledBack.commitMatched, true);
  assert.equal(rolledBack.closedEndpoints.length, 4);
  assert.deepEqual(rolledBack.pendingEndpoints, []);
  assert.deepEqual(capturedDeploy.targets, selectedFunctions);
  assert.equal(capturedDeploy.only, "functions:prepareAnalysis,functions:startAnalysis,functions:getAnalysisTables,functions:getAnalysisResult");
  assert.match(capturedDeploy.targetEnvContent, /^INCAGEN_TABULAR_ANALYSIS_ENABLED=false\n/m);
  assert.match(capturedDeploy.targetEnvContent, new RegExp(`INCAGEN_BACKEND_RELEASE_SHA=${headSha}`));

  // 3. Kısmi kapanıştan sonra açık/kapalı karışmış dört uçta güvenli yeniden çalıştırma geçer.
  currentRecords = makeFunctionRecords([
    { enabled: false, sha: headSha },
    { enabled: true, sha: prevSha },
    { enabled: false, sha: prevSha },
    { enabled: true, sha: headSha },
  ]);
  const rerun = await deployClosedFunctions(["--rollback-closed"], baseDeps);
  assert.equal(deployCalls, 2);
  assert.equal(rerun.allClosed, true);
  assert.deepEqual(rerun.previousStates.map(item => item.analysisEnabled), [false, true, false, true]);

  // 4. Servis hesabı veya worker adresi farklıysa geri kapatma başlamadan durur.
  for (const mutated of [
    makeFunctionRecords([
      { enabled: true, sha: prevSha, serviceAccountEmail: "wrong@example.iam.gserviceaccount.com" },
      { enabled: true, sha: prevSha }, { enabled: true, sha: prevSha }, { enabled: true, sha: prevSha },
    ]),
    makeFunctionRecords([
      { enabled: true, sha: prevSha, workerOrigin: "https://other-worker.run.app" },
      { enabled: true, sha: prevSha }, { enabled: true, sha: prevSha }, { enabled: true, sha: prevSha },
    ]),
  ]) {
    currentRecords = mutated;
    await assert.rejects(() => deployClosedFunctions(["--rollback-closed"], baseDeps), /geri kapatma ön koşulu/);
  }
  assert.equal(deployCalls, 2);
});

test("reports closed vs pending endpoints when partial rollback fails and performs no automatic retry", async () => {
  let currentRecords = makeFunctionRecords([
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
  ]);
  let deployCalls = 0;

  const request = async url => {
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (url.endsWith("/functions/createAnalysis")) throw new Error("Google Cloud isteği reddedildi (HTTP 404).");
    const index = selectedFunctions.findIndex(name => url.endsWith(`/functions/${name}`));
    return currentRecords[index];
  };

  let caught;
  try {
    await deployClosedFunctions(["--rollback-closed"], {
      env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
      verifyGit: () => ({ commit: headSha }),
      readEnvFile: () => closedEnv,
      hasSharedEnv: () => false,
      request,
      prepareAndDeploy: async () => {
        deployCalls += 1;
        // İlk iki uç kapandı, üçüncü eski SHA'da kaldı, dördüncü hâlâ açık.
        currentRecords = makeFunctionRecords([
          { enabled: false, sha: headSha },
          { enabled: false, sha: headSha },
          { enabled: false, sha: prevSha },
          { enabled: true, sha: prevSha },
        ]);
        throw new Error("Simulated partial deploy failure");
      },
    });
  } catch (error) {
    caught = error;
  }

  assert.ok(caught, "Partial rollback must fail.");
  assert.equal(deployCalls, 1, "Rollback must not auto-retry.");
  assert.equal(caught.rollbackSummary.allClosed, false);
  assert.deepEqual(caught.rollbackSummary.closedEndpoints.map(item => item.name), ["prepareAnalysis", "startAnalysis"]);
  assert.deepEqual(
    caught.rollbackSummary.pendingEndpoints.map(item => [item.name, item.reason]),
    [["getAnalysisTables", "commit-mismatch"], ["getAnalysisResult", "analysis-still-open"]],
  );
  assert.ok(!JSON.stringify(caught.rollbackSummary).includes("GEMINI_API_KEY"));
});

test("keeps --diagnostic-only strictly isolated from --rollback-closed and analysis endpoints", async () => {
  assert.deepEqual(parseDeployArgs([]), { mode: "closed" });
  assert.deepEqual(parseDeployArgs(["--diagnostic-only"]), { mode: "diagnostic-only" });
  assert.deepEqual(parseDeployArgs(["--rollback-closed"]), { mode: "rollback-closed" });
  for (const invalid of [["--diagnostic-only", "--rollback-closed"], ["--unknown"], ["--rollback-closed", "--rollback-closed"]]) {
    assert.throws(() => parseDeployArgs(invalid), /Kullanım/);
  }

  const closedRecords = makeFunctionRecords([
    { enabled: false, sha: prevSha },
    { enabled: false, sha: prevSha },
    { enabled: false, sha: prevSha },
    { enabled: false, sha: prevSha },
  ]);
  let diagSha = prevSha;
  let capturedTargets;

  const request = async url => {
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (url.endsWith("/functions/checkGemini")) return makeDiagnosticRecord(diagSha, false);
    const index = selectedFunctions.findIndex(name => url.endsWith(`/functions/${name}`));
    return closedRecords[index];
  };

  const result = await deployClosedFunctions(["--diagnostic-only"], {
    env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request,
    prepareAndDeploy: async info => {
      capturedTargets = info.targets;
      assert.equal(info.only, "functions:checkGemini");
      diagSha = headSha;
    },
  });
  assert.deepEqual(capturedTargets, ["checkGemini"]);
  assert.equal(result.diagnosticRevision, "checkgemini-00014-test");
  assert.ok(result.functions.every(fn => fn.releaseCommit === prevSha));
});

test("preserves endpoint rollbackSummary and unreadable status when Cloud Run worker metadata fails during partial rollback", async () => {
  let currentRecords = makeFunctionRecords([
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
    { enabled: true, sha: prevSha },
  ]);
  let phase = "preflight";
  let deployCalls = 0;

  const request = async url => {
    if (phase === "post" && url.includes("/services/")) {
      throw new Error("Simulated Cloud Run metadata failure");
    }
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (phase === "post" && url.endsWith("/functions/getAnalysisTables")) {
      throw new Error("Simulated single endpoint metadata read failure");
    }
    if (url.endsWith("/functions/createAnalysis")) throw new Error("Google Cloud isteği reddedildi (HTTP 404).");
    const index = selectedFunctions.findIndex(name => url.endsWith(`/functions/${name}`));
    return currentRecords[index];
  };

  let caught;
  try {
    await deployClosedFunctions(["--rollback-closed"], {
      env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
      verifyGit: () => ({ commit: headSha }),
      readEnvFile: () => closedEnv,
      hasSharedEnv: () => false,
      request,
      prepareAndDeploy: async () => {
        deployCalls += 1;
        phase = "post";
        // startAnalysis kapandı, diğerleri açık kaldı; ayrıca worker ve getAnalysisTables okuması hata verecek.
        currentRecords = makeFunctionRecords([
          { enabled: true, sha: prevSha },
          { enabled: false, sha: headSha },
          { enabled: true, sha: prevSha },
          { enabled: true, sha: prevSha },
        ]);
        throw new Error("Simulated partial deploy failure");
      },
    });
  } catch (error) {
    caught = error;
  }

  assert.ok(caught?.rollbackSummary, "rollbackSummary must be preserved even when worker metadata read fails.");
  assert.equal(deployCalls, 1, "Must not trigger a second deploy or retry.");
  assert.equal(caught.rollbackSummary.allClosed, false);
  assert.equal(caught.rollbackSummary.workerStatus, "unreadable");
  assert.equal(caught.rollbackSummary.workerUnchanged, null);
  assert.deepEqual(caught.rollbackSummary.closedEndpoints.map(item => item.name), ["startAnalysis"]);
  assert.deepEqual(
    caught.rollbackSummary.pendingEndpoints.map(item => [item.name, item.reason]),
    [
      ["prepareAnalysis", "analysis-still-open"],
      ["getAnalysisTables", "endpoint-read-failed"],
      ["getAnalysisResult", "analysis-still-open"],
    ],
  );
});

test("supports read-only --invite-beta --plan, 5-endpoint invite deploy with evidence + Quality gates, partial failure summary, and 5-endpoint rollback", async () => {
  assert.deepEqual(parseDeployArgs(["--invite-beta"]), { mode: "invite-beta", planOnly: false });
  assert.deepEqual(parseDeployArgs(["--invite-beta", "--plan"]), { mode: "invite-beta", planOnly: true });
  assert.deepEqual(parseDeployArgs(["--invite-beta", "--plan", "--prior-evidence", "ev.json"]), {
    mode: "invite-beta",
    planOnly: true,
    priorEvidencePath: "ev.json",
    evidencePath: "ev.json",
  });
  assert.deepEqual(parseDeployArgs(["--retention-only", "--invite-beta", "--plan"]), {
    mode: "retention-only",
    inviteBeta: true,
    planOnly: true,
  });

  // 016-024: Kanonik açılış kararı (gitCommit, acceptanceSha256, 6 insan onayı) ve önceki yayın SHA’sı ayrı doğrulama dallarındadır.
  const now = Date.parse("2026-12-14T08:00:00Z");
  assert.throws(() => validateLaunchDecisionEvidence(makeCanonicalDecision({ gitCommit: prevSha }), headSha, { now }), /gitCommit/);
  assert.throws(() => validateLaunchDecisionEvidence({ commit: headSha, status: "ready", project }, headSha, { now }), /şeması/);
  assert.throws(() => validateLaunchDecisionEvidence(makeCanonicalDecision({ project: "other-proj" }), headSha, { now }), /proje/);
  assert.throws(() => validateLaunchDecisionEvidence(makeCanonicalDecision({ acceptanceSha256: "c".repeat(64) }), headSha, { expectedAcceptanceSha256: acceptanceDigest, now }), /acceptanceSha256/);
  const pendingDecision = makeCanonicalDecision();
  pendingDecision.checks["cohort-approval"] = { decision: "pending", reference: null, decidedAt: null };
  assert.throws(() => validateLaunchDecisionEvidence(pendingDecision, headSha, { now }), /onaylı olmalıdır/);
  assert.throws(() => validatePriorInviteEvidence({ commit: prevSha, beta: "invite-only", deployId: "6b1c", site: "https://evil.example" }, prevSha, { now }), /site/);
  assert.throws(() => validatePriorInviteEvidence({ commit: prevSha, beta: "invite-only", deployId: "6b1c5ade", verifiedAt: "2026-12-15T00:00:00Z" }, prevSha, { now }), /gelecekte/);
  assert.equal(validatePriorInviteEvidence({ commit: prevSha, beta: "invite-only", deployId: "6b1c5ade", verifiedAt: "2026-12-13T23:30:00Z" }, prevSha, { now }).kind, "prior-invite-release");
  const canonicalVerified = validateInviteReleaseEvidence(makeCanonicalDecision(), headSha, { expectedAcceptanceSha256: acceptanceDigest, now });
  assert.equal(canonicalVerified.kind, "approved-decision");
  assert.equal(canonicalVerified.acceptanceSha256, acceptanceDigest);

  // 020-025: Quality kapısı yalnız tarik-taskin/Incagen deposundaki main dalı + candidate commit için completed + success kabul eder.
  const runUrl = "https://github.com/tarik-taskin/Incagen/actions/runs/99";
  assert.throws(() => validateQualityRunEvidence({ workflowName: "Quality", headBranch: "furkan", headSha, status: "completed", conclusion: "success", url: runUrl }, headSha), /main/);
  assert.throws(() => validateQualityRunEvidence({ workflowName: "Quality", headBranch: "main", headSha: prevSha, status: "completed", conclusion: "success", url: runUrl }, headSha), /eşleşmiyor/);
  assert.throws(() => validateQualityRunEvidence({ workflowName: "Quality", headBranch: "main", headSha, status: "completed", conclusion: "success", url: "https://github.com/other/Incagen/actions/runs/99" }, headSha), /deposuna/);
  assert.throws(() => validateQualityRunEvidence({ workflowName: "Quality", headBranch: "main", headSha, status: "in_progress", conclusion: "", url: runUrl }, headSha), /tamamlanmadı/);
  assert.throws(() => validateQualityRunEvidence({ workflowName: "Quality", headBranch: "main", headSha, status: "completed", conclusion: "cancelled", url: runUrl }, headSha), /cancelled/);
  assert.throws(() => validateQualityRunEvidence({ workflowName: "Quality", headBranch: "main", headSha, status: "completed", conclusion: "skipped", url: runUrl }, headSha), /skipped/);
  assert.equal(validateQualityRunEvidence({ workflowName: "Quality", headBranch: "main", headSha, status: "completed", conclusion: "success", databaseId: 99, url: runUrl }, headSha).status, "verified");

  const makeInviteRecords = states => inviteBetaFunctions.map((name, index) => ({
    name: `${revisionScope}/functions/${name}`,
    state: "ACTIVE",
    updateTime: "2026-12-13T00:00:00Z",
    serviceConfig: {
      revision: `${name}-010`,
      serviceAccountEmail: callerIdentity,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: String(states[index].enabled),
        INCAGEN_PYTHON_WORKER_URL: origin,
        INCAGEN_BACKEND_RELEASE_SHA: states[index].sha,
      },
    },
  }));

  let currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  let diagEnabled = false;
  let diagRev = "checkgemini-00030-hav";
  let diagReadable = true;
  let deployCalls = 0;
  let capturedDeploy;

  const request = async url => {
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (url.endsWith("/functions/checkGemini")) {
      if (!diagReadable) throw new Error("Google Cloud isteği reddedildi (HTTP 503).");
      const rec = makeDiagnosticRecord(prevSha, diagEnabled);
      rec.serviceConfig.revision = diagRev;
      return rec;
    }
    const idx = inviteBetaFunctions.findIndex(name => url.endsWith(`/functions/${name}`));
    if (idx >= 0) return currentInviteRecords[idx];
    throw new Error(`Unexpected URL: ${url}`);
  };

  const priorManifestObj = {
    revision: { commit: prevSha, dirty: false },
    mode: "cloud-preview",
    flags: { tabularAnalysisEnabled: true, authOnlyPreview: false },
    files: { "index.html": { sha256: "a".repeat(64), bytes: 120 } },
  };
  const priorManifestRaw = JSON.stringify(priorManifestObj);
  const commonDeps = {
    now,
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request,
    fetchLiveManifest: async () => priorManifestObj,
    fetchManifestRawByUrl: async () => ({ rawText: priorManifestRaw, manifest: priorManifestObj }),
    fetchDeployRecord: async id => ({
      site_id: "9a03e44c-44d8-4c0b-8443-91fba5b9abf9",
      id,
      context: "production",
      deploy_ssl_url: `https://${id}--incagen.netlify.app`,
    }),
    checkQuality: () => ({ status: "verified", workflowName: "Quality", branch: "main", commit: headSha, runId: 49038294479 }),
    readEvidenceFile: () => JSON.stringify({ commit: prevSha, beta: "invite-only", deployId: "6b1dd852930311aa9ce10b1b", project, site: siteUrl }),
  };

  // 017: Eksik kanıtta --plan mutasyonsuz readyToDeploy: false ve missingGates döner.
  const incompletePlan = await deployClosedFunctions(["--invite-beta", "--plan"], {
    ...commonDeps,
    env: {},
    prepareAndDeploy: async () => { deployCalls += 1; },
  });
  assert.equal(deployCalls, 0);
  assert.equal(incompletePlan.readyToDeploy, false);
  assert.deepEqual(incompletePlan.missingGates, ["release-evidence"]);

  // 016: Kanıtsız --invite-beta mutasyonu dağıtım çağrısı yapmadan reddedilir.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /zorunludur/);
  assert.equal(deployCalls, 0);

  // 029: Quality okunamazken --invite-beta mutasyonu başlamaz.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    checkQuality: () => ({ status: "unreadable", reason: "GitHub Quality sonucu okunamadı; mutasyon başlatılmadı." }),
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /okunamadı/);
  assert.equal(deployCalls, 0);

  // 042: Beklenen canlı sürüm çakışmasında mutasyon başlamaz.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json", "--expected-live-commit", "d".repeat(40)], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /çakışma/);
  assert.equal(deployCalls, 0);

  // 028: checkGemini ön kontrolde okunamazsa mutasyon başlamaz.
  diagReadable = false;
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /checkGemini ön kontrolü doğrulanamadı/);
  assert.equal(deployCalls, 0);
  diagReadable = true;

  // 017 & 019: Doğru --prior-evidence + yeşil Quality ile --plan readyToDeploy: true döner.
  const plan = await deployClosedFunctions(["--invite-beta", "--plan", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: {},
    prepareAndDeploy: async () => { deployCalls += 1; },
  });
  assert.equal(deployCalls, 0);
  assert.equal(plan.readyToDeploy, true);
  assert.equal(plan.commit, headSha);
  assert.equal(plan.liveReleaseCommit, prevSha);
  assert.equal(plan.evidence.kind, "prior-invite-release");

  // 128: Ortak .env çelişkisi işlem başlamadan reddedilir.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--plan"], {
    ...commonDeps,
    hasSharedEnv: () => true,
    readEnvFile: p => p.endsWith("/.env") ? "INCAGEN_TABULAR_ANALYSIS_ENABLED=false\n" : closedEnv,
  }), /Ortak Functions ortamı/);

  // Açık onaylı --invite-beta 5 ucu birlikte dağıtır ve checkGemini değişmezliğini doğrular.
  const deployed = await deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    prepareAndDeploy: async info => {
      deployCalls += 1;
      capturedDeploy = info;
      currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: headSha })));
    },
  });
  assert.equal(deployCalls, 1);
  assert.equal(deployed.analysisEnabled, true);
  assert.equal(deployed.commitMatched, true);
  assert.equal(deployed.diagnosticStatus, "verified");
  assert.equal(deployed.diagnosticUnchanged, true);
  assert.deepEqual(capturedDeploy.targets, inviteBetaFunctions);
  assert.match(capturedDeploy.targetEnvContent, /^INCAGEN_TABULAR_ANALYSIS_ENABLED=true\n/m);
  assert.match(capturedDeploy.targetEnvContent, /^INCAGEN_NARRATIVE_PROVIDER=openai\n/m);

  // Anlık geri dönüş: INCAGEN_NARRATIVE_PROVIDER=gemini ile tek değişkenle Gemini'ye dönülür; geçersiz değer reddedilir.
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  await deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1", INCAGEN_NARRATIVE_PROVIDER: "gemini" },
    prepareAndDeploy: async info => {
      deployCalls += 1;
      capturedDeploy = info;
      currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: headSha })));
    },
  });
  assert.equal(deployCalls, 2);
  assert.match(capturedDeploy.targetEnvContent, /^INCAGEN_NARRATIVE_PROVIDER=gemini\n/m);
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1", INCAGEN_NARRATIVE_PROVIDER: "invalid" },
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /INCAGEN_NARRATIVE_PROVIDER/);
  assert.equal(deployCalls, 2);

  // 0040/031-040: Gerçek deploy kaydı okuyucusu yoksa yerel kanıttan sahte kayıt üretmez; sıfır mutasyonla reddeder.
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    fetchDeployRecord: undefined,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /Netlify dağıtım kaydı okunamadı|NETLIFY_AUTH_TOKEN/);
  assert.equal(deployCalls, 2);

  // 0040/031-040: Ön kontrol sonrası Quality CI durumu değişirse mutasyon başlamaz.
  let qualityCalls = 0;
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    checkQuality: () => {
      qualityCalls += 1;
      return qualityCalls === 1
        ? { status: "verified", workflowName: "Quality", branch: "main", commit: headSha, runId: 49038294479 }
        : { status: "unreadable", reason: "CI sonucu değişti." };
    },
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /CI sonucu değişti/);
  assert.equal(deployCalls, 2);

  // 0040/031-040: Ham bayt uyumsuzluğunda, yanlış URL'de, eksik files listesinde veya production dışı deploy bağlamında sıfır mutasyon ile reddeder.
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    fetchManifestRawByUrl: async url => ({
      rawText: url === siteUrl ? priorManifestRaw : `${priorManifestRaw} `,
      manifest: priorManifestObj,
    }),
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /ham baytları eşleşmiyor|uyuşmuyor/);
  assert.equal(deployCalls, 2);
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    fetchDeployRecord: async id => ({ site_id: "9a03e44c-44d8-4c0b-8443-91fba5b9abf9", id, context: "production", deploy_ssl_url: "https://other--incagen.netlify.app" }),
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /dağıtım URL/);
  assert.equal(deployCalls, 2);
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    fetchDeployRecord: async id => ({ site_id: "9a03e44c-44d8-4c0b-8443-91fba5b9abf9", id, context: "deploy-preview" }),
    prepareAndDeploy: async () => { deployCalls += 1; },
  }), /production/);
  assert.equal(deployCalls, 2);

  // 037: Kısmi başarısızlıkta succeeded, mismatched ve untouched sınıfları ile rollbackCommand döner.
  let partialErr;
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  try {
    await deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
      ...commonDeps,
      env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
      prepareAndDeploy: async () => {
        deployCalls += 1;
        currentInviteRecords = makeInviteRecords([
          { enabled: true, sha: headSha },
          { enabled: true, sha: headSha },
          { enabled: false, sha: prevSha },
          { enabled: true, sha: prevSha },
          { enabled: true, sha: headSha },
        ]);
        currentInviteRecords[0].serviceConfig.revision = "createAnalysis-011";
        currentInviteRecords[1].serviceConfig.revision = "prepareAnalysis-011";
        currentInviteRecords[2].serviceConfig.revision = "startAnalysis-011";
        currentInviteRecords[4].serviceConfig.revision = "getAnalysisResult-011";
        throw new Error("Simulated partial invite deploy failure");
      },
    });
  } catch (err) {
    partialErr = err;
  }
  assert.ok(partialErr?.deploySummary);
  assert.equal(partialErr.deploySummary.rollbackCommand, "INCAGEN_CLOSED_FUNCTIONS_DEPLOY=1 npm run backend:functions:deploy -- --rollback-closed");
  assert.deepEqual(partialErr.deploySummary.endpointStates.mismatched.map(e => e.name), ["startAnalysis"]);
  assert.deepEqual(partialErr.deploySummary.endpointStates.untouched.map(e => e.name), ["getAnalysisTables"]);

  // 028 post-deploy: checkGemini dağıtım sonrası okunamazsa hata verir ve sessizce verified sayılmaz.
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: prevSha })));
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "invite.json"], {
    ...commonDeps,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    prepareAndDeploy: async () => {
      diagReadable = false;
      currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: headSha })));
    },
  }), /checkGemini doğrulanamadı \(unreadable\)/);
  diagReadable = true;

  // 132: --rollback-closed açık olan createAnalysis ucunu da dört analiz ucuyla birlikte kapatır.
  currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: true, sha: headSha })));
  const rollback = await deployClosedFunctions(["--rollback-closed"], {
    ...commonDeps,
    env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
    prepareAndDeploy: async info => {
      capturedDeploy = info;
      currentInviteRecords = makeInviteRecords(inviteBetaFunctions.map(() => ({ enabled: false, sha: headSha })));
    },
  });
  assert.equal(rollback.allClosed, true);
  assert.deepEqual(capturedDeploy.targets, inviteBetaFunctions);
  assert.equal(rollback.closedEndpoints.length, 5);
});

test("supports --retention-only --invite-beta updating only deleteAnalysis & cleanupBetaAnalyses without altering createAnalysis, and blocks rollback when createAnalysis is unreadable", async () => {
  const identity = callerIdentity;
  const cleanupUri = `https://${region}-${project}.cloudfunctions.net/cleanupBetaAnalyses`;
  const openInvite = inviteBetaFunctions.map(name => ({
    name: `${revisionScope}/functions/${name}`,
    state: "ACTIVE",
    updateTime: "2026-12-13T00:00:00Z",
    serviceConfig: {
      revision: `${name}-010`,
      serviceAccountEmail: identity,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: "true",
        INCAGEN_PYTHON_WORKER_URL: origin,
        INCAGEN_BACKEND_RELEASE_SHA: prevSha,
      },
    },
  }));
  let retentionSha = prevSha;
  let captured;

  const makeRetentionRec = name => ({
    name: `${revisionScope}/functions/${name}`,
    state: "ACTIVE",
    updateTime: "2026-12-13T00:00:00Z",
    serviceConfig: {
      revision: `${name}-002`,
      uri: cleanupUri,
      serviceAccountEmail: identity,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: "false",
        INCAGEN_PYTHON_WORKER_URL: origin,
        INCAGEN_BACKEND_RELEASE_SHA: retentionSha,
      },
    },
  });

  const request = async url => {
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (url.includes("cloudscheduler")) {
      return {
        state: "ENABLED",
        schedule: "*/15 * * * *",
        timeZone: "Etc/UTC",
        httpTarget: { httpMethod: "POST", uri: cleanupUri, oidcToken: { serviceAccountEmail: identity } },
      };
    }
    if (url.includes("betaExpiresAt")) {
      return { indexConfig: { indexes: [{ state: "READY", queryScope: "COLLECTION_GROUP", fields: [{ fieldPath: "betaExpiresAt", order: "ASCENDING" }] }] } };
    }
    if (url.endsWith("/functions/deleteAnalysis")) return makeRetentionRec("deleteAnalysis");
    if (url.endsWith("/functions/cleanupBetaAnalyses")) return makeRetentionRec("cleanupBetaAnalyses");
    const open = openInvite.find(r => url.endsWith(`/functions/${r.name.split("/").at(-1)}`));
    if (open) return open;
    throw new Error(`Unexpected URL: ${url}`);
  };

  // 031-035: --retention-only --invite-beta yalnız deleteAnalysis ve cleanupBetaAnalyses dağıtır, createAnalysis değişmez.
  const plan = await deployClosedFunctions(["--retention-only", "--invite-beta", "--plan"], {
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request,
  });
  assert.equal(plan.planOnly, true);
  assert.deepEqual(plan.targets, ["deleteAnalysis", "cleanupBetaAnalyses"]);

  const deployed = await deployClosedFunctions(["--retention-only", "--invite-beta"], {
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request,
    prepareAndDeploy: async info => {
      captured = info;
      retentionSha = headSha;
    },
  });
  assert.deepEqual(captured.targets, ["deleteAnalysis", "cleanupBetaAnalyses"]);
  assert.equal(deployed.createAnalysisUnchanged, true);
  assert.equal(deployed.analysisEndpointsUnchanged, true);
  assert.equal(deployed.retention.status, "verified");
  assert.equal(deployed.retention.retentionCommit, headSha);
  assert.equal(deployed.retention.createAnalysisCommit, prevSha);

  // 036: Rollback ön kontrolünde createAnalysis okunamadığında (HTTP 503) sessizce hedeften düşmez.
  await assert.rejects(() => deployClosedFunctions(["--rollback-closed"], {
    env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request: async url => {
      if (url.endsWith("/functions/createAnalysis")) throw new Error("Google Cloud isteği reddedildi (HTTP 503).");
      return request(url);
    },
  }), /createAnalysis okunamadı/);
});

test("enforces consistent live baseline, live Netlify manifest, gh re-verification on --ci-evidence mutation, and TOCTOU re-read", async () => {
  const now = Date.parse("2026-12-14T08:00:00Z");
  const mixedSha = "d".repeat(40);
  let records = inviteBetaFunctions.map((name, idx) => ({
    name: `${revisionScope}/functions/${name}`,
    state: "ACTIVE",
    updateTime: "2026-12-14T07:00:00Z",
    serviceConfig: {
      revision: `${name}-010`,
      serviceAccountEmail: callerIdentity,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: "true",
        INCAGEN_PYTHON_WORKER_URL: origin,
        INCAGEN_BACKEND_RELEASE_SHA: idx === 2 ? mixedSha : prevSha,
      },
    },
  }));
  let manifestCommit = prevSha;
  let preflightCount = 0;
  let deployCount = 0;
  const ghCalls = [];

  const request = async url => {
    if (url.endsWith(":getIamPolicy") && url.includes("cloudresourcemanager")) return projectPolicy;
    if (url.endsWith(":getIamPolicy")) return servicePolicy;
    if (url.includes("/services/")) return makeWorker();
    if (url.endsWith("/functions/checkGemini")) return makeDiagnosticRecord(prevSha, false);
    const idx = inviteBetaFunctions.findIndex(name => url.endsWith(`/functions/${name}`));
    if (idx >= 0) {
      if (idx === 0) preflightCount += 1;
      return records[idx];
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const ciPayload = JSON.stringify({
    workflowName: "Quality",
    headBranch: "main",
    headSha,
    status: "completed",
    conclusion: "success",
    databaseId: 49241302330,
    url: "https://github.com/tarik-taskin/Incagen/actions/runs/49241302330",
  });

  const deps = {
    now,
    env: { INCAGEN_INVITE_BETA_DEPLOY: "1" },
    verifyGit: () => ({ commit: headSha }),
    readEnvFile: () => closedEnv,
    hasSharedEnv: () => false,
    request,
    fetchLiveManifest: async () => ({
      revision: { commit: manifestCommit, dirty: false },
      mode: "cloud-preview",
      flags: { tabularAnalysisEnabled: true, authOnlyPreview: false },
    }),
    readEvidenceFile: file => {
      if (file.endsWith("ci.json")) return ciPayload;
      if (file.endsWith("decision.json")) return JSON.stringify(makeCanonicalDecision());
      return JSON.stringify({ commit: prevSha, beta: "invite-only", deployId: "6b1fa9b6f897479ddc91032a", project, site: siteUrl });
    },
    runExec: (cmd, args) => {
      ghCalls.push([cmd, args]);
      return ciPayload;
    },
    prepareAndDeploy: async () => { deployCount += 1; },
  };

  // 021-022 & 026: Karışık canlı SHA'da --plan endpointCommitDrift gösterir, --ci-evidence planda gh çağırmaz, mutasyon engellenir.
  const driftPlan = await deployClosedFunctions(["--invite-beta", "--plan", "--prior-evidence", "prior.json", "--ci-evidence", "ci.json"], deps);
  assert.equal(driftPlan.baselineConsistent, false);
  assert.ok(driftPlan.missingGates.includes("inconsistent-live-baseline"));
  assert.deepEqual(driftPlan.endpointCommitDrift.map(item => item.name), ["startAnalysis"]);
  assert.equal(ghCalls.length, 0);

  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "prior.json", "--ci-evidence", "ci.json"], deps), /tutarlı baseline/);
  assert.equal(deployCount, 0);

  // Tutarlı baseline'a getir, ancak canlı Netlify manifesti uyuşmasın (020).
  records = inviteBetaFunctions.map(name => ({
    name: `${revisionScope}/functions/${name}`,
    state: "ACTIVE",
    updateTime: "2026-12-14T07:00:00Z",
    serviceConfig: {
      revision: `${name}-010`,
      serviceAccountEmail: callerIdentity,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: "true",
        INCAGEN_PYTHON_WORKER_URL: origin,
        INCAGEN_BACKEND_RELEASE_SHA: prevSha,
      },
    },
  }));
  manifestCommit = mixedSha;
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "prior.json", "--ci-evidence", "ci.json"], deps), /Netlify manifest/);
  assert.equal(deployCount, 0);

  // 024-028: Manifest uyumluysa mutasyonda --ci-evidence runId'si gh run view ile doğrulanır; TOCTOU son okumada eşzamanlı değişim yakalanır.
  manifestCommit = prevSha;
  preflightCount = 0;
  ghCalls.length = 0;
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "prior.json", "--ci-evidence", "ci.json"], {
    ...deps,
    request: async url => {
      const res = await request(url);
      // İkinci preflight okumasında (TOCTOU) revizyon değişmiş olsun.
      if (preflightCount >= 2 && url.endsWith("/functions/prepareAnalysis")) {
        return { ...res, serviceConfig: { ...res.serviceConfig, revision: "prepareAnalysis-011" } };
      }
      return res;
    },
  }), /eşzamanlı canlı yayın değişikliği/);
  assert.equal(ghCalls.length, 1);
  assert.equal(ghCalls[0][0], "gh");
  assert.deepEqual(ghCalls[0][1].slice(0, 5), ["run", "view", "49241302330", "--repo", "tarik-taskin/Incagen"]);
  assert.equal(deployCount, 0);

  // 027: GitHub Quality yeşilken worker doğrulanamazsa dağıtım başlamaz.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "prior.json", "--ci-evidence", "ci.json"], {
    ...deps,
    request: async url => {
      if (url.includes("/services/")) throw new Error("Google Cloud isteği reddedildi (HTTP 503).");
      return request(url);
    },
  }), /HTTP 503/);
  assert.equal(deployCount, 0);

  // Kanonik beta-launch-decision.json + --acceptance-evidence ile tam açılış yolu geçer.
  preflightCount = 0;
  const acceptanceJson = JSON.stringify({ gitCommit: headSha, mode: "full" });
  const acceptanceSha = await import("node:crypto").then(m => m.createHash("sha256").update(acceptanceJson, "utf8").digest("hex"));
  const decisionJson = JSON.stringify(makeCanonicalDecision({ acceptanceSha256: acceptanceSha }));
  const launched = await deployClosedFunctions(["--invite-beta", "--launch-decision", "decision.json", "--acceptance-evidence", "acc.json", "--ci-evidence", "ci.json"], {
    ...deps,
    readEvidenceFile: file => file.endsWith("acc.json") ? acceptanceJson : file.endsWith("decision.json") ? decisionJson : ciPayload,
    prepareAndDeploy: async () => {
      deployCount += 1;
      records = inviteBetaFunctions.map(name => ({
        name: `${revisionScope}/functions/${name}`,
        state: "ACTIVE",
        updateTime: "2026-12-14T08:05:00Z",
        serviceConfig: {
          revision: `${name}-011`,
          serviceAccountEmail: callerIdentity,
          environmentVariables: {
            INCAGEN_TABULAR_ANALYSIS_ENABLED: "true",
            INCAGEN_PYTHON_WORKER_URL: origin,
            INCAGEN_BACKEND_RELEASE_SHA: headSha,
          },
        },
      }));
    },
  });
  assert.equal(deployCount, 1);
  assert.equal(launched.evidence.kind, "approved-decision");
  assert.equal(launched.qualityGate.source, "gh-reverified");

  // 044 & 051: Uydurma, draft veya tek karakter tekrarlı 24×a deployId reddedilir.
  assert.throws(() => validatePriorInviteEvidence({ commit: prevSha, beta: "invite-only", deployId: "draft-fake-id", site: siteUrl }, prevSha), /hex deployId/);
  assert.throws(() => validatePriorInviteEvidence({ commit: prevSha, beta: "invite-only", deployId: "a".repeat(24), site: siteUrl }, prevSha), /hex deployId/);

  // 049: Eski yeşil koşu varken daha yeni başarısız koşu varsa reddedilir.
  const runUrlBase = "https://github.com/tarik-taskin/Incagen/actions/runs/";
  assert.throws(() => validateQualityRunEvidence([
    { workflowName: "Quality", headBranch: "main", headSha, status: "completed", conclusion: "success", databaseId: 100, url: `${runUrlBase}100` },
    { workflowName: "Quality", headBranch: "main", headSha, status: "completed", conclusion: "failure", databaseId: 101, url: `${runUrlBase}101` },
  ], headSha), /başarılı değil/);

  // 042: İlk açılışta --acceptance-evidence zorunludur.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--launch-decision", "decision.json", "--ci-evidence", "ci.json"], {
    ...deps,
    readEvidenceFile: file => file.endsWith("decision.json") ? decisionJson : ciPayload,
  }), /acceptance-evidence/);

  // 046: Manifestte eksik false bayrağı örtülü kabul edilmez.
  await assert.rejects(() => deployClosedFunctions(["--invite-beta", "--prior-evidence", "prior.json", "--ci-evidence", "ci.json"], {
    ...deps,
    fetchLiveManifest: async () => ({ revision: { commit: prevSha }, mode: "invite-beta", flags: { tabularAnalysisEnabled: true } }),
  }), /boolean alanları eksik/);
});

test("052-058: validateLiveManifestPair binds site/deploy record, rejects drafts, mismatched manifests, dirty trees, open diagnostic, and endpoint drift", () => {
  const commit = "e".repeat(40);
  const manifest = {
    mode: "cloud-preview",
    revision: { commit, dirty: false },
    flags: { tabularAnalysisEnabled: true, authOnlyPreview: false },
    files: [{ path: "index.html", sha256: "b".repeat(64) }],
  };
  const deployRecord = { site_id: "site-123", id: "6b271a4b2d005d6b23c861ea", context: "production" };
  const ok = validateLiveManifestPair({
    prodManifest: manifest,
    deployManifest: manifest,
    deployRecord,
    expectedSiteId: "site-123",
    expectedCommit: commit,
    endpointStates: [{ name: "a", enabled: true }, { name: "b", enabled: true }],
  });
  assert.equal(ok.verified, true);
  assert.equal(ok.fileCount, 1);

  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord: { ...deployRecord, context: "deploy-preview" }, expectedSiteId: "site-123", expectedCommit: commit }), /production/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: { ...manifest, files: [{ path: "index.html", sha256: "c".repeat(64) }] }, deployRecord, expectedSiteId: "site-123", expectedCommit: commit }), /eşleşmiyor/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: { ...manifest, revision: { commit } }, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedCommit: commit }), /dirty/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedCommit: commit, diagnosticEnabled: true }), /checkGemini/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedCommit: commit, endpointStates: [{ name: "a", enabled: true }, { name: "b", enabled: false }] }), /kip sapması/);

  // 0040/031-040: Boş/eksik files sözlüğü, yanlış deployId/URL ve 0 / 1 kapalı / 5 kapalı uç listeleri reddedilir.
  const dictManifest = { ...manifest, files: { "index.html": { sha256: "a".repeat(64) }, "app.js": { sha256: "b".repeat(64) } } };
  const dictOk = validateLiveManifestPair({
    prodManifest: dictManifest,
    deployManifest: dictManifest,
    deployRecord: { ...deployRecord, deploy_ssl_url: `https://${deployRecord.id}--incagen.netlify.app` },
    expectedSiteId: "site-123",
    expectedDeployId: deployRecord.id,
    expectedCommit: commit,
    expectedEndpoints: inviteBetaFunctions,
    expectedEndpointEnabled: true,
    endpointStates: inviteBetaFunctions.map(name => ({ name, enabled: true })),
  });
  assert.equal(dictOk.fileCount, 2);
  assert.throws(() => validateLiveManifestPair({ prodManifest: { ...manifest, files: {} }, deployManifest: { ...manifest, files: {} }, deployRecord, expectedSiteId: "site-123", expectedCommit: commit }), /dosya/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: { ...manifest, files: undefined }, deployManifest: { ...manifest, files: undefined }, deployRecord, expectedSiteId: "site-123", expectedCommit: commit }), /dosya/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedDeployId: "6b271a4b2d005d6b23c861eb", expectedCommit: commit }), /kimliği/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord: { ...deployRecord, deploy_ssl_url: "https://spoof--incagen.netlify.app" }, expectedSiteId: "site-123", expectedCommit: commit }), /dağıtım URL/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedCommit: commit, expectedEndpoints: inviteBetaFunctions, expectedEndpointEnabled: true, endpointStates: [] }), /uç kümesi/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedCommit: commit, expectedEndpoints: inviteBetaFunctions, expectedEndpointEnabled: true, endpointStates: [{ name: "createAnalysis", enabled: false }] }), /uç kümesi/);
  assert.throws(() => validateLiveManifestPair({ prodManifest: manifest, deployManifest: manifest, deployRecord, expectedSiteId: "site-123", expectedCommit: commit, expectedEndpoints: inviteBetaFunctions, expectedEndpointEnabled: true, endpointStates: inviteBetaFunctions.map(name => ({ name, enabled: false })) }), /beklenen kipte değil/);
});

test("0040/031-037: deployClosedFunctions --verify-manifest-pair validates live prod/deploy manifests and endpoint state through CLI", async () => {
  const commit = "f".repeat(40);
  const deployId = "6b281315c91a585e3a91b0e5";
  const manifest = {
    mode: "cloud-preview",
    revision: { commit, dirty: false },
    flags: { tabularAnalysisEnabled: true, authOnlyPreview: false },
    files: [{ path: "index.html", sha256: "a".repeat(64) }],
  };
  const makeRequest = ({ diag = "false", enabled = "true" } = {}) => async url => {
    const isDiag = url.endsWith("/checkGemini");
    return {
      state: "ACTIVE",
      serviceConfig: {
        environmentVariables: {
          INCAGEN_TABULAR_ANALYSIS_ENABLED: isDiag ? diag : enabled,
        },
      },
    };
  };
  const deps = {
    readEvidenceFile: () => JSON.stringify({
      site_id: "9a03e44c-44d8-4c0b-8443-91fba5b9abf9",
      id: deployId,
      context: "production",
      deploy_ssl_url: `https://${deployId}--incagen.netlify.app`,
    }),
    fetchManifestByUrl: async () => manifest,
    request: makeRequest(),
  };

  const ok = await deployClosedFunctions(["--verify-manifest-pair", "--deploy-record", "deploy.json", "--expected-commit", commit], deps);
  assert.equal(ok.verified, true);
  assert.equal(ok.deployId, deployId);
  assert.equal(ok.commit, commit);

  await assert.rejects(
    () => deployClosedFunctions(["--verify-manifest-pair", "--deploy-record", "deploy.json", "--expected-commit", commit], {
      ...deps,
      readEvidenceFile: () => JSON.stringify({ site_id: "9a03e44c-44d8-4c0b-8443-91fba5b9abf9", id: deployId, context: "deploy-preview" }),
    }),
    /production/,
  );

  await assert.rejects(
    () => deployClosedFunctions(["--verify-manifest-pair", "--deploy-record", "deploy.json", "--expected-commit", commit], {
      ...deps,
      fetchManifestByUrl: async url => (url.includes(deployId) ? { ...manifest, files: [{ path: "index.html", sha256: "d".repeat(64) }] } : manifest),
    }),
    /eşleşmiyor/,
  );

  // 0040/031-040: JSON içeriği aynı görünse bile ham bayt/boşluk farkı reddedilir.
  await assert.rejects(
    () => deployClosedFunctions(["--verify-manifest-pair", "--deploy-record", "deploy.json", "--expected-commit", commit], {
      ...deps,
      fetchManifestRawByUrl: async url => ({
        rawText: url.includes(deployId) ? `${JSON.stringify(manifest)}\n` : JSON.stringify(manifest),
        manifest,
      }),
    }),
    /ham baytları eşleşmiyor/,
  );
});
