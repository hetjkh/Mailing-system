import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { ADMIN, send, setup, validPayload } from "./helpers.js";
import type { MailTransport } from "../src/transport.js";
import { processDueWebhooks } from "../src/webhook.js";
import { processDueJobs } from "../src/worker.js";

function mockTransport(): MailTransport {
  return {
    route: "mock",
    async send() {
      return { ok: true, responseCode: 250, response: "250 OK" };
    },
  };
}

async function listenWebhook(
  handler: (body: unknown, req: IncomingMessage, res: ServerResponse) => void,
) {
  const received: unknown[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : {};
      received.push(body);
      handler(body, req, res);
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

describe("phase 3 webhooks", () => {
  const ctx: Array<ReturnType<typeof setup>> = [];
  const servers: Array<{ close: () => Promise<void> }> = [];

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
    process.env.WEBHOOK_MAX_ATTEMPTS = "3";
    const item = setup();
    ctx.push(item);
    return item;
  }

  it("posts MID and custRef to the customer webhook after a sent DLR", async () => {
    const { app, db, tenant } = env();
    const hook = await listenWebhook((_body, _req, res) => {
      res.writeHead(200);
      res.end("ok");
    });
    servers.push(hook);

    const set = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${tenant.id}/webhook`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { url: hook.url, format: "json" },
    });
    expect(set.json().webhookUrl).toBe(hook.url);

    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    await processDueJobs(db, mockTransport());
    await processDueWebhooks(db);

    expect(hook.received).toHaveLength(1);
    expect(hook.received[0]).toMatchObject({
      MID: messageId,
      CustRef: "123abc45",
      Status: "sent",
      event_code: "2.0.0",
      to_email: "user@example.com",
      fromname: "Alerts",
      reply_to: "alerts@example.com",
      esme: "demo",
      event_type: "dlr",
      Template_id: "",
    });
    expect(hook.received[0]).toHaveProperty("ctime");
    expect(hook.received[0]).toHaveProperty("sdate");
    expect(hook.received[0]).toHaveProperty("delay");
    expect(hook.received[0]).toHaveProperty("mtag1");
    expect(hook.received[0]).toHaveProperty("bulk_id");
    expect(hook.received[0]).toHaveProperty("file_name");

    const job = db.prepare("SELECT status FROM webhook_jobs WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(job.status).toBe("done");
  });

  it("retries a failed webhook and then marks it done", async () => {
    const { app, db, tenant } = env();
    let calls = 0;
    const hook = await listenWebhook((_body, _req, res) => {
      calls += 1;
      res.writeHead(calls === 1 ? 500 : 200);
      res.end(calls === 1 ? "fail" : "ok");
    });
    servers.push(hook);

    await app.inject({
      method: "PUT",
      url: `/admin/tenants/${tenant.id}/webhook`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { url: hook.url },
    });

    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    await processDueJobs(db, mockTransport());
    await processDueWebhooks(db);

    const mid = db.prepare("SELECT status FROM webhook_jobs WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(mid.status).toBe("queued");

    await processDueWebhooks(db);
    const done = db.prepare("SELECT status FROM webhook_jobs WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(done.status).toBe("done");
    expect(hook.received).toHaveLength(2);
  });

  it("does not enqueue a webhook when no URL is configured", async () => {
    const { app, db } = env();
    const accepted = await send(app, validPayload());
    await processDueJobs(db, mockTransport());
    const jobs = db.prepare("SELECT COUNT(*) AS n FROM webhook_jobs").get() as { n: number };
    expect(jobs.n).toBe(0);
    expect(accepted.json().requestStatus).toBe("success");
  });
});
