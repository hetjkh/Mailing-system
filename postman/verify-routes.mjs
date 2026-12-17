const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const ADMIN = process.env.ADMIN_API_KEY ?? "dev-admin-key";

const results = [];

async function call(name, method, path, { body, headers = {}, expect } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    redirect: "manual",
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // keep text
  }
  const ok = expect ? expect({ status: res.status, data, headers: res.headers }) : res.ok;
  results.push({ name, method, path, status: res.status, ok, data });
  if (!ok) {
    console.error("FAIL", name, res.status, typeof data === "string" ? data.slice(0, 200) : data);
  } else {
    console.log("OK  ", name, res.status);
  }
  return { status: res.status, data, headers: res.headers };
}

function jsonHeaders(extra = {}) {
  return { "content-type": "application/json", ...extra };
}

function admin(extra = {}) {
  return jsonHeaders({ "x-admin-key": ADMIN, ...extra });
}

function sendBody(overrides = {}) {
  return {
    version: "1.0",
    userName: "demo",
    password: "demo-pass",
    includeFooter: "yes",
    requestType: "Single",
    message: {
      custRef: `vr${Date.now()}`,
      html: "<p>Hello</p><p><a href=\"https://example.com/offer\">Offer</a></p>",
      text: "Hello https://example.com/offer",
      subject: "Route check",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
    },
    ...overrides,
  };
}

const success = ({ data }) => data?.requestStatus === "success" && Boolean(data?.messageId);
const adminOk = ({ status }) => status === 200 || status === 201;

await call("GET /health", "GET", "/health", { expect: ({ data }) => data?.ok === true });

const tenantsRes = await call("GET /admin/tenants", "GET", "/admin/tenants", {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => Array.isArray(data?.tenants),
});
const demo = tenantsRes.data.tenants.find((item) => item.username === "demo") ?? tenantsRes.data.tenants[0];
const tenantId = demo.id;

await call("GET /admin/tenants/:id", "GET", `/admin/tenants/${tenantId}`, {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => data?.id === tenantId,
});

await call("PATCH /admin/tenants/:id maxRecipients", "PATCH", `/admin/tenants/${tenantId}`, {
  headers: admin(),
  body: { maxRecipients: 10, trafficType: "pure_trans", active: true },
  expect: ({ data }) => data?.maxRecipients === 10,
});

await call("PUT /admin/tenants/:id/ips", "PUT", `/admin/tenants/${tenantId}/ips`, {
  headers: admin(),
  body: { ips: ["127.0.0.1", "::1", "::ffff:127.0.0.1"] },
  expect: ({ data }) => Array.isArray(data?.allowedIps),
});

await call("POST from-addresses", "POST", `/admin/tenants/${tenantId}/from-addresses`, {
  headers: admin(),
  body: { email: "alerts@example.com", displayName: "Alerts" },
  expect: adminOk,
});

await call("POST reply-to", "POST", `/admin/tenants/${tenantId}/reply-to`, {
  headers: admin(),
  body: { email: "alerts@example.com" },
  expect: adminOk,
});

await call("POST credits", "POST", `/admin/tenants/${tenantId}/credits`, {
  headers: admin(),
  body: { delta: 20 },
  expect: ({ data }) => typeof data?.credits === "number",
});

await call("POST templates WELCOME", "POST", `/admin/tenants/${tenantId}/templates`, {
  headers: admin(),
  body: {
    templateId: "WELCOME",
    html: "<p>Hello {{name}}</p><p><a href=\"https://example.com\">Visit our site</a></p>",
    text: "Hello {{name}}\nVisit https://example.com",
  },
  expect: ({ data }) => data?.ok === true,
});

await call("POST templates grouped", "POST", `/admin/tenants/${tenantId}/templates`, {
  headers: admin(),
  body: {
    templateId: "OTP_LOGIN",
    groupId: "otp",
    html: "<p>Your code is {{code}}</p>",
    text: "Your code is {{code}}",
  },
  expect: ({ data }) => data?.ok === true,
});

await call("GET templates", "GET", `/admin/tenants/${tenantId}/templates`, {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => Array.isArray(data?.templates),
});

await call("PUT footer", "PUT", `/admin/tenants/${tenantId}/footer`, {
  headers: admin(),
  body: { footerText: "You received this email from an authorized sender." },
  expect: adminOk,
});

await call("PUT webhook", "PUT", `/admin/tenants/${tenantId}/webhook`, {
  headers: admin(),
  body: { url: "http://127.0.0.1:3000/demo/webhook", format: "json" },
  expect: ({ data }) => data?.webhookUrl?.includes("/demo/webhook"),
});

await call("GET credit-units", "GET", "/admin/credit-units?bytes=103424", {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => data?.units === 2,
});

const htmlSend = await call("POST /sendEmail html+text", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody(),
  expect: success,
});
const messageId = htmlSend.data.messageId;

await call("POST /sendEmail text only", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({
    message: {
      custRef: `txt${Date.now()}`,
      text: "Plain text only",
      html: "",
      subject: "Text only",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
    },
  }),
  expect: success,
});

await call("POST /sendEmail html only", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({
    message: {
      custRef: `html${Date.now()}`,
      text: "",
      html: "<p>HTML only</p>",
      subject: "HTML only",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
    },
  }),
  expect: success,
});

await call("POST /sendEmail template WELCOME", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({
    message: {
      custRef: `tpl${Date.now()}`,
      html: "",
      text: "",
      subject: "Welcome",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
      template: { templateId: "WELCOME", templateValues: { name: "Postman" } },
    },
  }),
  expect: success,
});

await call("POST /sendEmail template group", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({
    message: {
      custRef: `otp${Date.now()}`,
      html: "",
      text: "",
      subject: "OTP",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
      template: { templateId: "OTP_LOGIN", groupId: "otp", templateValues: { code: "123456" } },
    },
  }),
  expect: success,
});

await call("POST /sendEmail attachment", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({
    message: {
      custRef: `att${Date.now()}`,
      html: "<p>See attached</p>",
      text: "See attached",
      subject: "Attachment",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
      attachments: [{ name: "note.txt", attachmentData: "aGVsbG8gcG9zdG1hbg==" }],
    },
  }),
  expect: success,
});

await call("POST /sendEmail multiple recipients", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({
    requestType: "Multiple",
    message: {
      custRef: `mul${Date.now()}`,
      html: "<p>Bulk</p>",
      text: "Bulk",
      subject: "Multiple recipients",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "a@example.com,b@example.com,c@example.com",
    },
  }),
  expect: success,
});

await call("POST /sendEmail bearer", "POST", "/sendEmail", {
  headers: jsonHeaders({ authorization: "Bearer demo-key" }),
  body: {
    version: "1.0",
    includeFooter: "yes",
    message: sendBody().message,
  },
  expect: success,
});

await call("POST /sendEmail basic", "POST", "/sendEmail", {
  headers: jsonHeaders({ authorization: `Basic ${Buffer.from("demo:demo-pass").toString("base64")}` }),
  body: {
    version: "1.0",
    includeFooter: "yes",
    message: sendBody().message,
  },
  expect: success,
});

await call("POST /sendEmail api key body", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: {
    version: "1.0",
    key: "demo-key",
    includeFooter: "yes",
    message: sendBody().message,
  },
  expect: success,
});

const qs = new URLSearchParams({
  uname: "demo",
  pass: "demo-pass",
  fromEmail: "alerts@example.com",
  fromName: "Alerts",
  replyTo: "alerts@example.com",
  toEmail: "user@example.com",
  subject: "Query send",
  msgPlain: "Hello query",
  TemplateID: "WELCOME",
  TemplateValues: "name:{Query}",
  custRef: `qs${Date.now()}`,
});
await call("GET /email query+template", "GET", `/email?${qs}`, { expect: success });

await call("POST /email form", "POST", "/email", {
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    uname: "demo",
    pass: "demo-pass",
    fromEmail: "alerts@example.com",
    fromName: "Alerts",
    replyTo: "alerts@example.com",
    toEmail: "user@example.com",
    subject: "Form send",
    msgPlain: "Hello form",
    custRef: `fm${Date.now()}`,
  }).toString(),
  expect: success,
});

await new Promise((resolve) => setTimeout(resolve, 800));

await call("POST /getDlr", "POST", "/getDlr", {
  headers: jsonHeaders(),
  body: { userName: "demo", password: "demo-pass", messageId },
  expect: ({ data }) => data?.requestStatus === "success",
});

await call("GET /admin/messages", "GET", "/admin/messages", {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => Array.isArray(data?.messages),
});

const detail = await call("GET /admin/messages/:id", "GET", `/admin/messages/${messageId}`, {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => data?.message_id === messageId,
});

await call("GET /admin/messages/:id/events", "GET", `/admin/messages/${messageId}/events`, {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => Array.isArray(data?.events),
});

const open = (detail.data.tracking ?? []).find((item) => item.kind === "open");
const click = (detail.data.tracking ?? []).find((item) => item.kind === "click");
const unsub = (detail.data.tracking ?? []).find((item) => item.kind === "unsubscribe");

if (open) {
  await call("GET /t/o/:token", "GET", `/t/o/${open.token}`, {
    expect: ({ status, headers }) => status === 200 && String(headers.get("content-type") ?? "").includes("image/gif"),
  });
}
if (click) {
  await call("GET /t/c/:token", "GET", `/t/c/${click.token}`, {
    expect: ({ status }) => status === 200 || status === 302,
  });
}
if (unsub) {
  await call("GET /t/u/:token", "GET", `/t/u/${unsub.token}`, {
    expect: ({ status, data }) => status === 200 && String(data).includes("unsubscribed"),
  });
  await call("POST /t/u/:token", "POST", `/t/u/${unsub.token}`, {
    expect: ({ data }) => data?.ok === true,
  });
}

await call("POST /demo/webhook", "POST", "/demo/webhook", {
  headers: jsonHeaders(),
  body: { messageId, status: "sent" },
  expect: ({ data }) => data?.ok === true,
});
await call("GET /demo/webhook", "GET", "/demo/webhook", {
  expect: ({ data }) => Array.isArray(data?.events),
});

await call("POST consent", "POST", `/admin/tenants/${tenantId}/consent`, {
  headers: admin(),
  body: { email: "user@example.com", source: "route-check" },
  expect: ({ data }) => data?.ok === true,
});
await call("GET consent", "GET", `/admin/tenants/${tenantId}/consent`, {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => Array.isArray(data?.consent),
});
await call("POST suppression", "POST", `/admin/tenants/${tenantId}/suppression`, {
  headers: admin(),
  body: { email: "blocked@example.com", reason: "blacklist" },
  expect: ({ data }) => data?.ok === true,
});

await call("POST CSV batch", "POST", `/admin/tenants/${tenantId}/batches`, {
  headers: admin(),
  body: {
    filename: "campaign.csv",
    format: "csv",
    content: "toEmail,custRef,subject,text\na@example.com,b1,Batch A,Hello A\nb@example.com,b2,Batch B,Hello B",
  },
  expect: ({ data }) => data?.batch?.accepted_rows === 2,
});

await call("POST JSONL batch", "POST", `/admin/tenants/${tenantId}/batches`, {
  headers: admin(),
  body: {
    filename: "campaign.jsonl",
    format: "jsonl",
    content:
      '{"toEmail":"a@example.com","custRef":"j1","subject":"JSONL A","text":"Hello A"}\n{"toEmail":"b@example.com","custRef":"j2","subject":"JSONL B","text":"Hello B"}',
  },
  expect: ({ data }) => data?.batch?.accepted_rows === 2,
});

await call("POST template CSV batch", "POST", `/admin/tenants/${tenantId}/batches`, {
  headers: admin(),
  body: {
    filename: "welcome.csv",
    format: "csv",
    content: "toEmail,custRef,subject,templateId,name\na@example.com,tb1,Welcome A,WELCOME,Alice\nb@example.com,tb2,Welcome B,WELCOME,Bob",
  },
  expect: ({ data }) => data?.batch?.accepted_rows === 2,
});

await call("GET /admin/batches", "GET", "/admin/batches", {
  headers: { "x-admin-key": ADMIN },
  expect: ({ data }) => Array.isArray(data?.batches),
});

const stamp = Date.now();
const created = await call("POST /admin/tenants promo", "POST", "/admin/tenants", {
  headers: admin(),
  body: {
    name: "Promo Tenant",
    username: `promo${stamp}`,
    password: "promo-pass",
    credits: 50,
    trafficType: "promotional",
    allowedIps: ["127.0.0.1", "::1"],
    fromAddresses: [{ email: "alerts@example.com" }],
    replyTo: ["alerts@example.com"],
  },
  expect: ({ status, data }) => status === 201 && Boolean(data?.tenant?.id),
});

if (created.data?.tenant?.id) {
  const promoId = created.data.tenant.id;
  const promoUser = `promo${stamp}`;
  await call("POST promo send without consent", "POST", "/sendEmail", {
    headers: jsonHeaders(),
    body: {
      version: "1.0",
      userName: promoUser,
      password: "promo-pass",
      includeFooter: "yes",
      message: {
        custRef: `pr${stamp}`,
        html: "<p>Promo</p>",
        text: "Promo",
        subject: "Promo",
        fromEmail: "alerts@example.com",
        fromName: "Alerts",
        replyTo: "alerts@example.com",
        recipient: "user@example.com",
      },
    },
    expect: ({ data }) => data?.statusCode === "218",
  });
  await call("POST promo consent", "POST", `/admin/tenants/${promoId}/consent`, {
    headers: admin(),
    body: { email: "user@example.com", source: "route-check" },
    expect: ({ data }) => data?.ok === true,
  });
  await call("POST promo send with consent", "POST", "/sendEmail", {
    headers: jsonHeaders(),
    body: {
      version: "1.0",
      userName: promoUser,
      password: "promo-pass",
      includeFooter: "yes",
      trafficType: "promotional",
      message: {
        custRef: `pr2${stamp}`,
        html: "<p>Promo</p>",
        text: "Promo",
        subject: "Promo",
        fromEmail: "alerts@example.com",
        fromName: "Alerts",
        replyTo: "alerts@example.com",
        recipient: "user@example.com",
      },
    },
    expect: success,
  });
}

await call("PATCH restore demo", "PATCH", `/admin/tenants/${tenantId}`, {
  headers: admin(),
  body: { trafficType: "pure_trans", maxRecipients: 10, active: true },
  expect: ({ data }) => data?.trafficType === "pure_trans",
});

await call("POST send bad password", "POST", "/sendEmail", {
  headers: jsonHeaders(),
  body: sendBody({ password: "wrong" }),
  expect: ({ data }) => data?.statusCode === "201",
});

await call("GET admin without key", "GET", "/admin/tenants", {
  expect: ({ status }) => status === 401,
});

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  process.exitCode = 1;
}
