// TASK-0044/461-480: Görev kabul defterinin bütünlüğünü (tekil ID, sıfır döngü, mevcut yollar, özet eşitliği) denetler.
import { existsSync, readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Bir defter JSON'ını doğrulayıp eksik/kırık kanıt yollarını ve sayaç uyuşmazlıklarını döndürür.
export function verifyTaskLedger(ledgerPath, { checkExists = existsSync, getSize = p => statSync(p).size } = {}) {
  const raw = readFileSync(ledgerPath, "utf8");
  const doc = JSON.parse(raw);
  const rows = Array.isArray(doc) ? doc : (doc.rows ?? doc.items ?? []);
  const issues = [];
  const seenIds = new Set();
  const actualCounts = {};

  for (const row of rows) {
    if (!row || typeof row.id !== "string") {
      issues.push({ id: null, code: "MISSING_ID" });
      continue;
    }
    if (seenIds.has(row.id)) issues.push({ id: row.id, code: "DUPLICATE_ID" });
    seenIds.add(row.id);
    const status = row.status ?? "unknown";
    actualCounts[status] = (actualCounts[status] ?? 0) + 1;

    const ev = row.evidencePath;
    if (typeof ev === "string" && ev.length > 0) {
      if (ev.includes("ledger.json")) {
        issues.push({ id: row.id, code: "SELF_LEDGER_EVIDENCE" });
      } else if (!ev.startsWith("http://") && !ev.startsWith("https://")) {
        if (!checkExists(ev)) {
          issues.push({ id: row.id, code: "MISSING_EVIDENCE_PATH", path: ev });
        } else if (getSize(ev) === 0) {
          issues.push({ id: row.id, code: "EMPTY_EVIDENCE_FILE", path: ev });
        }
      }
    }

    if (status === "verified") {
      if (!row.codeLocation) {
        issues.push({ id: row.id, code: "VERIFIED_MISSING_CODE_LOCATION" });
      } else {
        for (const part of String(row.codeLocation).split(/[,;]/).map(s => s.trim()).filter(Boolean)) {
          if (!checkExists(part)) {
            issues.push({ id: row.id, code: "MISSING_CODE_LOCATION", path: part });
          }
        }
      }
      if (!row.testName) issues.push({ id: row.id, code: "VERIFIED_MISSING_TEST_NAME" });
      if (!row.commit) issues.push({ id: row.id, code: "VERIFIED_MISSING_COMMIT" });
    }
  }

  let summaryMatches = true;
  if (doc.summary?.counts) {
    const expectedKeys = new Set([...Object.keys(doc.summary.counts), ...Object.keys(actualCounts)]);
    for (const k of expectedKeys) {
      if ((doc.summary.counts[k] ?? 0) !== (actualCounts[k] ?? 0)) {
        summaryMatches = false;
        issues.push({ id: null, code: "SUMMARY_COUNT_MISMATCH", status: k, expected: doc.summary.counts[k] ?? 0, actual: actualCounts[k] ?? 0 });
      }
    }
  }

  return {
    ok: issues.length === 0,
    totalRows: rows.length,
    uniqueIds: seenIds.size,
    counts: actualCounts,
    summaryMatches,
    issues,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node scripts/verify-task-ledger.mjs <ledger.json>");
    process.exit(2);
  }
  const result = verifyTaskLedger(target);
  console.log(JSON.stringify({ ok: result.ok, totalRows: result.totalRows, uniqueIds: result.uniqueIds, counts: result.counts, summaryMatches: result.summaryMatches, issueCount: result.issues.length }, null, 2));
  if (!result.ok) {
    console.log("First 10 issues:", JSON.stringify(result.issues.slice(0, 10), null, 2));
    process.exit(1);
  }
}
