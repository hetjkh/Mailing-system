import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { GatewayDb } from "./db.js";
import { newId } from "./ids.js";
import { sftpInboxDir } from "./config.js";
import { createBatch } from "./batch.js";

function now() {
  return new Date().toISOString();
}

function workDir() {
  return join(sftpInboxDir(), "..", "work");
}

export type CampaignOptions = {
  name?: string;
  scheduledAt?: string | null;
  kind?: "campaign" | "ab" | "followup" | "resend";
  parentBatchId?: string | null;
  background?: boolean;
  ab?: { enabled: boolean; split: number; subjectA?: string; subjectB?: string };
};

export function applyCampaignOptions(db: GatewayDb, tenantId: string, batchId: string, options: CampaignOptions) {
  const scheduled = options.scheduledAt ? new Date(options.scheduledAt) : null;
  const scheduledAt = scheduled && !Number.isNaN(scheduled.getTime()) && scheduled.getTime() > Date.now() ? scheduled.toISOString() : null;
  const kind = ["campaign", "ab", "followup", "resend"].includes(String(options.kind)) ? String(options.kind) : "campaign";
  db.prepare(
    `UPDATE batches
     SET name = ?, kind = ?, parent_batch_id = ?, scheduled_at = ?, options_json = ?,
         status = CASE WHEN ? IS NOT NULL THEN 'scheduled' ELSE status END
     WHERE id = ? AND tenant_id = ?`,
  ).run(
    options.name ? String(options.name).slice(0, 140) : null,
    kind,
    options.parentBatchId ? String(options.parentBatchId) : null,
    scheduledAt,
    JSON.stringify({ ab: options.ab ?? null }),
    scheduledAt,
    batchId,
    tenantId,
  );
  return { scheduledAt };
}

function ownedBatch(db: GatewayDb, tenantId: string, batchId: string) {
  return db.prepare("SELECT * FROM batches WHERE id = ? AND tenant_id = ?").get(batchId, tenantId) as Record<string, unknown> | undefined;
}

export function controlBatch(db: GatewayDb, tenantId: string, batchId: string, action: "pause" | "resume" | "cancel") {
  const batch = ownedBatch(db, tenantId, batchId);
  if (!batch) return { ok: false as const, error: "campaign not found" };
  const status = String(batch.status);
  const timestamp = now();

  if (action === "pause") {
    if (!["queued", "processing", "scheduled"].includes(status)) {
      return { ok: false as const, error: `A campaign that is ${status} cannot be paused` };
    }
    db.prepare("UPDATE batches SET status = 'paused', updated_at = ? WHERE id = ?").run(timestamp, batchId);
    return { ok: true as const, status: "paused" };
  }

  if (action === "resume") {
    if (status !== "paused") return { ok: false as const, error: "Only a paused campaign can be resumed" };
    const scheduled = batch.scheduled_at ? new Date(String(batch.scheduled_at)).getTime() > Date.now() : false;
    const next = scheduled ? "scheduled" : "queued";
    db.prepare("UPDATE batches SET status = ?, updated_at = ? WHERE id = ?").run(next, timestamp, batchId);
    return { ok: true as const, status: next };
  }

  if (["done", "cancelled"].includes(status) && pendingDelivery(db, batchId) === 0) {
    return { ok: false as const, error: "This campaign has already finished" };
  }
  db.prepare("UPDATE batches SET status = 'cancelled', updated_at = ? WHERE id = ?").run(timestamp, batchId);
  const cancelled = db
    .prepare(
      `UPDATE delivery_jobs
       SET status = 'cancelled', updated_at = ?
       WHERE status = 'queued' AND message_id IN (SELECT message_id FROM messages WHERE batch_id = ? AND tenant_id = ?)`,
    )
    .run(timestamp, batchId, tenantId);
  db.prepare(
    `UPDATE messages
     SET status = 'cancelled'
     WHERE batch_id = ? AND tenant_id = ? AND status IN ('accepted', 'soft')
       AND message_id IN (SELECT message_id FROM delivery_jobs WHERE status = 'cancelled')`,
  ).run(batchId, tenantId);
  return { ok: true as const, status: "cancelled", cancelledDeliveries: Number(cancelled.changes) };
}

function pendingDelivery(db: GatewayDb, batchId: string) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM delivery_jobs
       WHERE status = 'queued' AND message_id IN (SELECT message_id FROM messages WHERE batch_id = ?)`,
    )
    .get(batchId) as { count: number };
  return Number(row.count);
}

export function campaignProgress(db: GatewayDb, tenantId: string) {
  const batches = db
    .prepare("SELECT * FROM batches WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50")
    .all(tenantId) as Record<string, unknown>[];

  const delivery = db.prepare(
    `SELECT status, COUNT(*) AS count FROM messages WHERE tenant_id = ? AND batch_id = ? GROUP BY status`,
  );
  const engagement = db.prepare(
    `SELECT e.event_type, COALESCE(m.ab_variant, '') AS variant, COUNT(DISTINCT e.message_id) AS count
     FROM engagement_events e
     JOIN messages m ON m.message_id = e.message_id
     WHERE m.tenant_id = ? AND m.batch_id = ?
     GROUP BY e.event_type, COALESCE(m.ab_variant, '')`,
  );
  const variants = db.prepare(
    `SELECT COALESCE(ab_variant, '') AS variant, status, COUNT(*) AS count
     FROM messages WHERE tenant_id = ? AND batch_id = ? AND ab_variant IS NOT NULL
     GROUP BY COALESCE(ab_variant, ''), status`,
  );
  const queued = db.prepare(
    `SELECT COUNT(*) AS count FROM delivery_jobs
     WHERE status = 'queued' AND message_id IN (SELECT message_id FROM messages WHERE batch_id = ?)`,
  );

  return batches.map((batch) => {
    const id = String(batch.id);
    const statuses: Record<string, number> = {};
    for (const row of delivery.all(tenantId, id) as { status: string; count: number }[]) statuses[row.status] = Number(row.count);
    const events: Record<string, number> = {};
    const variantEvents: Record<string, Record<string, number>> = {};
    for (const row of engagement.all(tenantId, id) as { event_type: string; variant: string; count: number }[]) {
      events[row.event_type] = (events[row.event_type] ?? 0) + Number(row.count);
      if (row.variant) {
        variantEvents[row.variant] ??= {};
        variantEvents[row.variant]![row.event_type] = Number(row.count);
      }
    }
    const ab: Record<string, { total: number; sent: number; failed: number; opens: number; clicks: number }> = {};
    for (const row of variants.all(tenantId, id) as { variant: string; status: string; count: number }[]) {
      ab[row.variant] ??= { total: 0, sent: 0, failed: 0, opens: 0, clicks: 0 };
      ab[row.variant]!.total += Number(row.count);
      if (row.status === "sent") ab[row.variant]!.sent += Number(row.count);
      if (row.status === "hard" || row.status === "soft") ab[row.variant]!.failed += Number(row.count);
    }
    for (const [variant, data] of Object.entries(ab)) {
      data.opens = variantEvents[variant]?.["1"] ?? variantEvents[variant]?.open ?? 0;
      data.clicks = variantEvents[variant]?.["2"] ?? variantEvents[variant]?.click ?? 0;
    }
    let options: Record<string, unknown> = {};
    try {
      options = JSON.parse(String(batch.options_json ?? "{}"));
    } catch {
      options = {};
    }
    return {
      ...batch,
      delivery: statuses,
      opens: events["1"] ?? events.open ?? 0,
      clicks: events["2"] ?? events.click ?? 0,
      unsubscribes: events["3"] ?? events.unsubscribe ?? 0,
      pendingDelivery: Number((queued.get(id) as { count: number }).count),
      ab: Object.keys(ab).length ? ab : null,
      options,
    };
  });
}

function messageRows(db: GatewayDb, tenantId: string, batchId: string) {
  return db
    .prepare(
      `SELECT message_id, cust_ref, status, payload_json, ab_variant,
              json_extract(payload_json, '$.message.recipient') AS recipient
       FROM messages WHERE tenant_id = ? AND batch_id = ? ORDER BY created_at ASC`,
    )
    .all(tenantId, batchId) as {
    message_id: string;
    cust_ref: string;
    status: string;
    payload_json: string;
    ab_variant: string | null;
    recipient: string;
  }[];
}

export function failedRecipients(db: GatewayDb, tenantId: string, batchId: string) {
  if (!ownedBatch(db, tenantId, batchId)) return null;
  return messageRows(db, tenantId, batchId)
    .filter((row) => row.status === "hard" || row.status === "soft")
    .map((row) => payloadToRow(row.payload_json, row.recipient, row.ab_variant));
}

export function unopenedRecipients(db: GatewayDb, tenantId: string, batchId: string) {
  if (!ownedBatch(db, tenantId, batchId)) return null;
  const opened = new Set(
    (
      db
        .prepare(
          `SELECT DISTINCT e.message_id FROM engagement_events e
           JOIN messages m ON m.message_id = e.message_id
           WHERE m.tenant_id = ? AND m.batch_id = ? AND e.event_type IN ('1', 'open')`,
        )
        .all(tenantId, batchId) as { message_id: string }[]
    ).map((row) => row.message_id),
  );
  const seen = new Set<string>();
  const result: Record<string, string>[] = [];
  for (const row of messageRows(db, tenantId, batchId)) {
    if (opened.has(row.message_id)) continue;
    if (row.status !== "sent") continue;
    const email = String(row.recipient ?? "").toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    result.push(payloadToRow(row.payload_json, row.recipient, null));
  }
  return result;
}

function payloadToRow(payloadJson: string, recipient: string, variant: string | null): Record<string, string> {
  const row: Record<string, string> = { email: recipient };
  try {
    const payload = JSON.parse(payloadJson) as {
      message?: {
        templateValues?: Record<string, unknown>;
        template?: { templateId?: string; templateValues?: Record<string, unknown> };
        subject?: string;
        text?: string;
        html?: string;
        fromName?: string;
        attachments?: unknown;
      };
    };
    const values = payload.message?.template?.templateValues ?? payload.message?.templateValues ?? {};
    for (const [key, value] of Object.entries(values)) {
      if (value == null || typeof value === "object") continue;
      if (["attachments", "recipientAttachments"].includes(key)) continue;
      row[key] = String(value);
    }
    row.email = recipient;
    if (payload.message?.subject) row.original_subject = payload.message.subject;
  } catch {
    // keep recipient only
  }
  if (variant) row.ab_variant = variant;
  return row;
}

export function resendFailedBatch(db: GatewayDb, tenantId: string, batchId: string) {
  const source = ownedBatch(db, tenantId, batchId);
  if (!source) return { ok: false as const, error: "campaign not found" };
  const failed = messageRows(db, tenantId, batchId).filter((row) => row.status === "hard" || row.status === "soft");
  if (!failed.length) return { ok: false as const, error: "This campaign has no failed messages to resend" };
  const stamp = Date.now();
  const lines = failed.map((row, index) => {
    const payload = JSON.parse(row.payload_json) as { includeFooter?: string; message: Record<string, unknown> };
    const message = payload.message ?? {};
    const template = message.template as { templateId?: string; templateValues?: unknown } | undefined;
    return JSON.stringify({
      toEmail: row.recipient,
      custRef: `resend${stamp}${index}`,
      subject: message.subject ?? "Message",
      text: message.text ?? "",
      html: template?.templateId ? "" : message.html ?? "",
      templateId: template?.templateId ?? "",
      fromName: message.fromName ?? "",
      fromEmail: message.fromEmail ?? "",
      replyTo: message.replyTo ?? "",
      includeFooter: payload.includeFooter ?? "yes",
      templateValues: JSON.stringify(template?.templateValues ?? message.templateValues ?? {}),
      ...(Array.isArray(message.attachments) && message.attachments.length ? { attachments: JSON.stringify(message.attachments) } : {}),
      ...(row.ab_variant ? { abVariant: row.ab_variant } : {}),
    });
  });
  const created = createBatch(db, tenantId, `resend-${String(source.filename)}`, "jsonl", lines.join("\n"));
  applyCampaignOptions(db, tenantId, created.batchId, {
    name: `Resend failed: ${String(source.name || source.filename)}`,
    kind: "resend",
    parentBatchId: batchId,
  });
  return { ok: true as const, batchId: created.batchId, count: failed.length };
}

export function listDrafts(db: GatewayDb, tenantId: string) {
  return (
    db
      .prepare("SELECT id, name, content_json, created_at, updated_at FROM campaign_drafts WHERE tenant_id = ? ORDER BY updated_at DESC")
      .all(tenantId) as { id: string; name: string; content_json: string; created_at: string; updated_at: string }[]
  ).map((row) => {
    let content: unknown = {};
    try {
      content = JSON.parse(row.content_json);
    } catch {
      content = {};
    }
    return { id: row.id, name: row.name, content, createdAt: row.created_at, updatedAt: row.updated_at };
  });
}

export function saveDraft(db: GatewayDb, tenantId: string, input: { id?: unknown; name?: unknown; content?: unknown }) {
  const name = String(input.name ?? "").trim().slice(0, 140);
  if (!name) return { ok: false as const, error: "Enter a name for the draft" };
  const content = JSON.stringify(input.content ?? {});
  if (content.length > 20 * 1024 * 1024) return { ok: false as const, error: "The draft is too large to save" };
  const timestamp = now();
  const id = String(input.id ?? "");
  if (id) {
    const result = db
      .prepare("UPDATE campaign_drafts SET name = ?, content_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ?")
      .run(name, content, timestamp, id, tenantId);
    if (Number(result.changes) > 0) return { ok: true as const, id };
  }
  const newDraftId = newId("draft");
  db.prepare(
    "INSERT INTO campaign_drafts (id, tenant_id, name, content_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(newDraftId, tenantId, name, content, timestamp, timestamp);
  return { ok: true as const, id: newDraftId };
}

export function deleteDraft(db: GatewayDb, tenantId: string, id: string) {
  const result = db.prepare("DELETE FROM campaign_drafts WHERE id = ? AND tenant_id = ?").run(id, tenantId);
  return Number(result.changes) > 0;
}

export function campaignContent(db: GatewayDb, tenantId: string, batchId: string) {
  const batch = ownedBatch(db, tenantId, batchId);
  if (!batch) return null;
  const path = join(workDir(), `${batchId}.${String(batch.format)}`);
  const content = existsSync(path) ? readFileSync(path, "utf8") : "";
  return { batch, content, format: String(batch.format) };
}