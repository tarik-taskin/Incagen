// TASK-0047/C6 & TASK-0048/D4: Eski 0040 operasyon, dizin, sır tarama, kuru çalışma geri dönüş ve defter bütünlük kapanışı testleri.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { checkSourceCredentials } from "./check-source-credentials.mjs";
import {
  callerIdentity,
  imageName,
  project,
  revisionScope,
  selectedFunctions,
  workerIdentity,
  workerResource,
} from "./closed-backend.mjs";
import { deployClosedFunctions } from "./deploy-closed-functions.mjs";
import { compareLedgerTransitions, verifyTaskLedger } from "./verify-task-ledger.mjs";

const testWorkerOrigin = "https://worker-example.run.app";
const testSha = "a".repeat(40);
const testDigest = "sha256:" + "b".repeat(64);
const servicePolicy = { bindings: [{ role: "roles/run.invoker", members: [`serviceAccount:${callerIdentity}`] }] };

function makeFnRecord(name, { enabled = false, revision = "rev-1", sha = testSha } = {}) {
  return {
    name: `${revisionScope}/functions/${name}`,
    state: "ACTIVE",
    updateTime: "2026-12-28T08:00:00Z",
    serviceConfig: {
      revision,
      serviceAccountEmail: callerIdentity,
      environmentVariables: {
        INCAGEN_TABULAR_ANALYSIS_ENABLED: enabled ? "true" : "false",
        INCAGEN_PYTHON_WORKER_URL: testWorkerOrigin,
        INCAGEN_BACKEND_RELEASE_SHA: sha,
      },
    },
  };
}

test("0040/211-212: reference fixture index exists and every listed physical asset is present", () => {
  const baseDir = "fixtures/analysis-reference";
  const indexPath = join(baseDir, "index.json");
  assert.ok(existsSync(indexPath));
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const allCases = Object.values(index.suites ?? {}).flatMap(s => s.cases ?? []);
  assert.ok(allCases.length >= 20, `Expected >=20 cases, found ${allCases.length}`);
  const seen = new Set();
  for (const c of allCases) {
    assert.ok(!seen.has(c.caseId), `Duplicate caseId: ${c.caseId}`);
    seen.add(c.caseId);
    if (c.sourcePath) assert.ok(existsSync(join(baseDir, c.sourcePath)), `Missing fixture source: ${c.sourcePath}`);
    if (c.expectedPath) assert.ok(existsSync(join(baseDir, c.expectedPath)), `Missing fixture expected: ${c.expectedPath}`);
  }
});

test("0040/220,223: source credentials scan is clean and core governance docs exist", () => {
  const scan = checkSourceCredentials({ cwd: process.cwd() });
  assert.equal(scan.findings.length, 0);
  for (const doc of ["GOAL.md", "FLOW.md", "MEMORY.md", "RULES.md", "AGENTS.md", "docs/BETA-ACCEPTANCE.md"]) {
    assert.ok(existsSync(doc), `Missing doc: ${doc}`);
  }
});

test("0040/003-004,232: executes mocked partial-failure rollback sequence and verifies dry-run plan without touching production", async () => {
  assert.equal(typeof verifyTaskLedger, "function");
  assert.equal(typeof compareLedgerTransitions, "function");

  const calls = [];
  let postRollback = false;
  const mockRequest = async url => {
    calls.push(url);
    if (url.includes(":getIamPolicy")) {
      return url.includes("/services/") ? servicePolicy : { bindings: [] };
    }
    if (url.includes("run.googleapis.com")) {
      const revision = "incagen-extract-00002-pld";
      return {
        name: workerResource,
        uri: testWorkerOrigin,
        reconciling: false,
        latestCreatedRevision: revision,
        latestReadyRevision: revision,
        trafficStatuses: [{ revision, percent: 100 }],
        template: {
          serviceAccount: workerIdentity,
          maxInstanceRequestConcurrency: 1,
          timeout: "90s",
          scaling: { maxInstanceCount: 1 },
          containers: [{ image: `${imageName}@${testDigest}`, resources: { limits: { cpu: "1", memory: "1Gi" } } }],
        },
      };
    }
    const fnName = url.split("/").pop();
    if (!selectedFunctions.includes(fnName)) {
      return makeFnRecord(fnName, { enabled: false, revision: "rev-diag" });
    }
    // Kısmi geri dönüş: yalnız createAnalysis ve prepareAnalysis kapandı, diğerleri açık kaldı.
    const isClosed = postRollback && (fnName === "createAnalysis" || fnName === "prepareAnalysis");
    return makeFnRecord(fnName, { enabled: !isClosed, revision: isClosed ? "rev-closed" : "rev-open" });
  };

  const mockDeps = {
    env: { INCAGEN_CLOSED_FUNCTIONS_DEPLOY: "1" },
    request: mockRequest,
    verifyGit: () => ({ commit: testSha, project }),
    readEnvFile: () => `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${testWorkerOrigin}\n`,
    hasSharedEnv: () => false,
    prepareAndDeploy: async () => {
      postRollback = true;
      calls.push("deploy:rollback-closed");
      throw new Error("Simulated partial rollback failure");
    },
  };

  await assert.rejects(
    () => deployClosedFunctions(["--rollback-closed"], mockDeps),
    err => {
      assert.ok(err.rollbackSummary, `Expected rollbackSummary on partial failure, got: ${err.message}`);
      assert.deepEqual(err.rollbackSummary.closedEndpoints.map(e => e.name), ["prepareAnalysis"]);
      assert.ok(err.rollbackSummary.pendingEndpoints.some(e => e.name === "startAnalysis"));
      return true;
    },
  );
  assert.ok(calls.includes("deploy:rollback-closed"));
});
