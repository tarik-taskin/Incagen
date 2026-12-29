// TASK-0044/461-480, TASK-0045/A1, TASK-0046/B4 & TASK-0047/C5:
// Görev kabul defterinin yapısal bütünlüğünü, tüm test başlıklarını/ortam etiketlerini ve sürüm geçiş farkını denetler.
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
const INVALID_VERIFIED_ENV_RE = /^(|pending|tbd|todo|unknown|n\/a|na|-|\?)$/i;
const STOPWORD_TOKEN_RE = /^(and|with|for|the|that|this|from|into|when|passes|pass|passed|check|verify|smoke|test|tests|suite|file|files|all|ok|true|false)$/i;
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

// testName dizesini "+" / ";" / "," ile çoklu test kalemlerine böler.
function splitTestSpecs(testName) {
  return testName
    .split(/\s*(?:\+|;|,)\s*/)
    .map(part => part.trim())
    .filter(Boolean);
}

// Bir test dosya adının Vitest JSON sonucundaki tam yol ile eşleşip eşleşmediğini kontrol eder.
function matchesTestFile(resultName, token) {
  const normRes = String(resultName ?? "").replace(/\\/g, "/").toLowerCase();
  const normTok = token.replace(/\\/g, "/").toLowerCase();
  return normRes.endsWith(normTok) || basename(normRes) === basename(normTok);
}

// C5: Yerel test raporunda listelenen TÜM test dosyalarının ve belirtilen tam başlıkların atlanmadan geçtiğini denetler.
function verifyTestNameInLocalReport(evPath, testName, issues, rowId) {
  const ext = extname(evPath).toLowerCase();
  if (ext !== ".json" && ext !== ".txt") return;
  let content = "";
  try {
    content = readFileSync(evPath, "utf8");
  } catch {
    return;
  }

  const specs = splitTestSpecs(testName);
  const fileTokenRe = /[A-Za-z0-9_./-]+\.test\.(?:tsx|ts|jsx|mjs|js|py)\b/gi;

  if (ext === ".json") {
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      return;
    }
    if (!Array.isArray(parsed?.testResults)) return; // Manifest vb. JSON raporları atlanır.
    const results = parsed.testResults;
    let verifiedSpecCount = 0;

    for (const spec of specs) {
      // "dosya.test.ts::tam test başlığı" biçimini destekler.
      const [leftPart, explicitTitle] = spec.split("::").map(s => s.trim());
      const fileTokens = [...(leftPart.match(fileTokenRe) ?? [])];

      if (fileTokens.length > 0) {
        verifiedSpecCount += fileTokens.length;
        for (const fileTok of fileTokens) {
          const hit = results.find(r => matchesTestFile(r.name, fileTok));
          if (!hit) {
            issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName: fileTok, path: evPath });
            continue;
          }
          const assertions = Array.isArray(hit.assertionResults) ? hit.assertionResults : [];
          const hasFailed = hit.status !== "passed" || assertions.some(a => a.status === "failed");
          if (hasFailed) {
            issues.push({ id: rowId, code: "TEST_FAILED_IN_EVIDENCE", testName: fileTok, path: evPath });
            continue;
          }
          const passedAssertions = assertions.filter(a => a.status === "passed");
          const skippedAssertions = assertions.filter(a => a.status === "skipped" || a.status === "pending" || a.status === "todo");

          if (explicitTitle) {
            const needle = explicitTitle.toLowerCase();
            const titleHit = assertions.find(a =>
              String(a.fullName ?? "").toLowerCase().includes(needle) ||
              String(a.title ?? "").toLowerCase().includes(needle),
            );
            if (!titleHit) {
              issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName: spec, path: evPath });
            } else if (titleHit.status === "skipped" || titleHit.status === "pending" || titleHit.status === "todo") {
              issues.push({ id: rowId, code: "TEST_SKIPPED_IN_EVIDENCE", testName: spec, path: evPath });
            } else if (titleHit.status !== "passed") {
              issues.push({ id: rowId, code: "TEST_FAILED_IN_EVIDENCE", testName: spec, path: evPath });
            }
          } else {
            if (assertions.length > 0 && passedAssertions.length === 0) {
              issues.push({ id: rowId, code: "TEST_SKIPPED_IN_EVIDENCE", testName: fileTok, path: evPath });
            } else if (assertions.length > 0 && skippedAssertions.length > 0) {
              issues.push({ id: rowId, code: "TEST_SKIPPED_IN_EVIDENCE", testName: fileTok, path: evPath });
            }
          }
        }
        continue;
      }

      // Dosya adı içermeyen kalemlerde ortak/genel sözcük eşleşmesi kabul edilmez; tam başlık aranır.
      const meaningfulTokens = spec
        .split(/\s+/)
        .map(t => t.trim())
        .filter(t => t.length >= 4 && !STOPWORD_TOKEN_RE.test(t));
      if (meaningfulTokens.length === 0) {
        issues.push({ id: rowId, code: "NON_SPECIFIC_TEST_NAME", testName: spec, path: evPath });
        continue;
      }
      verifiedSpecCount += 1;
      const specNeedle = spec.toLowerCase();
      const allAssertions = results.flatMap(r => Array.isArray(r.assertionResults) ? r.assertionResults : []);
      const exactHit = allAssertions.find(a =>
        String(a.fullName ?? "").toLowerCase() === specNeedle ||
        String(a.title ?? "").toLowerCase() === specNeedle ||
        (specNeedle.length >= 12 && (
          String(a.fullName ?? "").toLowerCase().includes(specNeedle) ||
          String(a.title ?? "").toLowerCase().includes(specNeedle)
        )),
      );
      if (!exactHit) {
        issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName: spec, path: evPath });
      } else if (exactHit.status === "skipped" || exactHit.status === "pending" || exactHit.status === "todo") {
        issues.push({ id: rowId, code: "TEST_SKIPPED_IN_EVIDENCE", testName: spec, path: evPath });
      } else if (exactHit.status !== "passed") {
        issues.push({ id: rowId, code: "TEST_FAILED_IN_EVIDENCE", testName: spec, path: evPath });
      }
    }

    if (verifiedSpecCount === 0) {
      issues.push({ id: rowId, code: "NON_SPECIFIC_TEST_NAME", testName, path: evPath });
    }
    return;
  }

  // .txt raporlarında listelenen TÜM test dosya adlarını ve varsa açık başlıkları doğrular.
  const lower = content.toLowerCase();
  const lines = content.split(/\r?\n/);
  const allFileTokens = specs.flatMap(s => [...(s.match(fileTokenRe) ?? [])]);
  for (const fileTok of allFileTokens) {
    const base = basename(fileTok).toLowerCase();
    const stem = base.replace(/\.test\.(mjs|js|ts|tsx|py)$/i, "");
    const matchingLines = lines.filter(l => {
      const ll = l.toLowerCase();
      return ll.includes(base) || (stem.length >= 6 && ll.includes(stem));
    });
    if (matchingLines.length === 0) {
      issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName: fileTok, path: evPath });
    } else if (matchingLines.some(l => /(^|\s)(FAIL|FAILED|×|✖)(\s|$)/i.test(l))) {
      issues.push({ id: rowId, code: "TEST_FAILED_IN_EVIDENCE", testName: fileTok, path: evPath });
    }
  }
  if (allFileTokens.length === 0) {
    const specificTerms = specs.filter(s => s.length >= 8 && !STOPWORD_TOKEN_RE.test(s));
    if (specificTerms.length === 0) {
      issues.push({ id: rowId, code: "NON_SPECIFIC_TEST_NAME", testName, path: evPath });
    } else {
      for (const term of specificTerms) {
        if (!lower.includes(term.toLowerCase())) {
          issues.push({ id: rowId, code: "TEST_NOT_FOUND_IN_EVIDENCE", testName: term, path: evPath });
        }
      }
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

// C5: İki görev defterinin gerçek durum geçişlerini tekil ID üzerinden hesaplar (çift sayım yok).
export function compareLedgerTransitions(prevLedgerPath, nextLedgerPath) {
  const loadRows = filePath => {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    return Array.isArray(parsed) ? parsed : (parsed.rows ?? parsed.items ?? []);
  };
  const prevRows = loadRows(prevLedgerPath);
  const nextRows = loadRows(nextLedgerPath);
  const prevMap = new Map(prevRows.map(r => [String(r.id).trim(), String(r.status).trim()]));
  const nextMap = new Map(nextRows.map(r => [String(r.id).trim(), String(r.status).trim()]));

  const isOpen = status => OPEN_STATUSES.includes(status);
  const transitionsByPair = {};
  let transitionCount = 0;
  let closedToVerified = 0;
  let reopenedFromVerified = 0;
  let addedIds = 0;
  let removedIds = 0;

  for (const [id, nextStatus] of nextMap.entries()) {
    if (!prevMap.has(id)) {
      addedIds += 1;
      continue;
    }
    const prevStatus = prevMap.get(id);
    if (prevStatus !== nextStatus) {
      transitionCount += 1;
      const pair = `${prevStatus}->${nextStatus}`;
      transitionsByPair[pair] = (transitionsByPair[pair] ?? 0) + 1;
      if (isOpen(prevStatus) && nextStatus === "verified") closedToVerified += 1;
      if (prevStatus === "verified" && isOpen(nextStatus)) reopenedFromVerified += 1;
    }
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) removedIds += 1;
  }

  const openPrev = [...prevMap.values()].filter(isOpen).length;
  const openNext = [...nextMap.values()].filter(isOpen).length;

  return {
    totalPrev: prevMap.size,
    totalNext: nextMap.size,
    openPrev,
    openNext,
    netOpenChange: openNext - openPrev,
    transitionCount,
    closedToVerified,
    reopenedFromVerified,
    addedIds,
    removedIds,
    transitionsByPair,
  };
}

// D5 & E5: Baştaki 3 veya 4 haneli görev ID önekini ("0047/001: ...", "0049/0001 - ...") soyar.
export function normalizeActualTemplate(rawText) {
  return String(rawText ?? "")
    .trim()
    .replace(/^\d{4}\/\d{3,4}(?:\s*[-–—:]\s*|\s+)/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

// E5 & P0-4: actual metninden ID önekini, aynen kopyalanan expected metnini ve paket/vaka/sıra kalıplarını çıkarır.
export function normalizeActualWithoutExpected(rawActual, rawExpected) {
  let normActual = normalizeActualTemplate(rawActual);
  const normExpected = String(rawExpected ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (normExpected && normExpected.length >= 6) {
    normActual = normActual.split(normExpected).join("<expected>");
  }
  return normActual
    .replace(/\bpaket\s+\d+\b/gi, "paket <n>")
    .replace(/\bvaka\s+[a-z0-9_-]+\b/gi, "vaka <c>")
    .replace(/\b(?:senaryo|örnek|ornek|tur|dalga|adim|adım|case|run|step|batch)\s+#?\d+\b/gi, "<seq>")
    .replace(/#\d+\b/g, "#<n>")
    .replace(/\bv\d+\b/gi, "v<n>")
    .replace(/\(\s*(?:uygulama|sınır(?:\s+durumu)?|sinir(?:\s+durumu)?|doğrulama|dogrulama|kabul|kalite|regresyon|edge|verify)\s*,\s*vaka\s+<c>\s*,\s*#<n>\s*\)/gi, "(<role>, vaka <c>, #<n>)")
    .replace(/\b\d{4}\/\d{3,4}\b/g, "<id>")
    .replace(/\s+/g, " ")
    .trim();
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
    maxTemplateRepeat = Infinity,
    maxStrippedTemplateRepeat = Infinity,
  } = {},
) {
  const raw = readFileSync(ledgerPath, "utf8");
  const doc = JSON.parse(raw);
  const rows = Array.isArray(doc) ? doc : (doc.rows ?? doc.items ?? []);
  const issues = [];
  const seenIds = new Set();
  const actualCounts = {};
  const actualTextCounts = new Map();
  const templateCounts = new Map();
  const strippedTemplateCounts = new Map();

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
      } else {
        actualTextCounts.set(actualText, (actualTextCounts.get(actualText) ?? 0) + 1);
        const tpl = normalizeActualTemplate(actualText);
        if (tpl.length > 0) {
          templateCounts.set(tpl, (templateCounts.get(tpl) ?? 0) + 1);
        }
        const strippedTpl = normalizeActualWithoutExpected(actualText, expectedText);
        if (strippedTpl.length > 0) {
          strippedTemplateCounts.set(strippedTpl, (strippedTemplateCounts.get(strippedTpl) ?? 0) + 1);
        }
      }

      // C5: Doğrulanmış satırda bekleyen/boş ortam etiketi kabul edilmez.
      const envText = typeof row.env === "string" ? row.env.trim() : "";
      if (INVALID_VERIFIED_ENV_RE.test(envText)) {
        issues.push({ id, code: "INVALID_VERIFIED_ENV", env: row.env ?? null });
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

  const repeatedActualMax = actualTextCounts.size > 0 ? Math.max(...actualTextCounts.values()) : 0;
  const repeatedActualGroups = [...actualTextCounts.values()].filter(c => c > 1).length;
  const repeatedTemplateMax = templateCounts.size > 0 ? Math.max(...templateCounts.values()) : 0;
  const repeatedTemplateGroups = [...templateCounts.values()].filter(c => c > 1).length;
  const repeatedStrippedTemplateMax = strippedTemplateCounts.size > 0 ? Math.max(...strippedTemplateCounts.values()) : 0;
  const repeatedStrippedTemplateGroups = [...strippedTemplateCounts.values()].filter(c => c > 1).length;
  if (Number.isFinite(maxTemplateRepeat) && repeatedTemplateMax > maxTemplateRepeat) {
    issues.push({
      id: null,
      code: "REPEATED_ACTUAL_TEMPLATE",
      repeatedTemplateMax,
      maxTemplateRepeat,
    });
  }
  if (Number.isFinite(maxStrippedTemplateRepeat) && repeatedStrippedTemplateMax > maxStrippedTemplateRepeat) {
    issues.push({
      id: null,
      code: "REPEATED_STRIPPED_TEMPLATE",
      repeatedStrippedTemplateMax,
      maxStrippedTemplateRepeat,
    });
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
    repeatedActualGroups,
    repeatedActualMax,
    repeatedTemplateGroups,
    repeatedTemplateMax,
    repeatedStrippedTemplateGroups,
    repeatedStrippedTemplateMax,
    issues,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  let target = "";
  let expectedIdsPath = "";
  let diffFromPath = "";
  let maxTemplateRepeat = Infinity;
  let maxStrippedTemplateRepeat = Infinity;
  let requireAccepted = false;
  let noGitCheck = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--expected-ids") {
      expectedIdsPath = args[i + 1] ?? "";
      i += 1;
    } else if (arg === "--diff-from") {
      diffFromPath = args[i + 1] ?? "";
      i += 1;
    } else if (arg === "--max-template-repeat") {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed >= 1) maxTemplateRepeat = parsed;
      i += 1;
    } else if (arg === "--max-stripped-template-repeat") {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed >= 1) maxStrippedTemplateRepeat = parsed;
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
    console.error("Usage: node scripts/verify-task-ledger.mjs <ledger.json> [--expected-ids <file>] [--diff-from <prev.json>] [--max-template-repeat <n>] [--max-stripped-template-repeat <n>] [--require-accepted] [--no-git-check]");
    process.exit(2);
  }

  const expectedIds = expectedIdsPath ? loadExpectedIdsFile(expectedIdsPath) : null;
  const result = verifyTaskLedger(target, {
    expectedIds,
    maxTemplateRepeat,
    maxStrippedTemplateRepeat,
    checkGitCommit: noGitCheck ? null : defaultCheckGitCommit,
  });
  const diff = diffFromPath ? compareLedgerTransitions(diffFromPath, target) : null;
  console.log(JSON.stringify({
    ok: result.ok,
    structuralOk: result.structuralOk,
    productAccepted: result.productAccepted,
    openCount: result.openCount,
    totalRows: result.totalRows,
    uniqueIds: result.uniqueIds,
    counts: result.counts,
    summaryMatches: result.summaryMatches,
    repeatedActualGroups: result.repeatedActualGroups,
    repeatedActualMax: result.repeatedActualMax,
    repeatedTemplateGroups: result.repeatedTemplateGroups,
    repeatedTemplateMax: result.repeatedTemplateMax,
    repeatedStrippedTemplateGroups: result.repeatedStrippedTemplateGroups,
    repeatedStrippedTemplateMax: result.repeatedStrippedTemplateMax,
    issueCount: result.issues.length,
    ...(diff ? { diff } : {}),
  }, null, 2));
  if (!result.structuralOk || (requireAccepted && !result.productAccepted)) {
    console.log("First 10 issues:", JSON.stringify(result.issues.slice(0, 10), null, 2));
    process.exit(1);
  }
}
