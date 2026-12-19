import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classifyAuditResult, runDependencyAudit } from "./audit-dependencies.mjs";

test("classifies clean, vulnerability, registry outage, unreadable, and mixed tree failures accurately", () => {
  // 070 & 074: Temiz kök + yüksek/kritik 0 ve 5 orta önem Functions sonucu clean sayılır.
  const cleanRoot = classifyAuditResult({
    exitCode: 0,
    stdout: JSON.stringify({ metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } } }),
  });
  assert.equal(cleanRoot.status, "clean");
  assert.equal(cleanRoot.vulnerabilities.moderate, 0);

  const moderateFunctions = classifyAuditResult({
    exitCode: 0,
    stdout: JSON.stringify({ metadata: { vulnerabilities: { low: 0, moderate: 5, high: 0, critical: 0, total: 5 } } }),
  });
  assert.equal(moderateFunctions.status, "clean");
  assert.equal(moderateFunctions.vulnerabilities.moderate, 5);

  // 071: Advisory kimliği/url'i içinde 502 geçse bile geçerli JSON vulnerability olarak sınıflanır, kesinti sanılmaz.
  const advisoryWith502 = classifyAuditResult({
    exitCode: 1,
    stdout: JSON.stringify({
      vulnerabilities: { pkg: { severity: "high", via: [{ url: "https://github.com/advisories/GHSA-5024-test", title: "Issue 503" }] } },
      metadata: { vulnerabilities: { low: 0, moderate: 0, high: 1, critical: 0, total: 1 } },
    }),
  });
  assert.equal(advisoryWith502.status, "vulnerability");
  assert.equal(advisoryWith502.reason, "audit_vulnerability");

  // 072: Registry DNS/503 kesintisi ve bozuk çıktı ayrılır.
  const jsonOutage = classifyAuditResult({
    exitCode: 1,
    stdout: JSON.stringify({ error: { code: "ENOTFOUND", summary: "getaddrinfo ENOTFOUND registry.npmjs.org" } }),
  });
  assert.equal(jsonOutage.status, "registry_outage");

  const stderrOutage = classifyAuditResult({
    exitCode: 1,
    stdout: "",
    stderr: "npm error audit endpoint returned an error",
  });
  assert.equal(stderrOutage.status, "registry_outage");

  const malformed = classifyAuditResult({ exitCode: 1, stdout: "<html>gateway error</html>", stderr: "" });
  assert.equal(malformed.status, "unreadable");

  // 069 & 073: Kök kesinti verirken Functions yine de denetlenir; ikisi birden varsa audit_mixed_failure döner.
  const auditedTrees = [];
  const mixed = runDependencyAudit({
    execAudit: cwd => {
      auditedTrees.push(cwd);
      if (cwd === ".") {
        return { exitCode: 1, stdout: JSON.stringify({ error: { code: "ETIMEDOUT", summary: "request timeout" } }) };
      }
      return { exitCode: 1, stdout: JSON.stringify({ metadata: { vulnerabilities: { low: 0, moderate: 0, high: 2, critical: 0, total: 2 } } }) };
    },
  });
  assert.deepEqual(auditedTrees, [".", "functions"]);
  assert.equal(mixed.ok, false);
  assert.equal(mixed.reason, "audit_mixed_failure");
  assert.equal(mixed.trees[0].status, "registry_outage");
  assert.equal(mixed.trees[1].status, "vulnerability");
});

test("rejects empty stdout, missing/non-numeric/negative/inconsistent counts, and separates process errors/signals/timeouts", () => {
  // 041: Boş JSON çıktısı exitCode 0 olsa bile unreadable olur.
  assert.equal(classifyAuditResult({ exitCode: 0, stdout: "", stderr: "" }).status, "unreadable");
  assert.equal(classifyAuditResult({ exitCode: 0, stdout: "   \n", stderr: "" }).status, "unreadable");

  // 042: Eksik, sayısal olmayan, negatif veya toplamla tutarsız sayaçlar unreadable olur.
  for (const counts of [
    {},
    { low: 0, moderate: 0, high: "bad", critical: 0, total: 0 },
    { low: -1, moderate: 1, high: 0, critical: 0, total: 0 },
    { low: 1, moderate: 0, high: 0, critical: 0, total: 9 },
    { high: 0, critical: 0 },
  ]) {
    const res = classifyAuditResult({ exitCode: 0, stdout: JSON.stringify({ metadata: { vulnerabilities: counts } }) });
    assert.equal(res.status, "unreadable");
    assert.equal(res.reason, "audit_unreadable");
  }

  // 043: Gerçek high/critical bulgusu olmadan sıfır dışı çıkış process_error olarak ayrılır.
  const procErr = classifyAuditResult({
    exitCode: 2,
    stdout: JSON.stringify({ metadata: { vulnerabilities: { low: 0, moderate: 2, high: 0, critical: 0, total: 2 } } }),
  });
  assert.equal(procErr.status, "process_error");
  assert.equal(procErr.reason, "audit_process_error");
  assert.equal(procErr.exitCode, 2);

  // 044: Sinyal, timeout ve izin hatası yapılandırılmış kayıtta görünür.
  const signaled = classifyAuditResult({ exitCode: null, signal: "SIGTERM", stdout: "" });
  assert.equal(signaled.status, "unreadable");
  assert.equal(signaled.signal, "SIGTERM");

  const timedOut = classifyAuditResult({ exitCode: null, errorCode: "ETIMEDOUT", stdout: "" });
  assert.equal(timedOut.status, "registry_outage");
  assert.equal(timedOut.code, "ETIMEDOUT");

  const permErr = classifyAuditResult({ exitCode: null, errorCode: "EACCES", stdout: "" });
  assert.equal(permErr.status, "unreadable");
  assert.equal(permErr.code, "EACCES");
});

test("CLI entrypoint parses arguments and rejects unknown flags", () => {
  const scriptPath = fileURLToPath(new URL("./audit-dependencies.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [scriptPath, "--unknown"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Kullanım: node scripts\/audit-dependencies\.mjs/);
});
