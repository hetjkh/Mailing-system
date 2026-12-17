import { afterEach, describe, expect, it } from "vitest";
import { ADMIN, send, setup, validPayload } from "./helpers.js";
import { creditUnitsForBytes } from "../src/credits.js";
import type { BuiltMail } from "../src/mime.js";
import type { MailTransport } from "../src/transport.js";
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

describe("phase 4 templates, attachments, footer, credits", () => {
  const ctx: Array<ReturnType<typeof setup>> = [];

  afterEach(async () => {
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

  it("quotes 1 credit for 40KB and 2 credits for 101KB", async () => {
    expect(creditUnitsForBytes(40 * 1024)).toBe(1);
    expect(creditUnitsForBytes(101 * 1024)).toBe(2);
    expect(creditUnitsForBytes(500 * 1024)).toBe(3);

    const { app } = env();
    const quote = await app.inject({
      method: "GET",
      url: "/admin/credit-units?bytes=103424",
      headers: { "x-admin-key": ADMIN },
    });
    expect(quote.json()).toEqual({ bytes: 103424, units: 2 });
  });

  it("deducts 2 credits for a 101KB body", async () => {
    const { app, db, tenant } = env();
    const before = db.prepare("SELECT credits FROM tenants WHERE id = ?").get(tenant.id) as { credits: number };
    const text = "a".repeat(101 * 1024);
    const res = await send(
      app,
      validPayload({
        includeFooter: "no",
        message: { ...validPayload().message, html: "", text },
      }),
    );
    expect(res.json().requestStatus).toBe("success");
    const stored = db.prepare("SELECT credit_units FROM messages WHERE message_id = ?").get(res.json().messageId) as {
      credit_units: number;
    };
    expect(stored.credit_units).toBe(2);
    const after = db.prepare("SELECT credits FROM tenants WHERE id = ?").get(tenant.id) as { credits: number };
    expect(after.credits).toBe(before.credits - 2);
  });

  it("renders template placeholders and lists templates", async () => {
    const { app, db, tenant } = env();
    const listed = await app.inject({
      method: "GET",
      url: `/admin/tenants/${tenant.id}/templates`,
      headers: { "x-admin-key": ADMIN },
    });
    expect(listed.json().templates.some((item: { templateId: string }) => item.templateId === "WELCOME")).toBe(true);

    const accepted = await send(
      app,
      validPayload({
        message: {
          ...validPayload().message,
          html: "",
          text: "",
          template: { templateId: "WELCOME", templateValues: { name: "Het" } },
        },
      }),
    );
    expect(accepted.json().requestStatus).toBe("success");

    const transport = mockTransport();
    await processDueJobs(db, transport);
    expect(transport.calls[0]?.html).toContain("Hello Het");
    expect(transport.calls[0]?.text).toContain("Hello Het");
    expect(transport.calls[0]?.html).not.toContain("{{name}}");
  });

  it("uses the tenant footer text when includeFooter is yes", async () => {
    const { app, db, tenant } = env();
    const saved = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${tenant.id}/footer`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { footerText: "Acme legal footer" },
    });
    expect(saved.json().footerText).toBe("Acme legal footer");

    await send(app, validPayload());
    const transport = mockTransport();
    await processDueJobs(db, transport);
    expect(transport.calls[0]?.text).toContain("Acme legal footer");
    expect(transport.calls[0]?.html).toContain("Acme legal footer");
  });

  it("accepts a valid attachment and rejects a body over 2MB", async () => {
    const { app, db } = env();
    const ok = await send(
      app,
      validPayload({
        message: {
          ...validPayload().message,
          attachments: [{ name: "note.txt", attachmentData: Buffer.from("hello file").toString("base64") }],
        },
      }),
    );
    expect(ok.json().requestStatus).toBe("success");
    const transport = mockTransport();
    await processDueJobs(db, transport);
    expect(transport.calls[0]?.attachments[0]?.filename).toBe("note.txt");
    expect(transport.calls[0]?.attachments[0]?.content.toString()).toBe("hello file");

    const tooBig = await send(
      app,
      validPayload({
        includeFooter: "no",
        message: { ...validPayload().message, html: "", text: "b".repeat(2 * 1024 * 1024 + 1) },
      }),
    );
    expect(tooBig.json().statusCode).toBe("219");
  });
});
