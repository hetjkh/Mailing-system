import { connect as netConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { request as httpsRequest } from "node:https";
import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const { Client } = createRequire(import.meta.url)("ssh2") as typeof import("ssh2");
import { ADMIN, send, setup, validPayload } from "./helpers.js";
import { stubRequest } from "../src/auth.js";
import { classifyRelay } from "../src/dlr.js";
import { startFtpServer } from "../src/ftpServer.js";
import { startSftpServer } from "../src/sftpServer.js";
import { startSmtpIngress } from "../src/smtpIngress.js";
import { loadTlsMaterial } from "../src/tls.js";
import { buildApp } from "../src/app.js";
import { processQueuedBatches } from "../src/batch.js";
import type { MailTransport } from "../src/transport.js";
import { processDueWebhooks } from "../src/webhook.js";
import { processDueJobs } from "../src/worker.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

function mockTransport(): MailTransport {
  return {
    route: "mock",
    async send() {
      return { ok: true, responseCode: 250, response: "250 OK" };
    },
  };
}

async function listenWebhook(handler: (body: unknown, req: IncomingMessage, res: ServerResponse) => void) {
  const received: unknown[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      received.push(raw ? JSON.parse(raw) : {});
      handler(raw ? JSON.parse(raw) : {}, req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return {
    received,
    url: `http://127.0.0.1:${address.port}/hook`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function smtpTalk(port: number, lines: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host: "127.0.0.1", port }, () => undefined);
    let buffer = "";
    const replies: string[] = [];
    let step = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      socket.end();
      resolve(replies.join(""));
    };
    const sendNext = () => {
      if (step >= lines.length) {
        finish();
        return;
      }
      const line = lines[step]!;
      step += 1;
      socket.write(line.endsWith("\r\n") || line.endsWith("\n.") || line.includes("\r\n") ? `${line}\r\n` : `${line}\r\n`);
    };
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const parts = buffer.split("\r\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        if (!part) continue;
        replies.push(`${part}\n`);
        if (
          part.startsWith("220") ||
          part.startsWith("221") ||
          part.startsWith("250 ") ||
          part.startsWith("235") ||
          part.startsWith("334") ||
          part.startsWith("354")
        ) {
          sendNext();
        }
      }
    });
    socket.on("error", reject);
    socket.on("end", finish);
  });
}

async function smtpStartTls(port: number): Promise<string> {
  const plain = netConnect({ host: "127.0.0.1", port });
  await new Promise<void>((resolve, reject) => {
    plain.once("connect", resolve);
    plain.once("error", reject);
  });
  const readUntil = (socket: NodeJS.ReadableStream, pred: (text: string) => boolean) =>
    new Promise<string>((resolve, reject) => {
      let text = "";
      const onData = (chunk: Buffer) => {
        text += chunk.toString("utf8");
        if (pred(text)) {
          socket.off("data", onData);
          resolve(text);
        }
      };
      socket.on("data", onData);
      socket.once("error", reject);
    });

  await readUntil(plain, (text) => text.includes("220"));
  plain.write("EHLO localhost\r\n");
  const ehlo = await readUntil(plain, (text) => text.includes("250 AUTH"));
  expect(ehlo).toContain("STARTTLS");
  plain.write("STARTTLS\r\n");
  await readUntil(plain, (text) => text.includes("220 Ready to start TLS"));

  const secure = tlsConnect({ socket: plain, rejectUnauthorized: false, servername: "localhost" });
  await new Promise<void>((resolve, reject) => {
    secure.once("secureConnect", resolve);
    secure.once("error", reject);
  });

  const transcript: string[] = [];
  const sendCmd = async (cmd: string, done: string) => {
    secure.write(`${cmd}\r\n`);
    transcript.push(await readUntil(secure, (text) => text.includes(done)));
  };
  await sendCmd("EHLO localhost", "250 AUTH");
  const auth = Buffer.from("\0demo\0demo-pass").toString("base64");
  await sendCmd(`AUTH PLAIN ${auth}`, "235");
  await sendCmd("MAIL FROM:<alerts@example.com>", "250");
  await sendCmd("RCPT TO:<user@example.com>", "250");
  await sendCmd("DATA", "354");
  secure.write("From: Alerts <alerts@example.com>\r\nTo: user@example.com\r\nSubject: TLS check\r\nX-Cust-Ref: tls-1\r\n\r\nHello TLS\r\n.\r\n");
  transcript.push(await readUntil(secure, (text) => text.includes("250 accepted")));
  secure.write("QUIT\r\n");
  secure.end();
  return transcript.join("");
}

function ftpUpload(port: number, filename: string, content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host: "127.0.0.1", port }, () => undefined);
    let buffer = "";
    let stage: "banner" | "user" | "pass" | "pasv" | "stor" | "done" = "banner";
    const send = (line: string) => socket.write(`${line}\r\n`);
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (stage === "banner" && buffer.includes("220")) {
        stage = "user";
        buffer = "";
        send("USER demo");
        return;
      }
      if (stage === "user" && buffer.includes("331")) {
        stage = "pass";
        buffer = "";
        send("PASS demo-pass");
        return;
      }
      if (stage === "pass" && buffer.includes("230")) {
        stage = "pasv";
        buffer = "";
        send("PASV");
        return;
      }
      if (stage === "pasv" && buffer.includes("227")) {
        const match = /\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/.exec(buffer);
        if (!match) return;
        const dataPort = Number(match[5]) * 256 + Number(match[6]);
        stage = "stor";
        buffer = "";
        send(`STOR ${filename}`);
        const data = netConnect({ host: "127.0.0.1", port: dataPort }, () => {
          data.end(content);
        });
        data.on("error", reject);
        return;
      }
      if (stage === "stor" && buffer.includes("226")) {
        stage = "done";
        send("QUIT");
        socket.end();
        resolve();
        return;
      }
      if (buffer.includes("530") || buffer.includes("550") || buffer.includes("425")) {
        reject(new Error(buffer));
      }
    });
    socket.on("error", reject);
  });
}

function sftpUpload(port: number, filename: string, content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    conn
      .on("ready", () => {
        conn.sftp((err, sftp) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }
          sftp.writeFile(filename, content, (writeErr) => {
            conn.end();
            if (writeErr) reject(writeErr);
            else resolve();
          });
        });
      })
      .on("error", reject)
      .connect({ host: "127.0.0.1", port, username: "demo", password: "demo-pass", readyTimeout: 8000 });
  });
}

function httpsHealth(port: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest({ host: "127.0.0.1", port, path: "/health", rejectUnauthorized: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk as Buffer));
      res.on("end", () => resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("phase 7 PDF completeness", () => {
  const ctx: Array<ReturnType<typeof setup>> = [];
  const servers: Array<{ close: () => void | Promise<void> }> = [];

  afterEach(async () => {
    while (servers.length) await servers.pop()?.close();
    while (ctx.length) {
      const item = ctx.pop();
      await item?.app.close();
      item?.db.close();
    }
  });

  function env() {
    process.env.WEBHOOK_RETRY_BASE_MS = "0";
    const item = setup();
    ctx.push(item);
    return item;
  }

  it("maps PDF hard and soft bounce codes", () => {
    expect(classifyRelay({ ok: false, responseCode: 450, response: "450 mailbox busy" }).status).toBe("hard");
    expect(classifyRelay({ ok: false, responseCode: 421, response: "421 try later" }).retry).toBe(false);
    expect(classifyRelay({ ok: false, response: "550 5.1.1 bad mailbox" }).eventCode).toBe("5.1.1");
    expect(classifyRelay({ ok: false, response: "550 5.7.23 SPF validation failed" }).status).toBe("hard");
    const mailboxFull = classifyRelay({ ok: false, response: "452 5.2.2 mailbox full" });
    expect(mailboxFull.status).toBe("soft");
    expect(mailboxFull.retry).toBe(true);
  });

  it("rejects a query-string send that omits mandatory fields", async () => {
    const { app } = env();
    const params = new URLSearchParams({
      uname: "demo",
      pass: "demo-pass",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      toEmail: "user@example.com",
      replyTo: "alerts@example.com",
      subject: "QS missing ref",
      msgPlain: "Hello",
    });
    const res = await app.inject({ method: "GET", url: `/email?${params.toString()}`, remoteAddress: "127.0.0.1" });
    expect(res.json().statusCode).toBe("221");
  });

  it("posts unsubscribe webhook fields from the spec", async () => {
    const { app, db, tenant } = env();
    const hook = await listenWebhook((_body, _req, res) => {
      res.writeHead(200);
      res.end("ok");
    });
    servers.push(hook);
    await app.inject({
      method: "PUT",
      url: `/admin/tenants/${tenant.id}/webhook`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { url: hook.url, format: "json" },
    });
    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    await processDueJobs(db, mockTransport());
    await processDueWebhooks(db);
    const detail = await app.inject({
      method: "GET",
      url: `/admin/messages/${messageId}`,
      headers: { "x-admin-key": ADMIN },
    });
    const unsub = (detail.json().tracking as { kind: string; token: string }[]).find((item) => item.kind === "unsubscribe");
    await app.inject({ method: "GET", url: `/t/u/${unsub!.token}` });
    await processDueWebhooks(db);
    const event = hook.received.find((item) => (item as { event_type?: unknown }).event_type === "unsubscribe") as
      | Record<string, unknown>
      | undefined;
    expect(event).toMatchObject({
      MID: messageId,
      to_email: "user@example.com",
      subject: "Phase 1 check",
      from_email: "alerts@example.com",
    });
    expect(event).toHaveProperty("Unsubscribe_Time");
    expect(event).toHaveProperty("delivery_date");
    expect(event).toHaveProperty("mtag1");
  });

  it("accepts SMTP MIME attachments after STARTTLS", async () => {
    const { db } = env();
    const ingress = startSmtpIngress(db, (ip) => stubRequest(ip), 0);
    servers.push(ingress);
    const port = await ingress.ready;
    const transcript = await smtpStartTls(port);
    expect(transcript).toContain("250 accepted MID=");

    const boundary = "mix123";
    const attach = Buffer.from("hello-attachment").toString("base64");
    const data = [
      "From: Alerts <alerts@example.com>",
      "To: user@example.com",
      "Subject: SMTP attach",
      "X-Cust-Ref: smtp-attach",
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain",
      "",
      "Hello with file",
      `--${boundary}`,
      "Content-Type: text/plain; name=\"note.txt\"",
      "Content-Disposition: attachment; filename=\"note.txt\"",
      "Content-Transfer-Encoding: base64",
      "",
      attach,
      `--${boundary}--`,
      ".",
    ].join("\r\n");
    const auth = Buffer.from("\0demo\0demo-pass").toString("base64");
    const attached = await smtpTalk(port, [
      "EHLO localhost",
      `AUTH PLAIN ${auth}`,
      "MAIL FROM:<alerts@example.com>",
      "RCPT TO:<user@example.com>",
      "DATA",
      data,
      "QUIT",
    ]);
    expect(attached).toMatch(/250 accepted MID=\d+/);
    const stored = db.prepare("SELECT payload_json FROM messages WHERE cust_ref = ?").get("smtp-attach") as {
      payload_json: string;
    };
    expect(stored.payload_json).toContain("note.txt");
  });

  it("accepts per-row batch attachments and SFTP/FTP campaign files", async () => {
    const { app, db, tenant } = env();
    const csv = [
      "toEmail,custRef,subject,text,attachment_name,attachment_data",
      `a@example.com,att-1,Attach A,Hello A,note.txt,${Buffer.from("row-file").toString("base64")}`,
    ].join("\n");
    const uploaded = await app.inject({
      method: "POST",
      url: `/admin/tenants/${tenant.id}/batches`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { filename: "attach.csv", format: "csv", content: csv },
    });
    expect(uploaded.json().batch.accepted_rows).toBe(1);
    const stored = db.prepare("SELECT payload_json FROM messages WHERE cust_ref = ?").get("att-1") as { payload_json: string };
    expect(stored.payload_json).toContain("note.txt");

    const sftp = startSftpServer(db, 0);
    servers.push(sftp);
    const sftpPort = await sftp.ready;
    await sftpUpload(sftpPort, "campaign.csv", "toEmail,custRef,subject,text\nb@example.com,sftp-1,SFTP,Hello SFTP\n");
    await processQueuedBatches(db, stubRequest());
    const sftpRow = db.prepare("SELECT message_id FROM messages WHERE cust_ref = ?").get("sftp-1");
    expect(sftpRow).toBeTruthy();

    const ftp = startFtpServer(db, 0);
    servers.push(ftp);
    const ftpPort = await ftp.ready;
    await ftpUpload(ftpPort, "ftp.csv", "toEmail,custRef,subject,text\nc@example.com,ftp-1,FTP,Hello FTP\n");
    await processQueuedBatches(db, stubRequest());
    const ftpRow = db.prepare("SELECT message_id FROM messages WHERE cust_ref = ?").get("ftp-1");
    expect(ftpRow).toBeTruthy();
  });

  it("requires double opt-in confirmation before promotional consent", async () => {
    const { app, db, tenant } = env();
    await app.inject({
      method: "PATCH",
      url: `/admin/tenants/${tenant.id}`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { trafficType: "promotional" },
    });
    const pending = await app.inject({
      method: "POST",
      url: `/admin/tenants/${tenant.id}/consent`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { email: "user@example.com", mode: "double" },
    });
    expect(pending.json().pending).toBe(true);
    const blocked = await send(app, validPayload());
    expect(blocked.json().statusCode).toBe("218");

    const token = String(pending.json().confirmUrl).split("/").pop();
    const confirmed = await app.inject({ method: "GET", url: `/consent/confirm/${token}` });
    expect(confirmed.statusCode).toBe(200);
    const allowed = await send(app, validPayload({ message: { ...validPayload().message, custRef: "doi-ok" } }));
    expect(allowed.json().requestStatus).toBe("success");
    const consent = db.prepare("SELECT source FROM promo_consent WHERE email = ?").get("user@example.com") as { source: string };
    expect(consent.source).toBe("double-opt-in");
  });

  it("serves panel analytics and HTTPS health", async () => {
    const { app, db, tenant } = env();
    await send(app, validPayload());
    const login = await app.inject({
      method: "POST",
      url: "/panel/login",
      headers: { "content-type": "application/json" },
      payload: { username: "demo", password: "demo-pass" },
    });
    expect(login.json().token).toBeTruthy();
    const headers = { authorization: `Bearer ${login.json().token}` };
    const analytics = await app.inject({ method: "GET", url: "/panel/analytics", headers });
    expect(analytics.json().messages).toBeGreaterThan(0);
    const me = await app.inject({ method: "GET", url: "/panel/me", headers });
    expect(me.json().username).toBe("demo");
    const templates = await app.inject({ method: "GET", url: "/panel/templates", headers });
    expect(templates.json().templates.length).toBeGreaterThan(0);
    const panelSend = await app.inject({
      method: "POST",
      url: "/panel/send",
      headers: { ...headers, "content-type": "application/json" },
      payload: {
        version: "1.0",
        includeFooter: "yes",
        message: {
          custRef: "panel-send-1",
          fromEmail: "alerts@example.com",
          fromName: "Panel",
          replyTo: "alerts@example.com",
          recipient: "user@example.com",
          subject: "Panel send",
          text: "Hello panel",
        },
      },
      remoteAddress: "10.9.9.9",
    });
    expect(panelSend.json().requestStatus).toBe("success");
    const dlr = await app.inject({
      method: "POST",
      url: "/panel/dlr",
      headers: { ...headers, "content-type": "application/json" },
      payload: { messageId: panelSend.json().messageId },
    });
    expect(dlr.json().deliveryStatus).toBe("accepted");

    await app.inject({
      method: "PATCH",
      url: `/admin/tenants/${tenant.id}`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { reporting: "panel" },
    });
    await app.inject({
      method: "PUT",
      url: `/admin/tenants/${tenant.id}/webhook`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { url: "http://127.0.0.1:9/hook", format: "json" },
    });
    const accepted = await send(app, validPayload({ message: { ...validPayload().message, custRef: "panel-1" } }));
    await processDueJobs(db, mockTransport());
    const jobs = db.prepare("SELECT COUNT(*) AS n FROM webhook_jobs WHERE message_id = ?").get(accepted.json().messageId) as {
      n: number;
    };
    expect(jobs.n).toBe(0);

    const tls = loadTlsMaterial();
    const httpsApp = buildApp(db, { https: { key: tls.key, cert: tls.cert } });
    await httpsApp.listen({ port: 0, host: "127.0.0.1" });
    servers.push({ close: () => httpsApp.close() });
    const address = httpsApp.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const health = await httpsHealth(port);
    expect(health.ok).toBe(true);
    expect(health.https).toBe(true);
  });
});
