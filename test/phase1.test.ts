import { afterEach, describe, expect, it } from "vitest";
import { send, setup, validPayload } from "./helpers.js";

describe("phase 1 JSON send API", () => {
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

  it("accepts a valid payload and returns a numeric messageId", async () => {
    const { app, db } = env();
    const res = await send(app, validPayload());
    const body = res.json();
    expect(body.requestStatus).toBe("success");
    expect(body.statusCode).toBe("200");
    expect(body.custRef).toBe("123abc45");
    expect(body.messageId).toMatch(/^\d+$/);

    const stored = db.prepare("SELECT * FROM messages WHERE message_id = ?").get(body.messageId) as {
      status: string;
      cust_ref: string;
    };
    expect(stored.status).toBe("accepted");
    expect(stored.cust_ref).toBe("123abc45");
  });

  it("accepts bearer payload key and basic header auth", async () => {
    const { app } = env();
    const keyRes = await send(app, {
      version: "1.0",
      key: "demo-key",
      includeFooter: "yes",
      message: validPayload().message,
    });
    expect(keyRes.json().requestStatus).toBe("success");

    const basic = Buffer.from("demo:demo-pass").toString("base64");
    const basicRes = await send(
      app,
      {
        version: "1.0",
        includeFooter: "yes",
        message: validPayload().message,
      },
      { authorization: `Basic ${basic}` },
    );
    expect(basicRes.json().requestStatus).toBe("success");
  });

  it("returns 201 for bad credentials and echoes custRef", async () => {
    const { app } = env();
    const res = await send(app, validPayload({ password: "wrong" }));
    expect(res.json()).toMatchObject({
      requestStatus: "failed",
      statusCode: "201",
      custRef: "123abc45",
    });
  });

  it("returns 203 when the source IP is not allowlisted", async () => {
    const { app } = env();
    const res = await app.inject({
      method: "POST",
      url: "/sendEmail",
      headers: { "content-type": "application/json" },
      payload: validPayload(),
      remoteAddress: "8.8.8.8",
    });
    expect(res.json().statusCode).toBe("203");
  });

  it("returns 209 and 210 when from or reply-to is not configured", async () => {
    const { app } = env();
    const fromRes = await send(
      app,
      validPayload({
        message: { ...validPayload().message, fromEmail: "other@example.com" },
      }),
    );
    expect(fromRes.json().statusCode).toBe("209");

    const replyRes = await send(
      app,
      validPayload({
        message: { ...validPayload().message, replyTo: "other@example.com" },
      }),
    );
    expect(replyRes.json().statusCode).toBe("210");
  });

  it("returns 202 for an invalid recipient and 213 for a blank subject", async () => {
    const { app } = env();
    const bad = await send(
      app,
      validPayload({
        message: { ...validPayload().message, recipient: "not-an-email" },
      }),
    );
    expect(bad.json().statusCode).toBe("202");

    const subject = await send(
      app,
      validPayload({
        message: { ...validPayload().message, subject: "   " },
      }),
    );
    expect(subject.json().statusCode).toBe("213");
  });

  it("accepts a configured template even when html and text are empty", async () => {
    const { app } = env();
    const res = await send(
      app,
      validPayload({
        message: {
          ...validPayload().message,
          html: "",
          text: "",
          template: { templateId: "HTML_TMPL_ID_without_PH", templateValues: {} },
        },
      }),
    );
    expect(res.json().requestStatus).toBe("success");
  });

  it("returns 207 for an unknown template", async () => {
    const { app } = env();
    const res = await send(
      app,
      validPayload({
        message: {
          ...validPayload().message,
          html: "",
          text: "",
          template: { templateId: "missing", templateValues: {} },
        },
      }),
    );
    expect(res.json().statusCode).toBe("207");
  });

  it("deducts prepaid credits and then returns 208", async () => {
    const { app, db, tenant } = env();
    db.prepare("UPDATE tenants SET credits = 1 WHERE id = ?").run(tenant.id);
    const first = await send(app, validPayload());
    expect(first.json().requestStatus).toBe("success");
    const second = await send(app, validPayload());
    expect(second.json().statusCode).toBe("208");
  });

  it("returns 204 when the account is deactivated", async () => {
    const { app, db, tenant } = env();
    db.prepare("UPDATE tenants SET active = 0 WHERE id = ?").run(tenant.id);
    const res = await send(app, validPayload());
    expect(res.json().statusCode).toBe("204");
  });

  it("returns 222 for a disallowed attachment type", async () => {
    const { app } = env();
    const res = await send(
      app,
      validPayload({
        message: {
          ...validPayload().message,
          attachments: [{ name: "payload.exe", attachmentData: Buffer.from("abc").toString("base64") }],
        },
      }),
    );
    expect(res.json().statusCode).toBe("222");
  });
});
