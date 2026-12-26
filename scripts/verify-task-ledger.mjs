// TASK-0044/461-480, TASK-0045/A1 & TASK-0046/B4: Görev kabul defterinin yapısal bütünlüğünü ve ürün kabul durumunu denetler.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { pathToFileURL } from "node:url";

const ALLOWED_STATUSES = new Set([
  "verified",
  "partial",
  "needs-evidence",
  "direct-support",
  "pending",
  "defect",
  "blocked-external",
]);

const OPEN_STATUSES = [
  "pending",
  "defect",
  "partial",
  "needs-evidence",
  "direct-support",
  "blocked-external",
];

const DOC_ONLY_FILES = new Set([
  "GOAL.md",
  "GEMINI.md",
  "MEMORY.md",
  "README.md",
  "FLOW.md",
  "RULES.md",
  "AGENTS.md",
  "chat.md",
]);

const NON_EVIDENCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".css",
  ".html",
]);

const PLACEHOLDER_TEST_NAME = /^(fake|todo|tbd|none|n\/a|na|placeholder|test|dummy|stub|-|\?)$/i;
const HEX_SHA_RE = /^[0-9a-f]{7,40}$/i;
const PINNED_NETLIFY_RE = /^https:\/\/[0-9a-f]{24}--incagen\.netlify\.app\//i;

// B4: Yalnız izinli CI ve Netlify adreslerini ağ çağrısı yapmadan kabul eder.
function isTrustedEvidenceUrl(rawUrl) {
  return (
    rawUrl.startsWith("https://github.com/tarik-taskin/Incagen/actions/runs/") ||
    rawUrl.startsWith("https://incagen.netlify.app/") ||
    PINNED_NETLIFY_RE.test(rawUrl)
  );
}

// Belirtilen dosya yolunun gerçek bir koşu/kanıt artefaktı olup olmadığını ayırt eder.
function isBareNonEvidencePath(rawPath) {
  const normalized = rawPath.replace(/\\/g, "/");
  const base = basename(normalized);
  const ext = extname(base).toLowerCase();
  if (DOC_ONLY_FILES.has(base)) return true;
  if (NON_EVIDENCE_EXTENSIONS.has(ext)) return true;
  if (ext === ".md" && !normalized.includes(".incagen-local/") && !normalized.includes("artifacts/")) {
    return true;
  }
  return false;
}

// B4: Yerel test raporu (.json Vitest veya .txt log) içinde testName karşılığının gerçekten geçtiğini denetler.
function verifyTestNameInLocalReport(evPath, testName, issues, rowId) {
  const ext = extname(evPath).toLowerCase();
  if (ext !== ".json" && ext !== ".txt") return;
  let content = "";
  try {
    content = readFileSync(evPath, "utf8");
  } catch {
    return;
  }
  const tokens = testName
    .split(/[\s+,;]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 4 && !/^(and|with|for|the|passes|pass|check|verify|smoke|test)$/i.test(t));
  const testFileTokens = tokens.filter(t => /\.test\.(ts|tsx|mjs|js|py)$/i.test(t));

  if (ext === ".json") {
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      return;
    }
    if (!Array.isArray(parsed?.testResults)) return; // Manifest vb. JSON raporları için yalnız test raporlarını denetle
    const results = parsed.testResults;
    if (testFileTokens.length > 0) {
      let matchedAny = false;
      for (const fileTok of testFileTokens) {
        const hit = results.find(r => String(r.name ?? "").replace(/\\/g, "/").endsWith(fileTok.replace(/\\/g, "/")) || String(r.name ?? "").includes(basename(fileTok)));
        if (hit) {
          matchedAny = true;
          if (hit.status !== "passed") {
            issues.push({ id: rowId, code: "TEST_FAILED_IN_EVIDENCE", testName: fileTok, path: evPath });
          }
        }
      }
      if (!matchedAny) {
        issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName, path: evPath });
      }
      return;
    }
    const hay = results
      .flatMap(r => [r.name ?? "", ...(r.assertionResults ?? []).filter(a => a.status === "passed").map(a => `${a.fullName ?? ""} ${a.title ?? ""}`)])
      .join("\n")
      .toLowerCase();
    const matched = tokens.some(t => hay.includes(t.toLowerCase()));
    if (!matched) {
      issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName, path: evPath });
    }
    return;
  }

  // .txt test loglarında (test-scripts-report.txt, test-python-report.txt) somut dosya/ad eşleşmesi ara
  if (testFileTokens.length > 0) {
    const lower = content.toLowerCase();
    if (!testFileTokens.some(t => lower.includes(basename(t).toLowerCase()) || lower.includes(t.replace(/\.test\.(mjs|js|ts|tsx|py)$/i, "").toLowerCase()))) {
      issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName, path: evPath });
    }
  }
}

// Git geçmişinde commit SHA varlığını yerel olarak denetler.
function defaultCheckGitCommit(sha) {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Beklenen ID dosyasını JSON dizisi, { ids } nesnesi veya satır bazlı metin olarak yükler.
function loadExpectedIdsFile(filePath) {
  const content = readFileSync(filePath, "utf8").trim();
  if (!content) return [];
  if (content.startsWith("[") || content.startsWith("{")) {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) return parsed.map(String);
    if (Array.isArray(parsed?.ids)) return parsed.ids.map(String);
    return [];
  }
  return content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

// Bir defter JSON'ını doğrulayıp yapısal bütünlük ile ürün kabul sonuçlarını ayrı döndürür.
export function verifyTaskLedger(
  ledgerPath,
  {
    checkExists = existsSync,
    getSize = p => statSync(p).size,
    expectedIds = null,
    checkGitCommit = null,
    checkReportContents = true,
  } = {},
) {
  const raw = readFileSync(ledgerPath, "utf8");
  const doc = JSON.parse(raw);
  const rows = Array.isArray(doc) ? doc : (doc.rows ?? doc.items ?? []);
  const issues = [];
  const seenIds = new Set();
  const actualCounts = {};

  if (!Array.isArray(rows) || rows.length === 0) {
    issues.push({ id: null, code: "EMPTY_LEDGER" });
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row.id !== "string" || row.id.trim() === "") {
      issues.push({ id: null, code: "MISSING_ID" });
      continue;
    }
    const id = row.id.trim();
    if (seenIds.has(id)) issues.push({ id, code: "DUPLICATE_ID" });
    seenIds.add(id);

    const status = typeof row.status === "string" ? row.status.trim() : "";
    if (!ALLOWED_STATUSES.has(status)) {
      issues.push({ id, code: "INVALID_STATUS", status: row.status ?? null });
    }
    actualCounts[status || "unknown"] = (actualCounts[status || "unknown"] ?? 0) + 1;

    const ev = typeof row.evidencePath === "string" ? row.evidencePath.trim() : "";
    const testName = typeof row.testName === "string" ? row.testName.trim() : "";
    let evIsLocalExisting = false;

    if (ev.length > 0) {
      if (ev.includes("ledger.json")) {
        issues.push({ id, code: "SELF_LEDGER_EVIDENCE" });
      } else if (ev.startsWith("http://") || ev.startsWith("https://")) {
        if (status === "verified" && !isTrustedEvidenceUrl(ev)) {
          issues.push({ id, code: "UNTRUSTED_EVIDENCE_URL", path: ev });
        }
      } else if (!checkExists(ev)) {
        issues.push({ id, code: "MISSING_EVIDENCE_PATH", path: ev });
      } else if (getSize(ev) === 0) {
        issues.push({ id, code: "EMPTY_EVIDENCE_FILE", path: ev });
      } else if (status === "verified" && isBareNonEvidencePath(ev)) {
        issues.push({ id, code: "NON_EVIDENCE_PATH", path: ev });
      } else {
        evIsLocalExisting = true;
      }
    } else if (status === "verified") {
      issues.push({ id, code: "VERIFIED_MISSING_EVIDENCE_PATH" });
    }

    if (status === "verified") {
      const expectedText = typeof row.expected === "string" ? row.expected.trim() : "";
      if (expectedText.length < 5) {
        issues.push({ id, code: "VERIFIED_MISSING_EXPECTED" });
      }
      const actualText = typeof row.actual === "string" ? row.actual.trim() : "";
      if (actualText.length < 5) {
        issues.push({ id, code: "VERIFIED_MISSING_ACTUAL" });
      }

      if (!row.codeLocation || String(row.codeLocation).trim() === "") {
        issues.push({ id, code: "VERIFIED_MISSING_CODE_LOCATION" });
      } else {
        const parts = String(row.codeLocation).split(/[,;]/).map(s => s.trim()).filter(Boolean);
        if (parts.length > 0 && parts.every(p => DOC_ONLY_FILES.has(basename(p)))) {
          issues.push({ id, code: "NON_CODE_LOCATION", path: String(row.codeLocation) });
        }
        for (const part of parts) {
          if (!checkExists(part)) {
            issues.push({ id, code: "MISSING_CODE_LOCATION", path: part });
          }
        }
      }

      if (!testName) {
        issues.push({ id, code: "VERIFIED_MISSING_TEST_NAME" });
      } else if (PLACEHOLDER_TEST_NAME.test(testName)) {
        issues.push({ id, code: "PLACEHOLDER_TEST_NAME", testName });
      } else if (checkReportContents && evIsLocalExisting) {
        verifyTestNameInLocalReport(ev, testName, issues, id);
      }

      const commit = typeof row.commit === "string" ? row.commit.trim() : "";
      if (!commit) {
        issues.push({ id, code: "VERIFIED_MISSING_COMMIT" });
      } else if (!HEX_SHA_RE.test(commit)) {
        issues.push({ id, code: "INVALID_COMMIT_SHA", commit });
      } else if (typeof checkGitCommit === "function" && !checkGitCommit(commit)) {
        issues.push({ id, code: "UNKNOWN_COMMIT_SHA", commit });
      }
    }
  }

  if (expectedIds !== null) {
    const expectedSet = expectedIds instanceof Set ? expectedIds : new Set(expectedIds);
    for (const id of expectedSet) {
      if (!seenIds.has(id)) issues.push({ id, code: "MISSING_EXPECTED_ID" });
    }
    for (const id of seenIds) {
      if (!expectedSet.has(id)) issues.push({ id, code: "UNEXPECTED_ID" });
    }
  }

  let summaryMatches = true;
  if (doc.summary?.counts) {
    const expectedKeys = new Set([...Object.keys(doc.summary.counts), ...Object.keys(actualCounts)]);
    for (const k of expectedKeys) {
      if ((doc.summary.counts[k] ?? 0) !== (actualCounts[k] ?? 0)) {
        summaryMatches = false;
        issues.push({
          id: null,
          code: "SUMMARY_COUNT_MISMATCH",
          status: k,
          expected: doc.summary.counts[k] ?? 0,
          actual: actualCounts[k] ?? 0,
        });
      }
    }
  }

  const structuralOk = issues.length === 0;
  const openCount = OPEN_STATUSES.reduce((sum, key) => sum + (actualCounts[key] ?? 0), 0);
  const productAccepted = structuralOk && (actualCounts.verified ?? 0) > 0 && openCount === 0;

  return {
    ok: structuralOk,
    structuralOk,
    productAccepted,
    openCount,
    totalRows: Array.isArray(rows) ? rows.length : 0,
    uniqueIds: seenIds.size,
    counts: actualCounts,
    summaryMatches,
    issues,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  let target = "";
  let expectedIdsPath = "";
  let requireAccepted = false;
  let noGitCheck = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--expected-ids") {
      expectedIdsPath = args[i + 1] ?? "";
      i += 1;
    } else if (arg === "--require-accepted") {
      requireAccepted = true;
    } else if (arg === "--no-git-check") {
      noGitCheck = true;
    } else if (!target) {
      target = arg;
    }
  }

  if (!target) {
    console.error("Usage: node scripts/verify-task-ledger.mjs <ledger.json> [--expected-ids <file>] [--require-accepted] [--no-git-check]");
    process.exit(2);
  }

  const expectedIds = expectedIdsPath ? loadExpectedIdsFile(expectedIdsPath) : null;
  const result = verifyTaskLedger(target, {
    expectedIds,
    checkGitCommit: noGitCheck ? null : defaultCheckGitCommit,
  });
  console.log(JSON.stringify({
    ok: result.ok,
    structuralOk: result.structuralOk,
    productAccepted: result.productAccepted,
    openCount: result.openCount,
    totalRows: result.totalRows,
    uniqueIds: result.uniqueIds,
    counts: result.counts,
    summaryMatches: result.summaryMatches,
    issueCount: result.issues.length,
  }, null, 2));
  if (!result.structuralOk || (requireAccepted && !result.productAccepted)) {
    console.log("First 10 issues:", JSON.stringify(result.issues.slice(0, 10), null, 2));
    process.exit(1);
  }
}
