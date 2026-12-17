import { publicBaseUrl } from "./config.js";
import type { GatewayDb } from "./db.js";
import { addPromoConsent, getTenantByUsername } from "./db.js";
import { newToken } from "./ids.js";
import { handleSendEmail } from "./sendEmail.js";
import { stubRequest } from "./auth.js";
import { listFromEmails, listReplyTo } from "./db.js";

export function requestDoubleOptIn(db: GatewayDb, tenantId: string, email: string): { token: string; confirmUrl: string } {
  const token = newToken();
  db.prepare(
    "INSERT OR REPLACE INTO promo_consent_pending (token, tenant_id, email, created_at) VALUES (?, ?, ?, ?)",
  ).run(token, tenantId, email.toLowerCase(), new Date().toISOString());
  const confirmUrl = `${publicBaseUrl()}/consent/confirm/${token}`;
  sendConfirmMail(db, tenantId, email, confirmUrl);
  return { token, confirmUrl };
}

export function confirmDoubleOptIn(db: GatewayDb, token: string): { email: string; tenantId: string } | null {
  const row = db.prepare("SELECT tenant_id, email FROM promo_consent_pending WHERE token = ?").get(token) as
    | { tenant_id: string; email: string }
    | undefined;
  if (!row) return null;
  addPromoConsent(db, row.tenant_id, row.email, "double-opt-in");
  db.prepare("DELETE FROM promo_consent_pending WHERE token = ?").run(token);
  return { email: row.email, tenantId: row.tenant_id };
}

export function requestDoubleOptInByUsername(
  db: GatewayDb,
  username: string,
  email: string,
): { token: string; confirmUrl: string } | null {
  const tenant = getTenantByUsername(db, username);
  if (!tenant) return null;
  return requestDoubleOptIn(db, tenant.id, email);
}

function sendConfirmMail(db: GatewayDb, tenantId: string, email: string, confirmUrl: string): void {
  const fromEmail = listFromEmails(db, tenantId)[0];
  const replyTo = listReplyTo(db, tenantId)[0] ?? fromEmail;
  if (!fromEmail || !replyTo) return;
  handleSendEmail(
    db,
    stubRequest(),
    {
      version: "1.0",
      includeFooter: "yes",
      message: {
        custRef: `doi${Date.now()}`,
        fromEmail,
        fromName: "Subscriptions",
        replyTo,
        recipient: email,
        subject: "Confirm your subscription",
        text: `Please confirm your subscription: ${confirmUrl}`,
        html: `<p>Please confirm your subscription.</p><p><a href="${confirmUrl}">Confirm</a></p>`,
      },
    },
    { tenantId, skipIpCheck: true, skipPromoConsent: true, ingress: "json" },
  );
}
