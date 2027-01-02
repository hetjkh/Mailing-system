import type { FastifyRequest } from "fastify";
import type { GatewayDb } from "./db.js";
import {
  getTemplate,
  getTenantById,
  hasPromoConsent,
  listFromEmails,
  listReplyTo,
} from "./db.js";
import { authenticate, ipAllowed, requestIp } from "./auth.js";
import { creditUnitsForBytes } from "./credits.js";
import { asString, fail } from "./errors.js";
import { isValidEmail, splitRecipients } from "./email.js";
import { newAckId, newId, newMessageId } from "./ids.js";
import { buildMail } from "./mime.js";
import { enqueueDelivery } from "./queue.js";
import { writeLedger } from "./tenants.js";
import type { ApiResponse, SendPayload } from "./types.js";

type Attachment = { name: string; bytes: number; ext: string };

export type AdmitOptions = {
  ip?: string;
  ingress?: "json" | "query" | "smtp" | "sftp";
  batchId?: string;
  tenantId?: string;
  skipIpCheck?: boolean;
  skipPromoConsent?: boolean;
};

export function handleSendEmail(
  db: GatewayDb,
  request: FastifyRequest,
  payload: SendPayload,
  options: AdmitOptions = {},
): ApiResponse {
  const custRef = asString(payload.message?.custRef);

  try {
    let tenantId = options.tenantId;
    if (!tenantId) {
      const auth = authenticate(db, request, payload);
      if (!auth.ok) return fail(201, custRef);
      tenantId = auth.tenant.id;
    }

    const tenant = getTenantById(db, tenantId);
    if (!tenant) return fail(201, custRef);
    if (!tenant.active) return fail(204, custRef);
    if (!tenant.apiAccess) return fail(212, custRef);
    if (!tenant.mediaAssigned) return fail(206, custRef);

    const ip = options.ip ?? requestIp(request);
    if (!options.skipIpCheck && !ipAllowed(db, tenant.id, ip)) return fail(203, custRef);

    if (tenant.creditsExpireAt && new Date(tenant.creditsExpireAt).getTime() <= Date.now()) {
      return fail(205, custRef);
    }

    if (payload.version !== undefined && asString(payload.version) !== "1.0") {
      return fail(218, custRef);
    }

    const includeFooter = asString(payload.includeFooter).toLowerCase();
    if (!includeFooter) return fail(221, custRef);
    if (includeFooter !== "yes" && includeFooter !== "no") return fail(218, custRef);

    const message = payload.message;
    if (!message || typeof message !== "object") return fail(217, custRef);

    if (!custRef) {
      return tenant.requireNumericCustRef ? fail(400, custRef) : fail(221, custRef);
    }
    if (tenant.requireNumericCustRef && !/^\d+$/.test(custRef)) {
      return fail(401, custRef);
    }

    const fromEmail = asString(message.fromEmail).trim();
    const fromName = asString(message.fromName).trim();
    const replyTo = asString(message.replyTo).trim();
    const subject = asString(message.subject);
    const html = asString(message.html);
    const text = asString(message.text);
    const recipients = splitRecipients(message.recipient);

    if (!fromEmail || !fromName || !replyTo || recipients.length === 0) {
      return fail(221, custRef);
    }
    if (!isValidEmail(fromEmail) || !isValidEmail(replyTo) || recipients.some((email) => !isValidEmail(email))) {
      return fail(202, custRef);
    }

    const configuredFrom = listFromEmails(db, tenant.id);
    if (!configuredFrom.includes(fromEmail.toLowerCase())) return fail(209, custRef);
    const configuredReply = listReplyTo(db, tenant.id);
    if (!configuredReply.includes(replyTo.toLowerCase())) return fail(210, custRef);

    if (!subject.trim() || subject.length > tenant.subjectMaxLength) return fail(213, custRef);

    const requestType = asString(payload.requestType) || "Single";
    if (requestType !== "Single" && requestType !== "Multiple") return fail(218, custRef);
    if (requestType === "Single" && recipients.length > 1) return fail(220, custRef);
    if (recipients.length > tenant.maxRecipients) return fail(220, custRef);

    const requestedType = asString(payload.trafficType || message.trafficType);
    const tenantType = String(tenant.trafficType);
    if (tenantType !== "all" && requestedType && requestedType !== tenantType) return fail(218, custRef);
    const trafficType = (tenantType === "all" ? (requestedType || "pure_trans") : tenantType) as typeof tenant.trafficType;
    if (trafficType === "promotional") {
      if (includeFooter !== "yes") return fail(218, custRef);
      if (!options.skipPromoConsent && recipients.some((email) => !hasPromoConsent(db, tenant.id, email))) {
        return fail(218, custRef);
      }
    }

    const templateCheck = validateTemplate(db, tenant.id, message.template, html, text);
    if (templateCheck) return fail(templateCheck, custRef);

    const attachments = validateAttachments(message.attachments, tenant.allowedAttachmentExt, tenant.maxAttachmentBytes);
    if ("code" in attachments) return fail(attachments.code, custRef);

    const tagCheck = validateTags(message.mtag);
    if (tagCheck) return fail(tagCheck, custRef);

    const mail = buildMail(db, tenant.id, payload);
    const bodyBytes =
      Buffer.byteLength(mail.html, "utf8") +
      Buffer.byteLength(mail.text, "utf8") +
      attachments.totalBytes +
      mail.attachments.filter((item) => item.cid).reduce((sum, item) => sum + item.content.length, 0);
    if (bodyBytes > tenant.maxMessageBytes) return fail(219, custRef);

    const units = creditUnitsForBytes(bodyBytes) * recipients.length;
    if (tenant.accountType === "prepaid" && tenant.credits < units) return fail(208, custRef);

    const messageId = newMessageId();
    const ackId = newAckId();
    const createdAt = new Date().toISOString();

    db.exec("BEGIN");
    try {
      if (tenant.accountType === "prepaid") {
        const result = db
          .prepare("UPDATE tenants SET credits = credits - ? WHERE id = ? AND credits >= ?")
          .run(units, tenant.id, units);
        if (Number(result.changes) !== 1) {
          db.exec("ROLLBACK");
          return fail(208, custRef);
        }
        writeLedger(db, tenant.id, -units, "send_accept", messageId);
      } else {
        writeLedger(db, tenant.id, -units, "send_accept_postpaid", messageId);
      }

      db.prepare(
        `INSERT INTO messages (
          id, tenant_id, message_id, cust_ref, ack_id, request_ip, credit_units, payload_json, status, created_at,
          traffic_type, ingress, batch_id, ab_variant
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        newId("msg"),
        tenant.id,
        messageId,
        custRef,
        ackId,
        ip,
        units,
        JSON.stringify({ ...payload, trafficType }),
        "accepted",
        createdAt,
        trafficType,
        options.ingress ?? "json",
        options.batchId ?? null,
        typeof (payload as { abVariant?: unknown }).abVariant === "string" ? String((payload as { abVariant?: unknown }).abVariant).slice(0, 1) : null,
      );
      enqueueDelivery(db, tenant.id, messageId, trafficType);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return {
      requestStatus: "success",
      statusCode: "200",
      statusDesc: "Request accepted successfully",
      ackId,
      messageId,
      custRef,
    };
  } catch {
    return fail(211, custRef);
  }
}

function validateTemplate(
  db: GatewayDb,
  tenantId: string,
  template: unknown,
  html: string,
  text: string,
): 207 | 214 | 215 | 221 | null {
  if (template === undefined || template === null || template === "") {
    if (!html && !text) return 221;
    return null;
  }
  if (typeof template !== "object") return 207;
  const value = template as { templateId?: unknown; templateValues?: unknown; groupId?: unknown };
  const templateId = asString(value.templateId);
  if (!templateId) return 207;
  if (value.templateValues === undefined || value.templateValues === null || typeof value.templateValues !== "object") {
    return 207;
  }

  const stored = getTemplate(db, tenantId, templateId);
  if (!stored) return 207;

  const groupId = asString(value.groupId);
  if (groupId) {
    if (!stored.groupId) return 214;
    if (stored.groupId !== groupId) return 215;
  }
  return null;
}

function validateAttachments(
  attachments: unknown,
  allowedExt: string[],
  maxBytes: number,
): { totalBytes: number; items: Attachment[] } | { code: 222 } {
  if (attachments === undefined || attachments === null) return { totalBytes: 0, items: [] };
  if (!Array.isArray(attachments)) return { code: 222 };

  let totalBytes = 0;
  const items: Attachment[] = [];
  for (const raw of attachments) {
    if (!raw || typeof raw !== "object") return { code: 222 };
    const name = asString((raw as { name?: unknown }).name);
    const data = asString((raw as { attachmentData?: unknown }).attachmentData);
    const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
    if (!name || !ext || !allowedExt.includes(ext) || !data) return { code: 222 };
    let decoded: Buffer;
    try {
      decoded = Buffer.from(data, "base64");
    } catch {
      return { code: 222 };
    }
    if (decoded.length === 0 || decoded.length > maxBytes) return { code: 222 };
    totalBytes += decoded.length;
    items.push({ name, bytes: decoded.length, ext });
  }
  return { totalBytes, items };
}

function validateTags(mtag: unknown): 218 | null {
  if (mtag === undefined || mtag === null) return null;
  if (typeof mtag !== "object" || Array.isArray(mtag)) return 218;
  const entries = Object.entries(mtag as Record<string, unknown>);
  if (entries.length > 10) return 218;
  for (const [key, value] of entries) {
    if (!/^mtag([1-9]|10)$/.test(key)) return 218;
    if (typeof value !== "string" || value.length > 50) return 218;
  }
  return null;
}
