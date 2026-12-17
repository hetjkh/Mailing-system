import type { FastifyRequest } from "fastify";
import type { GatewayDb } from "./db.js";
import { asString, fail } from "./errors.js";
import { handleSendEmail } from "./sendEmail.js";
import type { ApiResponse, SendPayload } from "./types.js";

export function handleQuerySend(db: GatewayDb, request: FastifyRequest): ApiResponse {
  const query = {
    ...(request.query as Record<string, unknown>),
    ...((request.body && typeof request.body === "object" ? request.body : {}) as Record<string, unknown>),
  };
  const missing = missingQueryFields(query, request);
  const custRef = asString(query.custRef);
  if (missing) return fail(221, custRef);
  return handleSendEmail(db, request, queryToPayload(query), { ingress: "query" });
}

export function queryToPayload(query: Record<string, unknown>): SendPayload {
  const templateId = asString(query.TemplateID || query.templateId);
  const attachments = parseAttachments(query);
  return {
    version: asString(query.version) || "1.0",
    userName: asString(query.uname || query.userName),
    password: asString(query.pass || query.password),
    key: asString(query.key) || undefined,
    includeFooter: asString(query.includeFooter) || "yes",
    requestType: asString(query.requestType) || "Single",
    trafficType: asString(query.trafficType) || undefined,
    message: {
      custRef: asString(query.custRef),
      fromEmail: asString(query.fromEmail),
      fromName: asString(query.fromName),
      replyTo: asString(query.replyTo),
      recipient: asString(query.toEmail || query.recipient),
      subject: asString(query.subject),
      text: asString(query.msgPlain || query.text),
      html: asString(query.msgHTML || query.html),
      template: templateId
        ? { templateId, templateValues: parseTemplateValues(asString(query.TemplateValues || query.templateValues)) }
        : undefined,
      attachments: attachments.length ? attachments : undefined,
    },
  };
}

function missingQueryFields(query: Record<string, unknown>, request: FastifyRequest): boolean {
  const header = String(request.headers.authorization ?? "");
  const hasHeaderAuth = header.toLowerCase().startsWith("basic ") || header.toLowerCase().startsWith("bearer ");
  const hasPayloadAuth =
    (asString(query.uname || query.userName) && asString(query.pass || query.password)) || asString(query.key);
  if (!hasHeaderAuth && !hasPayloadAuth) return true;
  if (!asString(query.fromEmail) || !asString(query.fromName) || !asString(query.replyTo)) return true;
  if (!asString(query.toEmail || query.recipient) || !asString(query.subject) || !asString(query.custRef)) return true;
  const templateId = asString(query.TemplateID || query.templateId);
  if (templateId) return !asString(query.TemplateValues || query.templateValues);
  return !asString(query.msgPlain || query.text);
}

function parseTemplateValues(raw: string): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value ?? "")]),
      );
    }
  } catch {
    // fall through to Unicorn braced format
  }

  const values: Record<string, string> = {};
  const pattern = /([A-Za-z0-9_]+)\s*:\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw))) {
    values[match[1]!] = match[2] ?? "";
  }
  return values;
}

function parseAttachments(query: Record<string, unknown>) {
  const count = Number(query.attachment_count ?? 0);
  if (!Number.isFinite(count) || count <= 0) return [];
  const items: { name: string; attachmentData: string }[] = [];
  for (let i = 0; i < count; i += 1) {
    const name = asString(query[`attachment_name_${i}`] || query[`attachment_name_${i + 1}`]);
    const data = asString(query[`attachment_data_${i}`] || query[`attachment_data_${i + 1}`]);
    if (name && data) items.push({ name, attachmentData: data });
  }
  return items;
}
