import {
  webhookMaxAttempts,
  webhookRetryBaseMs,
  webhookTimeoutMs,
} from "./config.js";
import type { GatewayDb } from "./db.js";
import { getBatch, getDeliveryReport, getMessageByMid, getTenantById } from "./db.js";
import { newId } from "./ids.js";
import type { SendPayload } from "./types.js";

export type WebhookJob = {
  id: string;
  tenant_id: string;
  report_id: string;
  message_id: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
};

export type EngagementWebhookJob = {
  id: string;
  tenant_id: string;
  event_id: string;
  message_id: string;
  payload_json: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
};

export function enqueueWebhook(db: GatewayDb, tenantId: string, reportId: string, messageId: string): void {
  const tenant = getTenantById(db, tenantId);
  if (!tenant?.webhookUrl) return;
  if (tenant.reporting === "panel") return;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO webhook_jobs (
      id, tenant_id, report_id, message_id, status, attempts, next_attempt_at, last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'queued', 0, ?, NULL, ?, ?)`,
  ).run(newId("wh"), tenantId, reportId, messageId, now, now, now);
}

export function enqueueEngagementWebhook(
  db: GatewayDb,
  tenantId: string,
  eventId: string,
  messageId: string,
  payload: Record<string, unknown>,
): void {
  const tenant = getTenantById(db, tenantId);
  if (!tenant?.webhookUrl) return;
  if (tenant.reporting === "panel") return;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO engagement_webhook_jobs (
      id, tenant_id, event_id, message_id, payload_json, status, attempts, next_attempt_at, last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, NULL, ?, ?)`,
  ).run(newId("ewh"), tenantId, eventId, messageId, JSON.stringify(payload), now, now, now);
}

export async function processDueWebhooks(db: GatewayDb, limit = 10): Promise<number> {
  const jobs = claimDueWebhookJobs(db, limit);
  for (const job of jobs) {
    await deliverWebhook(db, job);
  }
  const engagementJobs = claimDueEngagementJobs(db, limit);
  for (const job of engagementJobs) {
    await deliverEngagementWebhook(db, job);
  }
  return jobs.length + engagementJobs.length;
}

function claimDueEngagementJobs(db: GatewayDb, limit: number): EngagementWebhookJob[] {
  const now = new Date().toISOString();
  const due = db
    .prepare(
      `SELECT * FROM engagement_webhook_jobs
       WHERE status = 'queued' AND next_attempt_at <= ?
       ORDER BY next_attempt_at ASC
       LIMIT ?`,
    )
    .all(now, limit) as EngagementWebhookJob[];

  const claimed: EngagementWebhookJob[] = [];
  for (const job of due) {
    const result = db
      .prepare(
        `UPDATE engagement_webhook_jobs SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'queued'`,
      )
      .run(now, job.id);
    if (Number(result.changes) === 1) claimed.push({ ...job, status: "processing" });
  }
  return claimed;
}

async function deliverEngagementWebhook(db: GatewayDb, job: EngagementWebhookJob): Promise<void> {
  const tenant = getTenantById(db, job.tenant_id);
  const attempt = job.attempts + 1;
  if (!tenant?.webhookUrl) {
    db.prepare("UPDATE engagement_webhook_jobs SET status = 'done', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      job.id,
    );
    return;
  }

  const payload = JSON.parse(job.payload_json) as Record<string, unknown>;
  const result = await postWebhook(tenant.webhookUrl, tenant.webhookFormat, payload);

  if (result.ok) {
    db.prepare("UPDATE engagement_webhook_jobs SET status = 'done', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      job.id,
    );
    return;
  }

  if (attempt < webhookMaxAttempts()) {
    const delay = webhookRetryBaseMs() * 2 ** (attempt - 1);
    db.prepare(
      `UPDATE engagement_webhook_jobs
       SET status = 'queued', attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
       WHERE id = ?`,
    ).run(attempt, new Date(Date.now() + delay).toISOString(), result.error ?? `HTTP ${result.status ?? "error"}`, new Date().toISOString(), job.id);
    return;
  }

  db.prepare(
    `UPDATE engagement_webhook_jobs SET status = 'failed', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?`,
  ).run(attempt, result.error ?? `HTTP ${result.status ?? "error"}`, new Date().toISOString(), job.id);
}

function claimDueWebhookJobs(db: GatewayDb, limit: number): WebhookJob[] {
  const now = new Date().toISOString();
  const due = db
    .prepare(
      `SELECT * FROM webhook_jobs
       WHERE status = 'queued' AND next_attempt_at <= ?
       ORDER BY next_attempt_at ASC
       LIMIT ?`,
    )
    .all(now, limit) as WebhookJob[];

  const claimed: WebhookJob[] = [];
  for (const job of due) {
    const result = db
      .prepare(
        `UPDATE webhook_jobs SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'queued'`,
      )
      .run(now, job.id);
    if (Number(result.changes) === 1) claimed.push({ ...job, status: "processing" });
  }
  return claimed;
}

async function deliverWebhook(db: GatewayDb, job: WebhookJob): Promise<void> {
  const tenant = getTenantById(db, job.tenant_id);
  const report = getDeliveryReport(db, job.report_id);
  const attempt = job.attempts + 1;

  if (!tenant?.webhookUrl || !report) {
    completeWebhookJob(db, job.id);
    return;
  }

  const payload = buildDlrPayload(db, report);
  const result = await postWebhook(tenant.webhookUrl, tenant.webhookFormat, payload);
  logAttempt(db, job, tenant.webhookUrl, result);

  if (result.ok) {
    completeWebhookJob(db, job.id);
    return;
  }

  if (attempt < webhookMaxAttempts()) {
    const delay = webhookRetryBaseMs() * 2 ** (attempt - 1);
    retryWebhookJob(db, job.id, attempt, delay, result.error ?? `HTTP ${result.status ?? "error"}`);
    return;
  }

  db.prepare(
    `UPDATE webhook_jobs SET status = 'failed', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?`,
  ).run(attempt, result.error ?? `HTTP ${result.status ?? "error"}`, new Date().toISOString(), job.id);
}

export function buildDlrPayload(db: GatewayDb, report: Record<string, unknown>) {
  const messageId = String(report.message_id ?? "");
  const stored = getMessageByMid(db, messageId);
  const tenant = stored ? getTenantById(db, stored.tenant_id) : null;
  const payload = stored ? (JSON.parse(stored.payload_json) as SendPayload) : {};
  const message = payload.message ?? {};
  const tags = tagFields(message.mtag);
  const templateId =
    message.template && typeof message.template === "object"
      ? String((message.template as { templateId?: unknown }).templateId ?? "")
      : "";
  const batch = stored?.batch_id ? getBatch(db, stored.batch_id) : undefined;
  const createdAt = stored?.created_at ?? String(report.processed_at ?? "");
  const processedAt = String(report.processed_at ?? "");
  return {
    MID: messageId,
    CustRef: String(report.cust_ref ?? stored?.cust_ref ?? ""),
    "Processed Time": processedAt,
    ctime: dateOnly(processedAt),
    sdate: dateOnly(createdAt),
    event_code: String(report.event_code ?? ""),
    status_desc: String(report.status_desc ?? ""),
    esp_reason: String(report.esp_reason ?? ""),
    delay: delaySeconds(createdAt, processedAt),
    Status: String(report.status ?? ""),
    subject: String(report.subject ?? message.subject ?? ""),
    fromname: String(message.fromName ?? ""),
    from_email: String(report.from_email ?? message.fromEmail ?? ""),
    reply_to: String(message.replyTo ?? ""),
    to_email: String(report.to_email ?? ""),
    route: String(report.route ?? ""),
    esme: tenant?.username ?? "",
    event_type: "dlr",
    ...tags,
    bulk_id: stored?.batch_id ?? "",
    file_name: batch ? String(batch.filename ?? "") : "",
    Template_id: templateId,
    attempt: Number(report.attempt ?? 0),
  };
}

export function tagFields(mtag: unknown): Record<string, string> {
  const source = mtag && typeof mtag === "object" && !Array.isArray(mtag) ? (mtag as Record<string, unknown>) : {};
  const tags: Record<string, string> = { mtag: String(source.mtag1 ?? source.mtag ?? "") };
  for (let i = 1; i <= 10; i += 1) {
    tags[`mtag${i}`] = String(source[`mtag${i}`] ?? "");
    tags[`message_tag${i}`] = tags[`mtag${i}`]!;
  }
  return tags;
}

function dateOnly(value: string): string {
  return value ? value.slice(0, 10) : "";
}

function delaySeconds(start: string, end: string): number {
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.round((to - from) / 1000));
}

async function postWebhook(
  url: string,
  format: "json" | "query",
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  if (!isHttpUrl(url)) return { ok: false, error: "webhook URL must be http or https" };

  const target = format === "query" ? withQuery(url, payload) : url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), webhookTimeoutMs());
  try {
    const response = await fetch(target, {
      method: format === "query" ? "GET" : "POST",
      headers: format === "query" ? undefined : { "content-type": "application/json" },
      body: format === "query" ? undefined : JSON.stringify(payload),
      signal: controller.signal,
    });
    return {
      ok: response.ok,
      status: response.status,
      error: response.ok ? undefined : `HTTP ${response.status}`,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "webhook request failed" };
  } finally {
    clearTimeout(timer);
  }
}

function withQuery(url: string, payload: Record<string, unknown>): string {
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(payload)) {
    parsed.searchParams.set(key, String(value));
  }
  return parsed.toString();
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function completeWebhookJob(db: GatewayDb, jobId: string): void {
  db.prepare("UPDATE webhook_jobs SET status = 'done', updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    jobId,
  );
}

function retryWebhookJob(db: GatewayDb, jobId: string, attempts: number, delayMs: number, error: string): void {
  db.prepare(
    `UPDATE webhook_jobs
     SET status = 'queued', attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
     WHERE id = ?`,
  ).run(attempts, new Date(Date.now() + delayMs).toISOString(), error, new Date().toISOString(), jobId);
}

function logAttempt(
  db: GatewayDb,
  job: WebhookJob,
  url: string,
  result: { ok: boolean; status?: number; error?: string },
): void {
  db.prepare(
    `INSERT INTO webhook_attempts (id, job_id, tenant_id, message_id, url, http_status, ok, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("wha"),
    job.id,
    job.tenant_id,
    job.message_id,
    url,
    result.status ?? null,
    result.ok ? 1 : 0,
    result.error ?? null,
    new Date().toISOString(),
  );
}

export function isValidWebhookUrl(url: string): boolean {
  return isHttpUrl(url);
}
