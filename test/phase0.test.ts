import { afterEach, describe, expect, it } from "vitest";
import { ADMIN, setup } from "./helpers.js";

describe("phase 0 tenant core", () => {
  const ctx: Array<ReturnType<typeof setup>> = [];

  afterEach(async () => {
    while (ctx.length) {
      const item = ctx.pop();
      await item?.app.close();
      item?.db.close();
    }
  });

  it("creates a tenant with credentials, from, reply-to, ips, and credits", async () => {
    const env = setup();
    ctx.push(env);

    const created = await env.app.inject({
      method: "POST",
      url: "/admin/tenants",
      headers: { authorization: `Bearer ${ADMIN}`, "content-type": "application/json" },
      payload: {
        name: "Acme",
        username: "acme",
        password: "secret",
        credits: 25,
        allowedIps: ["10.0.0.8"],
        fromAddresses: [{ email: "noreply@acme.test" }],
        replyTo: ["noreply@acme.test"],
      },
    });

    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.apiKey).toBeTruthy();
    expect(body.tenant.credits).toBe(25);
    expect(body.tenant.allowedIps).toContain("10.0.0.8");
    expect(body.tenant.fromAddresses).toContain("noreply@acme.test");
    expect(body.tenant.replyTo).toContain("noreply@acme.test");
    expect(body.tenant.passwordHash).toBeUndefined();
  });

  it("rejects admin calls without the admin key", async () => {
    const env = setup();
    ctx.push(env);
    const res = await env.app.inject({ method: "GET", url: "/admin/tenants" });
    expect(res.statusCode).toBe(401);
  });

  it("can deactivate a tenant and top up credits", async () => {
    const env = setup();
    ctx.push(env);

    const patched = await env.app.inject({
      method: "PATCH",
      url: `/admin/tenants/${env.tenant.id}`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { active: false },
    });
    expect(patched.json().active).toBe(false);

    const topped = await env.app.inject({
      method: "POST",
      url: `/admin/tenants/${env.tenant.id}/credits`,
      headers: { "x-admin-key": ADMIN, "content-type": "application/json" },
      payload: { delta: 10 },
    });
    expect(topped.json().credits).toBe(60);
  });
});
