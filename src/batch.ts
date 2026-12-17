import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { FastifyRequest } from "fastify";
import { sftpInboxDir, sftpProcessedDir } from "./config.js";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername, listFromEmails, listReplyTo } from "./db.js";
import { asString } from "./errors.js";
import { newId } from "./ids.js";
import { handleSendEmail } from "./sendEmail.js";
import type { SendPayload } from "./types.js";

export type BatchRow = Record<string, string>;

export function createBatch(
  db: GatewayDb,
  tenantId: string,
  filename: string,
  format: "csv" | "jsonl",
  content: string,
): { batchId: string; totalRows: number } {
  const rows = format === "jsonl" ? parseJsonl(content) : parseCsv(content);
  if (rows.length > 10_000_000) {
    throw new Error("batch exceeds 10 million rows");
  }
  const batchId = newId("bat");
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO batches (
      id, tenant_id, filename, format, status, total_rows, accepted_rows, failed_rows, last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'queued', ?, 0, 0, NULL, ?, ?)`,
  ).run(batchId, tenantId, filename, format, rows.length, now, now);

  mkdirSync(join(sftpInboxDir(), "..", "work"), { recursive: true });
  writeFileSync(join(sftpInboxDir(), "..", "work", `${batchId}.${format}`), content, "utf8");
  return { batchId, totalRows: rows.length };
}

export function processQueuedBatches(db: GatewayDb, request: FastifyRequest, limitBatches = 1): number {
  ingestInboxFiles(db);
  const queued = db
    .prepare("SELECT * FROM batches WHERE status = 'queued' ORDER BY created_at ASC LIMIT ?")
    .all(limitBatches) as { id: string; tenant_id: string; filename: string; format: "csv" | "jsonl" }[];

  for (const batch of queued) {
    processBatch(db, request, batch);
  }
  return queued.length;
}

function ingestInboxFiles(db: GatewayDb): void {
  const inbox = sftpInboxDir();
  const processed = sftpProcessedDir();
  mkdirSync(inbox, { recursive: true });
  mkdirSync(processed, { recursive: true });

  for (const filename of readdirSync(inbox)) {
    if (!filename.endsWith(".csv") && !filename.endsWith(".jsonl")) continue;
    const username = filename.split("__")[0];
    const tenant = username ? getTenantByUsername(db, username) : null;
    if (!tenant) continue;
    const path = join(inbox, filename);
    const content = readFileSync(path, "utf8");
    createBatch(db, tenant.id, filename, filename.endsWith(".jsonl") ? "jsonl" : "csv", content);
    renameSync(path, join(processed, `${Date.now()}_${basename(filename)}`));
  }
}

function processBatch(
  db: GatewayDb,
  request: FastifyRequest,
  batch: { id: string; tenant_id: string; format: "csv" | "jsonl" },
): void {
  const workFile = join(sftpInboxDir(), "..", "work", `${batch.id}.${batch.format}`);
  let content = "";
  try {
    content = readFileSync(workFile, "utf8");
  } catch (error) {
    db.prepare("UPDATE batches SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?").run(
      error instanceof Error ? error.message : "batch file missing",
      new Date().toISOString(),
      batch.id,
    );
    return;
  }

  const rows = batch.format === "jsonl" ? parseJsonl(content) : parseCsv(content);
  const fromEmail = listFromEmails(db, batch.tenant_id)[0] ?? "";
  const replyTo = listReplyTo(db, batch.tenant_id)[0] ?? fromEmail;
  let accepted = 0;
  let failed = 0;
  let lastError: string | null = null;

  db.prepare("UPDATE batches SET status = 'processing', updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    batch.id,
  );

  for (const [index, row] of rows.entries()) {
    const payload = rowToPayload(row, fromEmail, replyTo, index);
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
  }

  db.prepare(
    `UPDATE batches
     SET status = 'done', accepted_rows = ?, failed_rows = ?, last_error = ?, updated_at = ?
     WHERE id = ?`,
  ).run(accepted, failed, lastError, new Date().toISOString(), batch.id);
}

function rowToPayload(row: BatchRow, defaultFrom: string, defaultReply: string, index: number): SendPayload {
  const templateId = row.templateId || row.TemplateID || "";
  return {
    version: "1.0",
    includeFooter: row.includeFooter || "yes",
    requestType: "Single",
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
            templateValues: row.name ? { name: row.name } : parseJsonMap(row.templateValues),
          }
        : undefined,
    },
  };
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
