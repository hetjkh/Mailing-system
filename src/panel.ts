import type { FastifyReply, FastifyRequest } from "fastify";
import type { GatewayDb } from "./db.js";
import {
  getBatch,
  getMessageByMid,
  getTenantById,
  getTenantByUsername,
  listBatches,
  listDeliveryReports,
  listEngagementEvents,
  listFromEmails,
  listPromoConsent,
  listReplyTo,
  listTemplates,
  listTrackingTokens,
  listWebhookJobs,
  setTenantWebhook,
  addPromoConsent,
} from "./db.js";
import { verifySecret } from "./crypto.js";
import { newToken } from "./ids.js";
import { tenantAnalytics } from "./analytics.js";
import { publicBaseUrl } from "./config.js";
import { createBatch, processQueuedBatches } from "./batch.js";
import { applyCampaignOptions, type CampaignOptions } from "./campaigns.js";
import { requestDoubleOptIn } from "./consent.js";
import { isValidEmail } from "./email.js";
import { isValidWebhookUrl } from "./webhook.js";
import { stubRequest } from "./auth.js";
import { handleSendEmail } from "./sendEmail.js";
import { upsertTemplate } from "./tenants.js";

export function loginPanel(db: GatewayDb, username: string, password: string) {
  const tenant = getTenantByUsername(db, username);
  if (!tenant || !verifySecret(password, tenant.passwordHash) || !tenant.active) return null;
  const token = newToken();
  db.prepare("INSERT INTO panel_sessions (token, tenant_id, created_at) VALUES (?, ?, ?)").run(
    token,
    tenant.id,
    new Date().toISOString(),
  );
  const profile = panelProfile(db, tenant.id);
  return { token, tenantId: tenant.id, reporting: tenant.reporting, username: tenant.username, profile };
}

export function panelTenantId(db: GatewayDb, request: FastifyRequest): string | null {
  const header = request.headers.authorization ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const row = db.prepare("SELECT tenant_id FROM panel_sessions WHERE token = ?").get(token) as
    | { tenant_id: string }
    | undefined;
  return row?.tenant_id ?? null;
}

export function requirePanel(db: GatewayDb, request: FastifyRequest, reply: FastifyReply): string | null {
  const tenantId = panelTenantId(db, request);
  if (!tenantId) {
    reply.code(401).send({ error: "unauthorized" });
    return null;
  }
  return tenantId;
}

export function panelProfile(db: GatewayDb, tenantId: string) {
  const tenant = getTenantById(db, tenantId);
  if (!tenant) return null;
  return {
    id: tenant.id,
    name: tenant.name,
    username: tenant.username,
    credits: tenant.credits,
    trafficType: tenant.trafficType,
    reporting: tenant.reporting,
    accountType: tenant.accountType,
    webhookUrl: tenant.webhookUrl,
    webhookFormat: tenant.webhookFormat,
    fromAddresses: listFromEmails(db, tenantId),
    replyTo: listReplyTo(db, tenantId),
  };
}

export function panelMessages(db: GatewayDb, tenantId: string) {
  return db
    .prepare(
      `SELECT message_id, cust_ref, status, credit_units, created_at, traffic_type, ingress,
              json_extract(payload_json, '$.message.recipient') AS recipient,
              json_extract(payload_json, '$.message.subject') AS subject,
              (SELECT r.status_desc FROM delivery_reports r
                WHERE r.message_id = messages.message_id AND r.tenant_id = messages.tenant_id
                ORDER BY r.processed_at DESC, r.rowid DESC LIMIT 1) AS status_desc,
              (SELECT r.esp_reason FROM delivery_reports r
                WHERE r.message_id = messages.message_id AND r.tenant_id = messages.tenant_id
                ORDER BY r.processed_at DESC, r.rowid DESC LIMIT 1) AS failure_reason
       FROM messages WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100`,
    )
    .all(tenantId);
}

export function panelAnalytics(db: GatewayDb, tenantId: string) {
  return tenantAnalytics(db, tenantId);
}

export function panelMessageDetail(db: GatewayDb, tenantId: string, messageId: string) {
  const row = getMessageByMid(db, messageId);
  if (!row || row.tenant_id !== tenantId) return null;
  const base = publicBaseUrl();
  let preview: {
    subject: string;
    fromName: string;
    fromEmail: string;
    replyTo: string;
    html: string;
    text: string;
  } | null = null;
  try {
    const parsed = JSON.parse(String(row.payload_json ?? "{}")) as {
      message?: Record<string, unknown>;
    };
    const msg = parsed?.message ?? {};
    preview = {
      subject: String(msg.subject ?? ""),
      fromName: String(msg.fromName ?? ""),
      fromEmail: String(msg.fromEmail ?? ""),
      replyTo: String(msg.replyTo ?? ""),
      html: String(msg.html ?? ""),
      text: String(msg.text ?? ""),
    };
  } catch {
    preview = null;
  }
  return {
    messageId: row.message_id,
    custRef: row.cust_ref,
    status: row.status,
    creditUnits: row.credit_units,
    createdAt: row.created_at,
    trafficType: row.traffic_type,
    ingress: row.ingress,
    preview,
    reports: listDeliveryReports(db, messageId),
    events: listEngagementEvents(db, messageId),
    webhooks: listWebhookJobs(db, messageId),
    tracking: listTrackingTokens(db, messageId).map((item) => ({
      ...item,
      url:
        item.kind === "open"
          ? `${base}/t/o/${item.token}`
          : item.kind === "click"
            ? `${base}/t/c/${item.token}`
            : `${base}/t/u/${item.token}`,
    })),
  };
}

export function panelResendFailedMessage(
  db: GatewayDb,
  tenantId: string,
  messageId: string,
): { ok: true; newMessageId: string; count: number } | { ok: false; error: string } {
  const row = getMessageByMid(db, messageId);
  if (!row || row.tenant_id !== tenantId) return { ok: false, error: "message not found" };
  const reports = listDeliveryReports(db, messageId);
  const failed = Array.from(
    new Set(
      reports
        .filter((r) => String(r.status ?? "") === "hard" && isValidEmail(String(r.to_email ?? "")))
        .map((r) => String(r.to_email)),
    ),
  );
  if (!failed.length) return { ok: false, error: "No failed recipients found to resend" };

  let parsed: { version?: string; includeFooter?: string; message?: Record<string, unknown> } = {};
  try {
    parsed = JSON.parse(String(row.payload_json ?? "{}"));
  } catch {
    return { ok: false, error: "Could not read original message payload" };
  }
  const msg = parsed.message ?? {};
  const result = handleSendEmail(
    db,
    stubRequest(),
    {
      version: parsed.version ?? "1.0",
      includeFooter: parsed.includeFooter ?? "no",
      requestType: failed.length > 1 ? "Multiple" : "Single",
      message: {
        ...msg,
        custRef: `${String(msg.custRef ?? row.cust_ref)}-retry-${Date.now()}`,
        recipient: failed.join(","),
      },
    } as never,
    { tenantId, skipIpCheck: true, ingress: "json" },
  );
  if (result.requestStatus !== "success" || !result.messageId) {
    return { ok: false, error: result.statusDesc || "Resend failed" };
  }
  return { ok: true, newMessageId: result.messageId, count: failed.length };
}

export function panelTemplates(db: GatewayDb, tenantId: string) {
  return listTemplates(db, tenantId).map((row) => ({
    templateId: row.template_id,
    groupId: row.group_id,
    html: row.html,
    text: row.text,
  }));
}

export function panelSaveTemplate(
  db: GatewayDb,
  tenantId: string,
  input: { templateId?: string; html?: string; text?: string; groupId?: string | null },
): { ok: true; templateId: string } | { ok: false; error: string } {
  const templateId = String(input.templateId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(templateId)) {
    return { ok: false, error: "template name can use letters, numbers, underscores, and hyphens" };
  }
  const html = String(input.html ?? "");
  const text = String(input.text ?? "");
  if (!html.trim() && !text.trim()) return { ok: false, error: "template content is required" };
  upsertTemplate(db, tenantId, templateId, html, text, input.groupId ? String(input.groupId) : null);
  return { ok: true, templateId };
}

export function panelDeleteTemplate(db: GatewayDb, tenantId: string, templateId: string) {
  const result = db.prepare("DELETE FROM templates WHERE tenant_id = ? AND template_id = ?").run(tenantId, templateId);
  return Number(result.changes) > 0;
}

export async function panelCreateBatch(
  db: GatewayDb,
  tenantId: string,
  input: { filename?: string; format?: "csv" | "jsonl"; content: string },
  options: CampaignOptions = {},
) {
  const format = input.format === "jsonl" ? "jsonl" : "csv";
  const created = createBatch(db, tenantId, input.filename ?? `upload.${format}`, format, input.content);
  const applied = applyCampaignOptions(db, tenantId, created.batchId, options);
  if (!options.background && !applied.scheduledAt) {
    await processQueuedBatches(db, stubRequest());
  }
  return { ...created, batch: getBatch(db, created.batchId), scheduledAt: applied.scheduledAt };
}

export function panelSetWebhook(
  db: GatewayDb,
  tenantId: string,
  url: string | null,
  format: "json" | "query" = "json",
): { ok: true } | { ok: false; error: string } {
  if (url && !isValidWebhookUrl(url)) return { ok: false, error: "webhook url must be http or https" };
  setTenantWebhook(db, tenantId, url?.trim() || null, format);
  return { ok: true };
}

export function panelConsent(
  db: GatewayDb,
  tenantId: string,
  email: string,
  mode: "single" | "double" = "single",
) {
  if (!isValidEmail(email)) return { ok: false as const, error: "valid email is required" };
  if (mode === "double") {
    const pending = requestDoubleOptIn(db, tenantId, email);
    return { ok: true as const, pending: true, email: email.toLowerCase(), confirmUrl: pending.confirmUrl };
  }
  addPromoConsent(db, tenantId, email, "client-panel");
  return { ok: true as const, email: email.toLowerCase(), consent: listPromoConsent(db, tenantId) };
}

export function panelListBatches(db: GatewayDb, tenantId: string) {
  return listBatches(db, tenantId);
}

export function panelListConsent(db: GatewayDb, tenantId: string) {
  return listPromoConsent(db, tenantId);
}

export function panelDlr(db: GatewayDb, tenantId: string, messageId: string) {
  if (!/^\d+$/.test(messageId)) return null;
  const stored = getMessageByMid(db, messageId);
  if (!stored || stored.tenant_id !== tenantId) return null;
  const reports = listDeliveryReports(db, messageId);
  return {
    requestStatus: "success",
    statusCode: "200",
    statusDesc: "Delivery report fetched",
    messageId,
    custRef: stored.cust_ref,
    deliveryStatus: stored.status,
    latestReport: reports.at(-1) ?? null,
    reports,
  };
}
