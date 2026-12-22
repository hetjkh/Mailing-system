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
  attachments: {
    filename: string;
    content: Buffer;
    cid?: string;
    contentDisposition?: "inline" | "attachment";
    contentType?: string;
  }[];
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
  let subject = asString(message.subject);
  let fromName = asString(message.fromName);

  const inlineImages: BuiltMail["attachments"] = [];

  if (template?.templateId) {
    const stored = getTemplate(db, tenantId, asString(template.templateId));
    if (stored) {
      html = stored.html;
      text = stored.text;
      const values =
        template.templateValues && typeof template.templateValues === "object"
          ? (template.templateValues as Record<string, unknown>)
          : {};
      html = applyTemplateValues(html, values, true);
      text = applyTemplateValues(text, values);
      subject = applyTemplateValues(subject, values);
      fromName = applyTemplateValues(fromName, values);
    }
  } else {
    const values = message.templateValues;
    if (values && typeof values === "object" && !Array.isArray(values)) {
      const map = values as Record<string, unknown>;
      html = applyTemplateValues(html, map, true);
      text = applyTemplateValues(text, map);
      subject = applyTemplateValues(subject, map);
      fromName = applyTemplateValues(fromName, map);
    }
  }

  const embedded = extractDesignImages(html);
  html = embedded.html;
  inlineImages.push(...embedded.images);

  if (asString(payload.includeFooter).toLowerCase() === "yes") {
    const footer = getTenantById(db, tenantId)?.footerText || DEFAULT_FOOTER;
    if (text) text += `\n\n--\n${footer}`;
    if (html) {
      const footerHtml = `<hr><p>${escapeHtml(footer)}</p>`;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${footerHtml}</body>`) : html + footerHtml;
    }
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
    fromName,
    replyTo: asString(message.replyTo),
    recipients: splitRecipients(message.recipient),
    subject,
    text,
    html,
    attachments: [...attachments, ...inlineImages],
  };
}

const DESIGN_META = "<!--mail-design:";

function extractDesignImages(html: string): { html: string; images: BuiltMail["attachments"] } {
  const start = html.indexOf(DESIGN_META);
  if (start < 0) return { html, images: [] };
  const end = html.indexOf("-->", start);
  if (end < 0) return { html, images: [] };
  const images: BuiltMail["attachments"] = [];
  try {
    const design = JSON.parse(decodeURIComponent(html.slice(start + DESIGN_META.length, end))) as {
      logoImage?: string;
      mainImage?: string;
      extraImage?: string;
    };
    const sources: [string, string | undefined, string][] = [
      ["design-logo", design.logoImage, "logo"],
      ["design-main", design.mainImage, "image"],
      ["design-extra", design.extraImage, "extra-image"],
    ];
    for (const [cid, dataUrl, filename] of sources) {
      if (!dataUrl || !html.includes(`cid:${cid}`)) continue;
      const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
      if (!match) continue;
      const ext = match[1] === "image/jpeg" ? "jpg" : match[1]!.split("/")[1];
      images.push({
        filename: `${filename}.${ext}`,
        content: Buffer.from(match[2]!.replace(/\s/g, ""), "base64"),
        cid,
        contentDisposition: "inline",
        contentType: match[1],
      });
    }
  } catch {
    // Keep the message if the saved design data cannot be read.
  }
  return { html: html.slice(0, start) + html.slice(end + 3).replace(/^\n/, ""), images };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function normalizeVariable(value: string) {
  return value.trim().toLowerCase().replace(/[\s_.-]+/g, "");
}

function applyTemplateValues(body: string, values: Record<string, unknown>, html = false): string {
  const lookup = new Map<string, string>();
  for (const [key, value] of Object.entries(values)) {
    const normalized = normalizeVariable(key);
    if (!lookup.has(normalized)) lookup.set(normalized, value == null ? "" : String(value));
  }
  const source = applyConditions(body, (name) => lookup.get(normalizeVariable(name)));
  const replace = (match: string, raw: string) => {
    const [name, ...fallbackParts] = raw.split("|");
    const fallback = fallbackParts.length ? fallbackParts.join("|").trim() : undefined;
    const value = lookup.get(normalizeVariable(name!));
    if (value === undefined || (value === "" && fallback !== undefined)) {
      if (fallback !== undefined) return html ? escapeHtml(fallback) : fallback;
      return match;
    }
    return html ? escapeHtml(value) : value;
  };
  return source
    .replace(/\{\{\s*([^{}]+?)\s*\}\}/g, replace)
    .replace(/(?<!\{)\{([A-Za-z][A-Za-z0-9_ .-]*)\}(?!\})/g, replace);
}

export function conditionMatches(condition: string, lookup: (name: string) => string | undefined) {
  const match = /^\s*(.+?)(?:\s*(==|!=|=)\s*|\s+(contains)\s+)(.*?)\s*$/.exec(condition) ?? /^\s*(.+?)\s*$/.exec(condition);
  if (!match) return false;
  const actual = (lookup(match[1]!) ?? "").trim();
  const operator = match.length > 2 ? match[2] || match[3] : undefined;
  const expected = (match[4] ?? "").replace(/^["']|["']$/g, "").trim();
  if (!operator) return actual.length > 0;
  if (operator === "contains") return actual.toLowerCase().includes(expected.toLowerCase());
  if (operator === "!=") return actual.toLowerCase() !== expected.toLowerCase();
  return actual.toLowerCase() === expected.toLowerCase();
}

export function applyConditions(source: string, lookup: (name: string) => string | undefined) {
  let result = source;
  for (let pass = 0; pass < 5 && result.includes("{{#if"); pass += 1) {
    result = result.replace(
      /\{\{#if\s+([^{}]+?)\s*\}\}((?:(?!\{\{#if)[\s\S])*?)(?:\{\{else\}\}((?:(?!\{\{#if)[\s\S])*?))?\{\{\/if\}\}/g,
      (_match, condition: string, yes: string, no?: string) => (conditionMatches(condition, lookup) ? yes : no ?? ""),
    );
  }
  return result;
}
