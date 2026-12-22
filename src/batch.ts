import {
  copyFileSync,
  createReadStream,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import type { FastifyRequest } from "fastify";
import { sftpInboxDir, sftpProcessedDir } from "./config.js";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername, listFromEmails, listReplyTo } from "./db.js";
import { asString } from "./errors.js";
import { newId } from "./ids.js";
import { handleSendEmail } from "./sendEmail.js";
import { ensureContactTables } from "./contacts.js";
import type { SendPayload } from "./types.js";

export type BatchRow = Record<string, string>;

const MAX_BATCH_ROWS = 10_000_000;
const DEFAULT_ROW_BUDGET = MAX_BATCH_ROWS;

export function createBatch(
  db: GatewayDb,
  tenantId: string,
  filename: string,
  format: "csv" | "jsonl",
  content: string,
): { batchId: string; totalRows: number } {
  const totalRows = countRows(content, format);
  if (totalRows > MAX_BATCH_ROWS) {
    throw new Error("batch exceeds 10 million rows");
  }
  const batchId = newId("bat");
  persistBatch(db, batchId, tenantId, filename, format, totalRows);
  mkdirSync(workDir(), { recursive: true });
  writeFileSync(join(workDir(), `${batchId}.${format}`), content, "utf8");
  return { batchId, totalRows };
}

export async function createBatchFromFile(
  db: GatewayDb,
  tenantId: string,
  filename: string,
  format: "csv" | "jsonl",
  sourcePath: string,
): Promise<{ batchId: string; totalRows: number }> {
  const totalRows = await countFileRows(sourcePath, format);
  if (totalRows > MAX_BATCH_ROWS) {
    throw new Error("batch exceeds 10 million rows");
  }
  const batchId = newId("bat");
  persistBatch(db, batchId, tenantId, filename, format, totalRows);
  mkdirSync(workDir(), { recursive: true });
  copyFileSync(sourcePath, join(workDir(), `${batchId}.${format}`));
  return { batchId, totalRows };
}

export async function processQueuedBatches(
  db: GatewayDb,
  request: FastifyRequest,
  options: { limitBatches?: number; rowBudget?: number } = {},
): Promise<number> {
  await ingestInboxFiles(db);
  const queued = db
    .prepare(
      `SELECT * FROM batches
       WHERE status IN ('queued', 'processing')
          OR (status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?)
       ORDER BY created_at ASC
       LIMIT ?`,
    )
    .all(new Date().toISOString(), options.limitBatches ?? 1) as {
    id: string;
    tenant_id: string;
    filename: string;
    format: "csv" | "jsonl";
    processed_rows?: number;
    accepted_rows?: number;
    failed_rows?: number;
  }[];

  for (const batch of queued) {
    await processBatch(db, request, batch, options.rowBudget ?? DEFAULT_ROW_BUDGET);
  }
  return queued.length;
}

async function ingestInboxFiles(db: GatewayDb): Promise<void> {
  const inbox = sftpInboxDir();
  const processed = sftpProcessedDir();
  mkdirSync(inbox, { recursive: true });
  mkdirSync(processed, { recursive: true });

  for (const filename of readdirSync(inbox)) {
    if (!filename.endsWith(".csv") && !filename.endsWith(".jsonl")) continue;
    const username = filename.includes("__") ? filename.split("__")[0] : "";
    const tenant = username ? getTenantByUsername(db, username) : null;
    if (!tenant) continue;
    const path = join(inbox, filename);
    await createBatchFromFile(db, tenant.id, filename, filename.endsWith(".jsonl") ? "jsonl" : "csv", path);
    renameSync(path, join(processed, `${Date.now()}_${basename(filename)}`));
  }
}

async function processBatch(
  db: GatewayDb,
  request: FastifyRequest,
  batch: {
    id: string;
    tenant_id: string;
    format: "csv" | "jsonl";
    processed_rows?: number;
    accepted_rows?: number;
    failed_rows?: number;
  },
  rowBudget: number,
): Promise<void> {
  const workFile = join(workDir(), `${batch.id}.${batch.format}`);
  const fromEmail = listFromEmails(db, batch.tenant_id)[0] ?? "";
  const replyTo = listReplyTo(db, batch.tenant_id)[0] ?? fromEmail;
  let accepted = Number(batch.accepted_rows ?? 0);
  let failed = Number(batch.failed_rows ?? 0);
  let processed = Number(batch.processed_rows ?? 0);
  let lastError: string | null = null;
  let seen = 0;
  let handled = 0;

  const currentStatus = () =>
    String((db.prepare("SELECT status FROM batches WHERE id = ?").get(batch.id) as { status?: string } | undefined)?.status ?? "");
  if (["paused", "cancelled"].includes(currentStatus())) return;

  db.prepare("UPDATE batches SET status = 'processing', updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    batch.id,
  );

  try {
    const rows = streamRows(workFile, batch.format);
    for await (const row of rows) {
      if (seen < processed) {
        seen += 1;
        continue;
      }
      if (handled >= rowBudget) break;
      if (handled % 5 === 0 && ["paused", "cancelled"].includes(currentStatus())) {
        persistProgress(db, batch.id, processed, accepted, failed, lastError, currentStatus());
        return;
      }
      const missing = missingRecipientFiles(db, batch.tenant_id, row);
      if (missing.length) {
        failed += 1;
        lastError = `Attachment file not found: ${missing.join(", ")}`;
        processed += 1;
        seen += 1;
        handled += 1;
        continue;
      }
      const payload = rowToPayload(row, fromEmail, replyTo, processed, db, batch.tenant_id);
      const result = handleSendEmail(db, request, payload, {
        tenantId: batch.tenant_id,
        ip: "127.0.0.1",
        skipIpCheck: true,
        ingress: "sftp",
        batchId: batch.id,
      });
      if (result.requestStatus === "success") accepted += 1;
      else {
        failed += 1;
        lastError = `${result.statusCode} ${result.statusDesc}`;
      }
      processed += 1;
      seen += 1;
      handled += 1;
      if (handled % 50 === 0) {
        persistProgress(db, batch.id, processed, accepted, failed, lastError, "processing");
        await yieldLoop();
      }
    }
  } catch (error) {
    db.prepare("UPDATE batches SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?").run(
      error instanceof Error ? error.message : "batch file missing",
      new Date().toISOString(),
      batch.id,
    );
    return;
  }

  const total = db.prepare("SELECT total_rows FROM batches WHERE id = ?").get(batch.id) as { total_rows: number };
  const done = processed >= Number(total.total_rows ?? 0);
  const statusNow = currentStatus();
  if (statusNow === "paused" || statusNow === "cancelled") {
    persistProgress(db, batch.id, processed, accepted, failed, lastError, statusNow);
    return;
  }
  persistProgress(db, batch.id, processed, accepted, failed, lastError, done ? "done" : "processing");
}

async function* streamRows(path: string, format: "csv" | "jsonl"): AsyncGenerator<BatchRow> {
  const stream = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
  let headers: string[] | null = null;
  for await (const raw of stream) {
    const line = raw.trim();
    if (!line) continue;
    if (format === "csv") {
      if (!headers) {
        headers = splitCsvLine(line).map((item) => item.trim());
        continue;
      }
      const values = splitCsvLine(line);
      const row: BatchRow = {};
      headers.forEach((header, index) => {
        row[header] = values[index] ?? "";
      });
      yield row;
      continue;
    }
    const parsed = JSON.parse(line) as Record<string, unknown>;
    yield Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, asString(value) || String(value ?? "")]));
  }
}

function persistBatch(
  db: GatewayDb,
  batchId: string,
  tenantId: string,
  filename: string,
  format: "csv" | "jsonl",
  totalRows: number,
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO batches (
      id, tenant_id, filename, format, status, total_rows, accepted_rows, failed_rows, last_error, created_at, updated_at, processed_rows
    ) VALUES (?, ?, ?, ?, 'queued', ?, 0, 0, NULL, ?, ?, 0)`,
  ).run(batchId, tenantId, filename, format, totalRows, now, now);
}

function persistProgress(
  db: GatewayDb,
  batchId: string,
  processed: number,
  accepted: number,
  failed: number,
  lastError: string | null,
  status: string,
): void {
  db.prepare(
    `UPDATE batches
     SET status = ?, processed_rows = ?, accepted_rows = ?, failed_rows = ?, last_error = ?, updated_at = ?
     WHERE id = ?`,
  ).run(status, processed, accepted, failed, lastError, new Date().toISOString(), batchId);
}

function rowToPayload(
  row: BatchRow,
  defaultFrom: string,
  defaultReply: string,
  index: number,
  db?: GatewayDb,
  tenantId?: string,
): SendPayload {
  const templateId = row.abContentOverride === "yes" ? "" : row.templateId || row.TemplateID || "";
  const attachments = rowAttachments(row);
  if (db && tenantId) {
    for (const file of recipientFilesForRow(db, tenantId, row).files) {
      if (!attachments.some((item) => item.name.toLowerCase() === file.name.toLowerCase())) attachments.push(file);
    }
  }
  return {
    version: "1.0",
    includeFooter: row.includeFooter || "yes",
    requestType: "Single",
    ...(row.abVariant === "A" || row.abVariant === "B" ? { abVariant: row.abVariant } : {}),
    message: {
      custRef: row.custRef || `batch${Date.now()}${index}`,
      fromEmail: row.fromEmail || defaultFrom,
      fromName: row.fromName || "Campaign",
      replyTo: row.replyTo || defaultReply,
      recipient: row.toEmail || row.recipient || "",
      subject: row.subject || "Campaign",
      text: row.text || row.msgPlain || "",
      html: row.html || row.msgHTML || "",
      template: templateId
        ? {
            templateId,
            templateValues: {
              ...parseJsonMap(row.templateValues),
              ...(row.name ? { name: row.name } : {}),
              email: row.toEmail || row.recipient || "",
            },
          }
        : undefined,
      templateValues: templateId
        ? undefined
        : {
            ...parseJsonMap(row.templateValues),
            ...Object.fromEntries(
              Object.entries(row).filter(([key]) => !["templateValues", "attachments", "attachment_data", "attachmentData"].includes(key)),
            ),
            email: row.toEmail || row.recipient || "",
          },
      attachments: attachments.length ? attachments : undefined,
    },
  };
}

function rowAttachments(row: BatchRow): { name: string; attachmentData: string }[] {
  if (row.attachments) {
    try {
      const parsed = JSON.parse(row.attachments) as { name?: string; attachmentData?: string }[];
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => item?.name && item.attachmentData)
          .map((item) => ({ name: String(item.name), attachmentData: String(item.attachmentData) }));
      }
    } catch {
      // fall through to single attachment columns
    }
  }
  const name = row.attachment_name || row.attachmentName || "";
  const data = row.attachment_data || row.attachmentData || "";
  if (name && data) return [{ name, attachmentData: data }];
  if (row.attachment_path) {
    try {
      return [{ name: basename(row.attachment_path), attachmentData: readFileSync(row.attachment_path).toString("base64") }];
    } catch {
      return [];
    }
  }
  return [];
}

const RECIPIENT_ATTACHMENT_COLUMNS = new Set([
  "recipientattachments",
  "attachment",
  "attachments",
  "attachmentfile",
  "attachmentfilename",
  "invoice",
  "invoicefile",
]);

export function recipientAttachmentNames(row: BatchRow): string[] {
  const names: string[] = [];
  const hasData = Boolean(row.attachment_data || row.attachmentData);
  for (const [key, value] of Object.entries(row)) {
    const normalized = key.trim().toLowerCase().replace(/[\s_-]+/g, "");
    const namedFile = (normalized === "attachmentname") && !hasData;
    if (!RECIPIENT_ATTACHMENT_COLUMNS.has(normalized) && !namedFile) continue;
    if (!value) continue;
    if (normalized === "attachments" && value.trim().startsWith("[")) continue;
    for (const part of value.split(/[;|,]/)) {
      const name = part.trim().split(/[\\/]/).pop()?.trim() ?? "";
      if (name && !names.some((item) => item.toLowerCase() === name.toLowerCase())) names.push(name);
    }
  }
  return names;
}

function recipientFilesForRow(db: GatewayDb, tenantId: string, row: BatchRow) {
  const files: { name: string; attachmentData: string }[] = [];
  const missing: string[] = [];
  const names = recipientAttachmentNames(row);
  if (!names.length) return { files, missing };
  let lookup: ReturnType<GatewayDb["prepare"]> | null = null;
  try {
    ensureContactTables(db);
    lookup = db.prepare("SELECT name, attachment_data FROM recipient_files WHERE tenant_id = ? AND lower(name) = lower(?)");
  } catch {
    return { files, missing: names };
  }
  for (const name of names) {
    let found: { name: string; attachment_data: string } | undefined;
    try {
      found = lookup.get(tenantId, name) as { name: string; attachment_data: string } | undefined;
    } catch {
      found = undefined;
    }
    if (found) files.push({ name: found.name, attachmentData: found.attachment_data });
    else missing.push(name);
  }
  return { files, missing };
}

function missingRecipientFiles(db: GatewayDb, tenantId: string, row: BatchRow) {
  return recipientFilesForRow(db, tenantId, row).missing;
}

function parseJsonMap(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value ?? "")]));
  } catch {
    return {};
  }
}

export function parseCsv(content: string): BatchRow[] {
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]!).map((item) => item.trim());
  return lines.slice(1).map((line) => {
    const values = splitCsvLine(line);
    const row: BatchRow = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? "";
    });
    return row;
  });
}

export function parseJsonl(content: string): BatchRow[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, asString(value) || String(value ?? "")]));
    });
}

function countRows(content: string, format: "csv" | "jsonl"): number {
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return format === "csv" ? Math.max(0, lines.length - 1) : lines.length;
}

export async function countFileRows(path: string, format: "csv" | "jsonl"): Promise<number> {
  const stream = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
  let count = 0;
  let first = true;
  for await (const line of stream) {
    if (!line.trim()) continue;
    if (format === "csv" && first) {
      first = false;
      continue;
    }
    first = false;
    count += 1;
    if (count > MAX_BATCH_ROWS) break;
  }
  return count;
}

function splitCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  values.push(current);
  return values;
}

function workDir(): string {
  return join(sftpInboxDir(), "..", "work");
}

function yieldLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
