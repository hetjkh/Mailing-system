import { publicBaseUrl } from "./config.js";
import type { GatewayDb } from "./db.js";
import { newId, newToken } from "./ids.js";
import type { BuiltMail } from "./mime.js";
import { enqueueEngagementWebhook } from "./webhook.js";

export type TrackingToken = {
  token: string;
  tenant_id: string;
  message_id: string;
  cust_ref: string;
  to_email: string;
  kind: "open" | "click" | "unsubscribe";
  destination_url: string | null;
};

const PIXEL_GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");

export function trackingPixel(): Buffer {
  return PIXEL_GIF;
}

export function applyTracking(
  db: GatewayDb,
  input: {
    tenantId: string;
    messageId: string;
    custRef: string;
    recipient: string;
    mail: BuiltMail;
  },
): BuiltMail {
  const openToken = ensureToken(db, { ...input, kind: "open" });
  const unsubToken = ensureToken(db, { ...input, kind: "unsubscribe" });
  const base = publicBaseUrl();
  const openUrl = `${base}/t/o/${openToken}`;
  const unsubscribeUrl = `${base}/t/u/${unsubToken}`;

  let html = input.mail.html;
  let text = input.mail.text;

  if (html) {
    html = rewriteHtmlLinks(db, input, html, base);
    html += `<img src="${openUrl}" width="1" height="1" alt="" />`;
    html += `<p><a href="${unsubscribeUrl}">Unsubscribe</a></p>`;
  }
  if (text) {
    text = rewriteTextLinks(db, input, text, base);
    text += `\n\nUnsubscribe: ${unsubscribeUrl}`;
  }

  return { ...input.mail, html, text, unsubscribeUrl };
}

export function getTrackingToken(db: GatewayDb, token: string): TrackingToken | null {
  const row = db.prepare("SELECT * FROM tracking_tokens WHERE token = ?").get(token) as TrackingToken | undefined;
  return row ?? null;
}

export function recordEngagement(
  db: GatewayDb,
  token: TrackingToken,
  eventType: "1" | "2" | "unsubscribe",
  destinationUrl?: string | null,
  ipAddress?: string,
): string {
  const createdAt = new Date();
  const eventId = newId("eng");
  db.prepare(
    `INSERT INTO engagement_events (
      id, tenant_id, message_id, cust_ref, to_email, event_type, destination_url, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    eventId,
    token.tenant_id,
    token.message_id,
    token.cust_ref,
    token.to_email,
    eventType,
    destinationUrl ?? null,
    createdAt.toISOString(),
  );

  const payload = buildEngagementPayload(token, eventType, createdAt, destinationUrl, ipAddress);
  enqueueEngagementWebhook(db, token.tenant_id, eventId, token.message_id, payload);
  return eventId;
}

export function suppressUnsubscribed(db: GatewayDb, token: TrackingToken): void {
  db.prepare(
    "INSERT OR REPLACE INTO suppression (tenant_id, email, reason, created_at) VALUES (?, ?, 'unsubscribe', ?)",
  ).run(token.tenant_id, token.to_email.toLowerCase(), new Date().toISOString());
}

function buildEngagementPayload(
  token: TrackingToken,
  eventType: "1" | "2" | "unsubscribe",
  createdAt: Date,
  destinationUrl?: string | null,
  ipAddress?: string,
) {
  const eventDate = createdAt.toISOString().slice(0, 10);
  const eventTime = createdAt.toISOString().slice(11, 19);
  const payload: Record<string, unknown> = {
    message_id: token.message_id,
    MID: token.message_id,
    CustRef: token.cust_ref,
    to_email: token.to_email,
    To_Email: token.to_email,
    event_type: eventType,
    event_date: eventDate,
    event_time: eventTime,
  };
  if (eventType === "2") payload.destination_url = destinationUrl ?? "";
  if (eventType === "unsubscribe") {
    payload.Unsubscribe_Time = createdAt.toISOString();
    payload.IP_ADDRESS = ipAddress ?? "";
  }
  return payload;
}

function ensureToken(
  db: GatewayDb,
  input: {
    tenantId: string;
    messageId: string;
    custRef: string;
    recipient: string;
    kind: "open" | "click" | "unsubscribe";
    destinationUrl?: string;
  },
): string {
  const existing = db
    .prepare(
      `SELECT token FROM tracking_tokens
       WHERE message_id = ? AND to_email = ? AND kind = ? AND IFNULL(destination_url, '') = ?`,
    )
    .get(input.messageId, input.recipient, input.kind, input.destinationUrl ?? "") as { token: string } | undefined;
  if (existing) return existing.token;

  const token = newToken();
  db.prepare(
    `INSERT INTO tracking_tokens (
      token, tenant_id, message_id, cust_ref, to_email, kind, destination_url, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    token,
    input.tenantId,
    input.messageId,
    input.custRef,
    input.recipient,
    input.kind,
    input.destinationUrl ?? null,
    new Date().toISOString(),
  );
  return token;
}

function rewriteHtmlLinks(
  db: GatewayDb,
  input: { tenantId: string; messageId: string; custRef: string; recipient: string },
  html: string,
  base: string,
): string {
  return html.replace(/href\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi, (_match, quote: string, url: string) => {
    if (url.startsWith(`${base}/t/`)) return `href=${quote}${url}${quote}`;
    const token = ensureToken(db, { ...input, kind: "click", destinationUrl: url });
    return `href=${quote}${base}/t/c/${token}${quote}`;
  });
}

function rewriteTextLinks(
  db: GatewayDb,
  input: { tenantId: string; messageId: string; custRef: string; recipient: string },
  text: string,
  base: string,
): string {
  return text.replace(/https?:\/\/[^\s<>"']+/gi, (url) => {
    if (url.startsWith(`${base}/t/`)) return url;
    const token = ensureToken(db, { ...input, kind: "click", destinationUrl: url });
    return `${base}/t/c/${token}`;
  });
}

export function isSafeRedirect(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
