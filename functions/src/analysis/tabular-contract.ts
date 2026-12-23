import { z } from "zod";
import { parsedDocumentSchema } from "./input-packet";
import { sourceLocatorSchema } from "./result-contract";

export const AI_JOB_LIMITS = { attempts: 3, leaseMs: 240_000, retryDelayMs: 30_000, rateLimitDelayMs: 120_000, dailyPerUser: 2, dailyGlobal: 12, packetBytes: 256 * 1024, outputBytes: 64 * 1024 } as const;
export type AnalysisLimit = "attempts" | "user-day" | "provider-day";
export const resultLocaleSchema = z.enum(["tr", "en", "de", "es", "ar"]);
export const tableSelectionSchema = z.object({
  sheet: z.string().trim().min(1).max(200).nullable(),
  valueColumn: z.number().int().min(0).max(199).nullable(),
  groupColumn: z.number().int().min(0).max(199).nullable(),
  aggregation: z.enum(["sum", "mean", "count"]), numberFormat: z.enum(["plain", "tr", "en"]),
  unit: z.enum(["number", "count", "TRY", "USD", "EUR", "percent"]),
}).strict().superRefine((selection, ctx) => {
  if ((selection.aggregation === "count" && (selection.valueColumn !== null || selection.unit !== "count"))
    || (selection.aggregation !== "count" && (selection.valueColumn === null || selection.unit === "count"))
    || (selection.valueColumn !== null && selection.valueColumn === selection.groupColumn)) ctx.addIssue({ code: "custom", message: "invalid-selection" });
});
export const startAnalysisSchema = z.object({
  id: z.string().uuid(), sourceId: z.string().regex(/^file-\d+$/), selection: tableSelectionSchema,
  locale: resultLocaleSchema,
  checkOnly: z.literal(true).optional(),
}).strict();
const anchor = z.object({ sourceId: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), chunkId: z.string(), locator: sourceLocatorSchema }).strict();
export const workerResultSchema = z.object({
  version: z.literal(1), document: parsedDocumentSchema,
  metrics: z.array(z.object({ id: z.string().regex(/^(rows|aggregate|group-\d+)$/), labelKey: z.enum(["rows", "sum", "mean", "count"]).optional(), label: z.string().trim().min(1).max(200).optional(), value: z.number().finite(), unit: z.string().min(1).max(32), methodKey: z.enum(["sum", "mean", "count"]), evidence: z.array(anchor).min(1).max(256) }).strict()).min(2).max(14),
  points: z.array(z.object({ label: z.string().min(1).max(200), metricId: z.string(), value: z.number().finite() }).strict()).max(12),
  scope: z.object({ rows: z.number().int().min(1).max(5000), emptyRows: z.number().int().min(0).max(5000), groups: z.number().int().min(0).max(12), sheet: z.string().nullable(), measure: z.string().nullable(), group: z.string().nullable(), selection: tableSelectionSchema }).strict(),
}).strict();

export type TableSelection = z.infer<typeof tableSelectionSchema>;
export type WorkerResult = z.infer<typeof workerResultSchema>;
export type ResultLocale = z.infer<typeof resultLocaleSchema>;
export type TableUnavailableReason = "empty-table" | "inconsistent-columns" | "unreadable-table" | "row-limit";
export type SampleRowNumbering = "file-line" | "record";
export interface TableSampleRow {
  row: number;
  values: (string | number | boolean | null)[];
  clippedColumns?: number[];
}
export interface AnalysisTable {
  sourceId: string;
  fileName: string;
  sheet: string | null;
  columns: string[];
  rows: number;
  nonEmptyRows?: number;
  sampleRows?: TableSampleRow[];
  sampleRowNumbering?: SampleRowNumbering;
  unavailableReason?: TableUnavailableReason;
}
export type FullTableAuditIssueCode =
  | "blank-measure"
  | "invalid-measure"
  | "format-mismatch"
  | "precision-error"
  | "blank-group"
  | "ambiguous-format";
export interface FullTableAuditIssue {
  row: number;
  code: FullTableAuditIssueCode;
  sheet: string | null;
  rowNumbering: SampleRowNumbering;
  interpretations?: { tr: string; en: string };
}
export interface FullTableAuditResult {
  mode: "full";
  preparationAttempt: string;
  sourceId: string;
  sheet: string | null;
  totalRows: number;
  scannedRows: number;
  unscannedRows: number;
  invalidMeasureCount: number;
  blankMeasureCount: number;
  formatMismatchCount: number;
  precisionErrorCount: number;
  blankGroupCount: number;
  uniqueGroupCount: number;
  ambiguousFormatCount: number;
  firstErrorRow: number | null;
  /** 102: 50 örnek sorun kırpılsa bile tüm taranan satırlardaki gerçek hata türü sayıları. */
  countsByCode?: Record<FullTableAuditIssueCode, number>;
  issues: FullTableAuditIssue[];
  truncatedIssues: number;
}
export const tableAuditSelectionSchema = z.object({
  sourceId: z.string().regex(/^file-\d+$/),
  sheet: z.string().trim().min(1).max(200).nullable(),
  valueColumn: z.number().int().min(0).max(199).nullable(),
  groupColumn: z.number().int().min(0).max(199).nullable(),
  aggregation: z.enum(["sum", "mean", "count"]),
  numberFormat: z.enum(["plain", "tr", "en"]),
  unit: z.enum(["number", "count", "TRY", "USD", "EUR", "percent"]),
}).strict();
export type TableAuditSelection = z.infer<typeof tableAuditSelectionSchema>;
export type AnalysisAccess = "available" | "closed" | "invite-required";

export type AnalysisFailure =
  | "invalid-data"
  | "invalid-number-format"
  | "currency-precision"
  | "invalid-measure"
  | "invalid-group"
  | "empty-table"
  | "group-limit"
  | "row-limit"
  | "scope-limit"
  | "configuration"
  | "provider"
  | "provider-busy"
  | "provider-rate-limit"
  | "validation"
  | "timeout";
export type NarrativeRejectionReason =
  | "invalid-json"
  | "invalid-structure"
  | "number-in-prose"
  | "unsupported-performance"
  | "aggregation-mismatch"
  | "unsupported-completeness"
  | "ambiguous-measure"
  | "translated-worksheet"
  | "unsupported-worksheet"
  | "missing-group-label"
  | "ordinal-group-label"
  | "duplicate-metric"
  | "unknown-metric"
  | "evidence-limit"
  | "invalid-result";

export type NarrativeFieldGroup = "summary" | "findings" | "recommendations" | "limitations";

export interface AiJob {
  status: "running" | "completed" | "failed";
  attemptId: string; attempts: number; startedAt: number; finishedAt?: number;
  leaseUntil: number; maxAttempts: number; stage: "calculating" | "interpreting" | "saving";
  error?: AnalysisFailure; validationReason?: NarrativeRejectionReason; validationField?: NarrativeFieldGroup; retryAfter?: number; locale: ResultLocale; sourceId: string; selection: TableSelection;
  artifactPath?: string; artifactSha256?: string; model?: string; durationMs?: number; inputBytes?: number; pythonMs?: number; modelMs?: number;
  usage?: { promptTokens: number; outputTokens: number; totalTokens: number };
}


// Eski kayıtların başlangıç süresini korur; saklanan son tarih süreyi uzatamaz.
export function hasActiveAnalysisLease(job: Pick<AiJob, "status" | "startedAt"> & Partial<Pick<AiJob, "leaseUntil">> | undefined, now: number) {
  if (job?.status !== "running" || !Number.isFinite(job.startedAt)) return false;
  const hardDeadline = job.startedAt + AI_JOB_LIMITS.leaseMs;
  const deadline = typeof job.leaseUntil === "number" && Number.isFinite(job.leaseUntil)
    ? Math.min(hardDeadline, job.leaseUntil)
    : hardDeadline;
  return now < deadline;
}
