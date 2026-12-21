import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function dbPath(): string {
  return resolve(process.env.GATEWAY_DB ?? "data/gateway.sqlite");
}

export function adminApiKey(): string {
  return process.env.ADMIN_API_KEY ?? "dev-admin-key";
}

export function listenPort(): number {
  return Number(process.env.PORT ?? 3000);
}

export function outboxDir(): string {
  return resolve(process.env.OUTBOX_DIR ?? "data/outbox");
}

export function smtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const tlsServername = process.env.SMTP_TLS_SERVERNAME?.trim() || undefined;
  // Hyvor cert is often for mx.<instance> while clients connect by VPS IP.
  const rejectUnauthorized = process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== "false";
  return {
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true" || Number(process.env.SMTP_PORT ?? 587) === 465,
    requireTLS: process.env.SMTP_REQUIRE_TLS !== "false",
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS.replace(/\s+/g, ""),
          }
        : undefined,
    tls: {
      servername: tlsServername,
      rejectUnauthorized,
    },
  };
}

export function deliveryPollMs(): number {
  return Number(process.env.DELIVERY_POLL_MS ?? 400);
}

export function deliveryMaxAttempts(): number {
  return Number(process.env.DELIVERY_MAX_ATTEMPTS ?? 5);
}

export function deliveryRetryBaseMs(): number {
  return Number(process.env.DELIVERY_RETRY_BASE_MS ?? 2000);
}

export function webhookMaxAttempts(): number {
  return Number(process.env.WEBHOOK_MAX_ATTEMPTS ?? 5);
}

export function webhookRetryBaseMs(): number {
  return Number(process.env.WEBHOOK_RETRY_BASE_MS ?? 2000);
}

export function webhookTimeoutMs(): number {
  return Number(process.env.WEBHOOK_TIMEOUT_MS ?? 5000);
}

export function publicBaseUrl(): string {
  return (process.env.PUBLIC_BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
}

export function smtpIngressPort(): number {
  return Number(process.env.SMTP_INGRESS_PORT ?? 2525);
}

export function httpsPort(): number {
  return Number(process.env.HTTPS_PORT ?? 3443);
}

export function sftpPort(): number {
  return Number(process.env.SFTP_PORT ?? 2222);
}

export function ftpPort(): number {
  return Number(process.env.FTP_PORT ?? 2121);
}

export function sftpInboxDir(): string {
  return resolve(process.env.SFTP_INBOX_DIR ?? "data/sftp/inbox");
}

export function sftpProcessedDir(): string {
  return resolve(process.env.SFTP_PROCESSED_DIR ?? "data/sftp/processed");
}

export function ensureDbDir(path: string): void {
  mkdirSync(dirname(path), { recursive: true });
}
