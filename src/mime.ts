import { getTemplate, getTenantById, type GatewayDb } from "./db.js";
import { asString } from "./errors.js";
import { splitRecipients } from "./email.js";
import type { SendPayload } from "./types.js";

export type BuiltMail = {
  fromEmail: string;
  fromName: string;
  replyTo: string;
  recipients: string[];
  subject: string;
  text: string;
  html: string;
  attachments: { filename: string; content: Buffer }[];
  unsubscribeUrl?: string;
};

const DEFAULT_FOOTER = "You received this email from an authorized sender.";

export function buildMail(db: GatewayDb, tenantId: string, payload: SendPayload): BuiltMail {
  const message = payload.message ?? {};
  const template = message.template && typeof message.template === "object"
    ? (message.template as { templateId?: unknown; templateValues?: unknown })
    : null;

  let html = asString(message.html);
  let text = asString(message.text);

  if (template?.templateId) {
    const stored = getTemplate(db, tenantId, asString(template.templateId));
    if (stored) {
      html = stored.html;
      text = stored.text;
      const values =
        template.templateValues && typeof template.templateValues === "object"
          ? (template.templateValues as Record<string, unknown>)
          : {};
      html = applyTemplateValues(html, values);
      text = applyTemplateValues(text, values);
    }
  }

  if (asString(payload.includeFooter).toLowerCase() === "yes") {
    const footer = getTenantById(db, tenantId)?.footerText || DEFAULT_FOOTER;
    if (text) text += `\n\n--\n${footer}`;
    if (html) html += `<hr><p>${escapeHtml(footer)}</p>`;
  }

  const attachments = Array.isArray(message.attachments)
    ? message.attachments.flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const name = asString((raw as { name?: unknown }).name);
        const data = asString((raw as { attachmentData?: unknown }).attachmentData);
        if (!name || !data) return [];
        return [{ filename: name, content: Buffer.from(data, "base64") }];
      })
    : [];

  return {
    fromEmail: asString(message.fromEmail),
    fromName: asString(message.fromName),
    replyTo: asString(message.replyTo),
    recipients: splitRecipients(message.recipient),
    subject: asString(message.subject),
    text,
    html,
    attachments,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function applyTemplateValues(body: string, values: Record<string, unknown>): string {
  let output = body;
  for (const [key, value] of Object.entries(values)) {
    const rendered = value == null ? "" : String(value);
    output = output.replaceAll(`{{${key}}}`, rendered).replaceAll(`{${key}}`, rendered);
  }
  return output;
}
