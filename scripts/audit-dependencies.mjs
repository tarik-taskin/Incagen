import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const outageCodePattern = /^(?:ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ERR_SOCKET_TIMEOUT|E50[234])$/i;
const networkStderrPattern = /\b(?:ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ECONNREFUSED|socket hang up)\b|audit endpoint returned an error/i;

// Sayacın geçerli, sonlu ve negatif olmayan tam sayı olduğunu doğrular.
function isSafeCount(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

// npm audit metadata.vulnerabilities nesnesini sıkı şema ve toplam tutarlılığıyla doğrular.
function parseVulnerabilityCounts(counts) {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return null;
  const required = ["low", "moderate", "high", "critical", "total"];
  if (!required.every(key => Object.hasOwn(counts, key) && isSafeCount(counts[key]))) return null;
  const hasInfo = Object.hasOwn(counts, "info");
  if (hasInfo && !isSafeCount(counts.info)) return null;
  const info = hasInfo ? counts.info : 0;
  const expectedTotal = info + counts.low + counts.moderate + counts.high + counts.critical;
  if (counts.total !== expectedTotal) return null;
  return {
    low: counts.low,
    moderate: counts.moderate,
    high: counts.high,
    critical: counts.critical,
    total: counts.total,
  };
}

// Tek bir npm audit JSON/stderr çıktısını önem düzeyine göre sınıflandırır; boş veya bozuk çıktı asla clean olmaz.
export function classifyAuditResult({ exitCode, stdout = "", stderr = "", signal = null, errorCode = null }) {
  if (errorCode && outageCodePattern.test(String(errorCode))) {
    return { status: "registry_outage", reason: "audit_registry_outage", vulnerabilities: null, code: String(errorCode), ...(signal ? { signal } : {}) };
  }
  if (signal || errorCode) {
    return {
      status: "unreadable",
      reason: "audit_unreadable",
      vulnerabilities: null,
      ...(errorCode ? { code: String(errorCode) } : {}),
      ...(signal ? { signal: String(signal) } : {}),
    };
  }

  let parsed = null;
  const trimmed = String(stdout).trim();
  if (!trimmed) {
    if (networkStderrPattern.test(String(stderr))) {
      return { status: "registry_outage", reason: "audit_registry_outage", vulnerabilities: null };
    }
    return { status: "unreadable", reason: "audit_unreadable", vulnerabilities: null };
  }

  if (trimmed.startsWith("{")) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const err = parsed.error;
    if (err && typeof err === "object") {
      const code = String(err.code ?? "");
      const summary = String(err.summary ?? err.detail ?? "");
      if (outageCodePattern.test(code) || networkStderrPattern.test(summary)) {
        return { status: "registry_outage", reason: "audit_registry_outage", vulnerabilities: null, code: code || null };
      }
      return { status: "unreadable", reason: "audit_unreadable", vulnerabilities: null, code: code || null };
    }
    const vulnerabilities = parseVulnerabilityCounts(parsed.metadata?.vulnerabilities);
    if (!vulnerabilities) {
      return { status: "unreadable", reason: "audit_unreadable", vulnerabilities: null };
    }
    if (vulnerabilities.high > 0 || vulnerabilities.critical > 0) {
      return { status: "vulnerability", reason: "audit_vulnerability", vulnerabilities };
    }
    if (exitCode !== 0) {
      return { status: "process_error", reason: "audit_process_error", vulnerabilities, exitCode };
    }
    return { status: "clean", reason: "clean", vulnerabilities };
  }

  if (networkStderrPattern.test(String(stderr))) {
    return { status: "registry_outage", reason: "audit_registry_outage", vulnerabilities: null };
  }
  return { status: "unreadable", reason: "audit_unreadable", vulnerabilities: null };
}

// Kök ve functions bağımlılık ağaçlarını birbirinden bağımsız denetler; kısa devre yapmaz.
export function runDependencyAudit(deps = {}) {
  const execAudit = deps.execAudit ?? (cwd => {
    const res = spawnSync("npm", ["audit", "--omit=dev", "--audit-level=high", "--json"], {
      cwd,
      encoding: "utf8",
      timeout: 60_000,
    });
    return {
      exitCode: res.status ?? 1,
      stdout: res.stdout ?? "",
      stderr: res.stderr ?? "",
      signal: res.signal ?? null,
      errorCode: res.error?.code ?? null,
    };
  });

  const trees = (deps.targets ?? [
    { name: "root", cwd: "." },
    { name: "functions", cwd: "functions" },
  ]).map(target => ({
    name: target.name,
    ...classifyAuditResult(execAudit(target.cwd)),
  }));

  const failing = trees.filter(t => t.status !== "clean");
  const hasVulnerability = failing.some(t => t.status === "vulnerability");
  const hasOutage = failing.some(t => t.status === "registry_outage");
  const hasProcessError = failing.some(t => t.status === "process_error");
  const hasUnreadable = failing.some(t => t.status === "unreadable");

  let reason = "clean";
  if (hasVulnerability && (hasOutage || hasUnreadable || hasProcessError)) reason = "audit_mixed_failure";
  else if (hasVulnerability) reason = "audit_vulnerability";
  else if (hasOutage) reason = "audit_registry_outage";
  else if (hasProcessError) reason = "audit_process_error";
  else if (hasUnreadable) reason = "audit_unreadable";

  return {
    ok: failing.length === 0,
    reason,
    trees,
  };
}

function parseCliArgs(args) {
  let summaryFile;
  let githubOutput;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--summary-file" && args[i + 1]) {
      summaryFile = args[i + 1];
      i += 1;
    } else if (args[i] === "--github-output" && args[i + 1]) {
      githubOutput = args[i + 1];
      i += 1;
    } else {
      throw new Error("Kullanım: node scripts/audit-dependencies.mjs [--summary-file <dosya>] [--github-output <dosya>]");
    }
  }
  return { summaryFile, githubOutput };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { summaryFile, githubOutput } = parseCliArgs(process.argv.slice(2));
  const report = runDependencyAudit();
  if (summaryFile) {
    const lines = [
      "## Dependency Audit",
      "",
      `Overall: \`${report.reason}\``,
      "",
      "| Tree | Status | High | Critical | Moderate |",
      "| --- | --- | --- | --- | --- |",
      ...report.trees.map(t => `| ${t.name} | \`${t.status}\` | ${t.vulnerabilities?.high ?? "-"} | ${t.vulnerabilities?.critical ?? "-"} | ${t.vulnerabilities?.moderate ?? "-"} |`),
      "",
    ];
    appendFileSync(summaryFile, lines.join("\n"), "utf8");
  }
  if (githubOutput && !report.ok) {
    appendFileSync(githubOutput, `reason=${report.reason}\n`, "utf8");
  }
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
