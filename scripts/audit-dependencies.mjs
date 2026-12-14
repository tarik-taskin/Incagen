import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const outageCodePattern = /^(?:ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ERR_SOCKET_TIMEOUT|E50[234])$/i;
const networkStderrPattern = /\b(?:ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ECONNREFUSED|socket hang up)\b|audit endpoint returned an error/i;

// Tek bir npm audit JSON/stderr çıktısını önem düzeyine göre sınıflandırır; başlık/advisory metnindeki bare 502/503/504 sayılarını kesinti sanmaz.
export function classifyAuditResult({ exitCode, stdout = "", stderr = "" }) {
  let parsed = null;
  const trimmed = String(stdout).trim();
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
    const counts = parsed.metadata?.vulnerabilities;
    if (counts && typeof counts === "object") {
      const high = Number(counts.high ?? 0);
      const critical = Number(counts.critical ?? 0);
      const moderate = Number(counts.moderate ?? 0);
      const low = Number(counts.low ?? 0);
      const vulnerabilities = { low, moderate, high, critical, total: Number(counts.total ?? low + moderate + high + critical) };
      if (high > 0 || critical > 0) {
        return { status: "vulnerability", reason: "audit_vulnerability", vulnerabilities };
      }
      return { status: exitCode === 0 ? "clean" : "vulnerability", reason: exitCode === 0 ? "clean" : "audit_vulnerability", vulnerabilities };
    }
  }

  if (networkStderrPattern.test(String(stderr))) {
    return { status: "registry_outage", reason: "audit_registry_outage", vulnerabilities: null };
  }
  if (exitCode === 0 && !trimmed) {
    return { status: "clean", reason: "clean", vulnerabilities: { low: 0, moderate: 0, high: 0, critical: 0, total: 0 } };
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
    return { exitCode: res.status ?? 1, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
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
  const hasUnreadable = failing.some(t => t.status === "unreadable");

  let reason = "clean";
  if (hasVulnerability && (hasOutage || hasUnreadable)) reason = "audit_mixed_failure";
  else if (hasVulnerability) reason = "audit_vulnerability";
  else if (hasOutage) reason = "audit_registry_outage";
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
