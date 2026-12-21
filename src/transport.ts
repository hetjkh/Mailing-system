import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import nodemailer from "nodemailer";
import { outboxDir, smtpConfig } from "./config.js";
import type { RelayOutcome } from "./dlr.js";
import type { BuiltMail } from "./mime.js";

export type MailTransport = {
  route: string;
  send(mail: BuiltMail, meta: { messageId: string; custRef: string }): Promise<RelayOutcome>;
};

export function createTransport(): MailTransport {
  const smtp = smtpConfig();
  if (smtp) return smtpTransport(smtp);
  return fileSinkTransport();
}

function smtpTransport(smtp: NonNullable<ReturnType<typeof smtpConfig>>): MailTransport {
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    requireTLS: smtp.requireTLS,
    auth: smtp.auth,
    tls: smtp.tls,
  });

  return {
    route: `smtp:${smtp.host}:${smtp.port}`,
    async send(mail, meta) {
      try {
        const info = await transporter.sendMail(toNodemailer(mail, meta));
        return {
          ok: true,
          responseCode: 250,
          response: typeof info.response === "string" ? info.response : "250 OK",
        };
      } catch (error) {
        return smtpError(error);
      }
    },
  };
}

function fileSinkTransport(): MailTransport {
  return {
    route: "local-sink",
    async send(mail, meta) {
      const dir = outboxDir();
      mkdirSync(dir, { recursive: true });
      const transporter = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
      const info = await transporter.sendMail(toNodemailer(mail, meta));
      const raw = Buffer.isBuffer(info.message) ? info.message : Buffer.from(String(info.message ?? ""));
      writeFileSync(join(dir, `${meta.messageId}.eml`), raw);
      return { ok: true, responseCode: 250, response: "250 queued to local sink" };
    },
  };
}

function toNodemailer(mail: BuiltMail, meta: { messageId: string; custRef: string }) {
  return {
    from: { name: mail.fromName, address: mail.fromEmail },
    replyTo: mail.replyTo,
    to: mail.recipients,
    subject: mail.subject,
    text: mail.text || undefined,
    html: mail.html || undefined,
    attachments: mail.attachments,
    headers: {
      "X-Message-Id": meta.messageId,
      "X-Cust-Ref": meta.custRef,
      ...(mail.unsubscribeUrl
        ? {
            "List-Unsubscribe": `<${mail.unsubscribeUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : {}),
    },
  };
}

function smtpError(error: unknown): RelayOutcome {
  const err = error as { responseCode?: number; response?: string; code?: string; message?: string };
  return {
    ok: false,
    responseCode: err.responseCode,
    response: err.response || err.message,
    errorCode: err.code,
  };
}
