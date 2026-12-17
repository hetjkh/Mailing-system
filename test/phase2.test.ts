import { afterEach, describe, expect, it } from "vitest";
import { ADMIN, send, setup, validPayload } from "./helpers.js";
import type { RelayOutcome } from "../src/dlr.js";
import type { BuiltMail } from "../src/mime.js";
import type { MailTransport } from "../src/transport.js";
import { processDueJobs } from "../src/worker.js";

function mockTransport(
  handler: (mail: BuiltMail) => RelayOutcome | Promise<RelayOutcome>,
): MailTransport & { calls: BuiltMail[] } {
  const calls: BuiltMail[] = [];
  return {
    route: "mock",
    calls,
    async send(mail) {
      calls.push(mail);
      return handler(mail);
    },
  };
}

describe("phase 2 delivery and DLR", () => {
  const ctx: Array<ReturnType<typeof setup>> = [];

  afterEach(async () => {
    while (ctx.length) {
      const item = ctx.pop();
      await item?.app.close();
      item?.db.close();
    }
  });

  function env() {
    process.env.DELIVERY_RETRY_BASE_MS = "0";
    process.env.DELIVERY_MAX_ATTEMPTS = "3";
    const item = setup();
    ctx.push(item);
    return item;
  }

  it("queues an accepted message and records a sent DLR", async () => {
    const { app, db } = env();
    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;

    const queued = db.prepare("SELECT status FROM delivery_jobs WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(queued.status).toBe("queued");

    const transport = mockTransport(() => ({ ok: true, responseCode: 250, response: "250 OK" }));
    await processDueJobs(db, transport);

    expect(transport.calls).toHaveLength(1);
    expect(transport.calls[0]?.subject).toBe("Phase 1 check");
    expect(transport.calls[0]?.text).toContain("authorized sender");

    const stored = db.prepare("SELECT status FROM messages WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(stored.status).toBe("sent");

    const dlr = await app.inject({
      method: "POST",
      url: "/getDlr",
      headers: { "content-type": "application/json" },
      payload: { userName: "demo", password: "demo-pass", messageId },
      remoteAddress: "127.0.0.1",
    });
    expect(dlr.json().deliveryStatus).toBe("sent");
    expect(dlr.json().latestReport.status).toBe("sent");
    expect(dlr.json().latestReport.event_code).toBe("2.0.0");
  });

  it("suppresses a blacklisted recipient before relay", async () => {
    const { app, db, tenant } = env();
    await app.inject({
      method: "POST",
      url: `/admin/tenants/${tenant.id}/suppression`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { email: "user@example.com", reason: "blacklist" },
    });

    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    const transport = mockTransport(() => ({ ok: true, responseCode: 250, response: "250 OK" }));
    await processDueJobs(db, transport);

    expect(transport.calls).toHaveLength(0);
    const stored = db.prepare("SELECT status FROM messages WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(stored.status).toBe("suppressed");
    const report = db
      .prepare("SELECT status, event_code FROM delivery_reports WHERE message_id = ?")
      .get(messageId) as { status: string; event_code: string };
    expect(report).toEqual({ status: "suppressed", event_code: "125" });
  });

  it("marks a 550 response as hard and does not retry", async () => {
    const { app, db } = env();
    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    const transport = mockTransport(() => ({
      ok: false,
      responseCode: 550,
      response: "550 mailbox unavailable",
    }));

    await processDueJobs(db, transport);
    await processDueJobs(db, transport);

    expect(transport.calls).toHaveLength(1);
    const stored = db.prepare("SELECT status FROM messages WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(stored.status).toBe("hard");
  });

  it("retries a soft failure and then records sent", async () => {
    const { app, db } = env();
    const accepted = await send(app, validPayload());
    const messageId = accepted.json().messageId as string;
    let attempts = 0;
    const transport = mockTransport(() => {
      attempts += 1;
      if (attempts === 1) {
        return { ok: false, errorCode: "ETIMEDOUT", response: "connection timed out" };
      }
      return { ok: true, responseCode: 250, response: "250 OK" };
    });

    await processDueJobs(db, transport);
    const mid = db.prepare("SELECT status FROM messages WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(mid.status).toBe("soft");

    await processDueJobs(db, transport);
    const done = db.prepare("SELECT status FROM messages WHERE message_id = ?").get(messageId) as {
      status: string;
    };
    expect(done.status).toBe("sent");
    expect(transport.calls).toHaveLength(2);
  });
});
