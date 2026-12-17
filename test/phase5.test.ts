import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { ADMIN, send, setup, validPayload } from "./helpers.js";
import type { BuiltMail } from "../src/mime.js";
import type { MailTransport } from "../src/transport.js";
import { processDueWebhooks } from "../src/webhook.js";
import { processDueJobs } from "../src/worker.js";

function mockTransport(): MailTransport & { calls: BuiltMail[] } {
  const calls: BuiltMail[] = [];
  return {
    route: "mock",
    calls,
    async send(mail) {
      calls.push(mail);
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

describe("phase 5 open, click, unsubscribe", () => {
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
    const item = setup();
    ctx.push(item);
    return item;
  }

  it("wraps links, adds an open pixel, and records open and click events", async () => {
    const { app, db, tenant } = env();
    const accepted = await send(
      app,
      validPayload({
        message: {
          ...validPayload().message,
          html: '<p>Hello</p><p><a href="https://example.com/offer">Offer</a></p>',
          text: "Hello https://example.com/offer",
        },
      }),
    );
    const messageId = accepted.json().messageId as string;
    const transport = mockTransport();
    await processDueJobs(db, transport);

    expect(transport.calls[0]?.html).toContain("/t/o/");
    expect(transport.calls[0]?.html).toContain("/t/c/");
    expect(transport.calls[0]?.html).not.toContain('href="https://example.com/offer"');
    expect(transport.calls[0]?.html).toContain("/t/u/");
    expect(transport.calls[0]?.unsubscribeUrl).toMatch(/\/t\/u\//);

    const detail = await app.inject({
      method: "GET",
      url: `/admin/messages/${messageId}`,
      headers: { "x-admin-key": ADMIN },
    });
    const tracking = detail.json().tracking as { kind: string; token: string; url: string }[];
    const open = tracking.find((item) => item.kind === "open");
    const click = tracking.find((item) => item.kind === "click");
    expect(open?.token).toBeTruthy();
    expect(click?.token).toBeTruthy();

    const pixel = await app.inject({ method: "GET", url: `/t/o/${open!.token}` });
    expect(pixel.statusCode).toBe(200);
    expect(pixel.headers["content-type"]).toContain("image/gif");

    const redirected = await app.inject({ method: "GET", url: `/t/c/${click!.token}` });
    expect(redirected.statusCode).toBe(302);
    expect(redirected.headers.location).toBe("https://example.com/offer");

    const events = await app.inject({
      method: "GET",
      url: `/admin/messages/${messageId}/events`,
      headers: { "x-admin-key": ADMIN },
    });
    const types = (events.json().events as { event_type: string }[]).map((item) => item.event_type);
    expect(types).toContain("1");
    expect(types).toContain("2");
    expect(tenant.id).toBeTruthy();
  });

  it("unsubscribes a recipient and suppresses the next send", async () => {
    const { app, db } = env();
    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    const transport = mockTransport();
    await processDueJobs(db, transport);

    const detail = await app.inject({
      method: "GET",
      url: `/admin/messages/${messageId}`,
      headers: { "x-admin-key": ADMIN },
    });
    const unsub = (detail.json().tracking as { kind: string; token: string }[]).find((item) => item.kind === "unsubscribe");
    const page = await app.inject({ method: "GET", url: `/t/u/${unsub!.token}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("unsubscribed");

    const second = await send(app, validPayload({ message: { ...validPayload().message, custRef: "second" } }));
    await processDueJobs(db, transport);
    expect(transport.calls).toHaveLength(1);
    const stored = db.prepare("SELECT status FROM messages WHERE message_id = ?").get(second.json().messageId) as {
      status: string;
    };
    expect(stored.status).toBe("suppressed");
    const report = db
      .prepare("SELECT event_code FROM delivery_reports WHERE message_id = ?")
      .get(second.json().messageId) as { event_code: string };
    expect(report.event_code).toBe("124");
  });

  it("posts open events to the tenant webhook", async () => {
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
    const open = (detail.json().tracking as { kind: string; token: string }[]).find((item) => item.kind === "open");
    await app.inject({ method: "GET", url: `/t/o/${open!.token}` });
    await processDueWebhooks(db);

    const openEvent = hook.received.find((item) => (item as { event_type?: unknown }).event_type === "1") as
      | Record<string, unknown>
      | undefined;
    expect(openEvent).toMatchObject({
      message_id: messageId,
      event_type: "1",
      to_email: "user@example.com",
      from_name: "Alerts",
      ESME_Address: "demo",
      TemplateID: "",
    });
    expect(openEvent).toHaveProperty("email_send_date");
    expect(openEvent).toHaveProperty("mtag1");
  });
});
