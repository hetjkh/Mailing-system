import { connect } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ADMIN, send, setup, validPayload } from "./helpers.js";
import { stubRequest } from "../src/auth.js";
import { startSmtpIngress } from "../src/smtpIngress.js";
import type { MailTransport } from "../src/transport.js";
import { processDueJobs } from "../src/worker.js";
import { createTenant } from "../src/tenants.js";

function mockTransport(): MailTransport & { order: string[] } {
  const order: string[] = [];
  return {
    route: "mock",
    order,
    async send(mail) {
      order.push(mail.subject);
      return { ok: true, responseCode: 250, response: "250 OK" };
    },
  };
}

async function smtpDialog(port: number, lines: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port }, () => undefined);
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
      socket.write(`${lines[step]}\r\n`);
      step += 1;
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

describe("phase 6 ingress and traffic types", () => {
  const ctx: Array<ReturnType<typeof setup>> = [];
  const servers: Array<{ close: () => void }> = [];

  afterEach(async () => {
    while (servers.length) servers.pop()?.close();
    while (ctx.length) {
      const item = ctx.pop();
      await item?.app.close();
      item?.db.close();
    }
  });

  function env() {
    const item = setup();
    ctx.push(item);
    return item;
  }

  it("accepts a query-string send and returns a messageId", async () => {
    const { app } = env();
    const params = new URLSearchParams({
      uname: "demo",
      pass: "demo-pass",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      toEmail: "user@example.com",
      replyTo: "alerts@example.com",
      subject: "QS check",
      msgPlain: "Hello from query string",
      custRef: "qs-1",
    });
    const res = await app.inject({
      method: "GET",
      url: `/email?${params.toString()}`,
      remoteAddress: "127.0.0.1",
    });
    expect(res.json().requestStatus).toBe("success");
    expect(res.json().messageId).toMatch(/^\d+$/);
  });

  it("blocks promotional mail without consent and accepts it after opt-in", async () => {
    const { app, db, tenant } = env();
    await app.inject({
      method: "PATCH",
      url: `/admin/tenants/${tenant.id}`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { trafficType: "promotional" },
    });

    const blocked = await send(app, validPayload());
    expect(blocked.json().statusCode).toBe("218");

    await app.inject({
      method: "POST",
      url: `/admin/tenants/${tenant.id}/consent`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { email: "user@example.com", source: "single-opt-in" },
    });
    const allowed = await send(app, validPayload());
    expect(allowed.json().requestStatus).toBe("success");
    const stored = db.prepare("SELECT traffic_type, ingress FROM messages WHERE message_id = ?").get(allowed.json().messageId) as {
      traffic_type: string;
      ingress: string;
    };
    expect(stored).toEqual({ traffic_type: "promotional", ingress: "json" });
  });

  it("delivers pure transactional mail before promotional mail", async () => {
    const { app, db, tenant } = env();
    const promo = createTenant(db, {
      name: "Promo",
      username: "promo",
      password: "promo-pass",
      apiKey: "promo-key",
      credits: 20,
      trafficType: "promotional",
      allowedIps: ["127.0.0.1"],
      fromAddresses: [{ email: "alerts@example.com" }],
      replyTo: ["alerts@example.com"],
    });
    db.prepare(
      "INSERT OR REPLACE INTO promo_consent (tenant_id, email, source, created_at) VALUES (?, ?, ?, ?)",
    ).run(promo.tenant.id, "user@example.com", "test", new Date().toISOString());

    await send(
      app,
      validPayload({
        userName: "promo",
        password: "promo-pass",
        message: { ...validPayload().message, subject: "Promo first", custRef: "promo-1" },
      }),
    );
    await send(app, validPayload({ message: { ...validPayload().message, subject: "Trans second", custRef: "trans-1" } }));

    const transport = mockTransport();
    await processDueJobs(db, transport, 1);
    expect(transport.order[0]).toBe("Trans second");
    expect(tenant.trafficType).toBe("pure_trans");
  });

  it("accepts a CSV batch and creates one message per row", async () => {
    const { app, db, tenant } = env();
    const csv = [
      "toEmail,custRef,subject,text",
      "a@example.com,b1,Batch A,Hello A",
      "b@example.com,b2,Batch B,Hello B",
      "c@example.com,b3,Batch C,Hello C",
    ].join("\n");
    const res = await app.inject({
      method: "POST",
      url: `/admin/tenants/${tenant.id}/batches`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { filename: "campaign.csv", format: "csv", content: csv },
    });
    expect(res.json().totalRows).toBe(3);
    expect(res.json().batch.accepted_rows).toBe(3);
    const count = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE batch_id = ?").get(res.json().batchId) as { n: number };
    expect(count.n).toBe(3);
  });

  it("accepts SMTP AUTH and returns a MID", async () => {
    const { db } = env();
    const ingress = startSmtpIngress(db, (ip) => stubRequest(ip), 0);
    servers.push(ingress);
    const port = await ingress.ready;
    const auth = Buffer.from("\0demo\0demo-pass").toString("base64");
    const transcript = await smtpDialog(port, [
      "EHLO localhost",
      `AUTH PLAIN ${auth}`,
      "MAIL FROM:<alerts@example.com>",
      "RCPT TO:<user@example.com>",
      "DATA",
      "From: Alerts <alerts@example.com>\r\nTo: user@example.com\r\nSubject: SMTP check\r\nX-Cust-Ref: smtp-1\r\n\r\nHello SMTP\r\n.",
      "QUIT",
    ]);
    expect(transcript).toContain("235 Authentication successful");
    expect(transcript).toMatch(/250 accepted MID=\d+/);
  });
});
