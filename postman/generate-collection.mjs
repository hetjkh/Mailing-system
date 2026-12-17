import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));

const capture = (lines) => ({
  listen: "test",
  script: { type: "text/javascript", exec: lines },
});

const pre = (lines) => ({
  listen: "prerequest",
  script: { type: "text/javascript", exec: lines },
});

const jsonBody = (value) => ({
  mode: "raw",
  raw: typeof value === "string" ? value : JSON.stringify(value, null, 2),
  options: { raw: { language: "json" } },
});

const formBody = (pairs) => ({
  mode: "urlencoded",
  urlencoded: pairs.map(([key, value]) => ({ key, value, type: "text" })),
});

function url(path, query = []) {
  const suffix = query.length ? "?" + query.map((item) => `${item.key}=${item.value}`).join("&") : "";
  return {
    raw: `{{baseUrl}}${path}${suffix}`,
    host: ["{{baseUrl}}"],
    path: path.replace(/^\//, "").split("/").filter(Boolean),
    ...(query.length ? { query } : {}),
  };
}

function request({ name, method, path, query, headers = [], body, auth, events = [], description }) {
  const item = {
    name,
    request: {
      method,
      header: headers,
      url: url(path, query),
      description,
    },
  };
  if (body) item.request.body = body;
  if (auth) item.request.auth = auth;
  if (events.length) item.event = events;
  return item;
}

const jsonHeader = [{ key: "Content-Type", value: "application/json" }];
const adminHeaders = [
  { key: "Content-Type", value: "application/json" },
  { key: "x-admin-key", value: "{{adminKey}}" },
];
const adminGetHeaders = [{ key: "x-admin-key", value: "{{adminKey}}" }];
const bearerAuth = {
  type: "bearer",
  bearer: [{ key: "token", value: "{{apiKey}}", type: "string" }],
};
const basicAuth = {
  type: "basic",
  basic: [
    { key: "username", value: "{{userName}}", type: "string" },
    { key: "password", value: "{{password}}", type: "string" },
  ],
};

const message = (extra = {}) => ({
  custRef: "{{custRef}}",
  html: "<p>Hello from Postman</p><p><a href=\"https://example.com/offer\">Offer</a></p>",
  text: "Hello from Postman https://example.com/offer",
  subject: "Postman send check",
  fromEmail: "{{fromEmail}}",
  fromName: "Alerts",
  replyTo: "{{replyTo}}",
  recipient: "{{recipient}}",
  ...extra,
});

const payload = (extra = {}) => ({
  version: "1.0",
  userName: "{{userName}}",
  password: "{{password}}",
  includeFooter: "yes",
  requestType: "Single",
  ...extra,
  message: extra.message ?? message(),
});

const saveIds = [
  "let json = {};",
  "try { json = pm.response.json(); } catch (e) { json = {}; }",
  "const setVar = (key, value) => { if (!value) return; pm.collectionVariables.set(key, value); pm.environment.set(key, value); };",
  "if (json.tenants) {",
  "  const demo = json.tenants.find((item) => item.username === pm.collectionVariables.get('userName')) || json.tenants[0];",
  "  if (demo?.id) setVar('tenantId', demo.id);",
  "}",
  "if (json.tenant?.id) setVar('tenantId', json.tenant.id);",
  "if (json.id && json.username) setVar('tenantId', json.id);",
  "if (json.apiKey) setVar('newApiKey', json.apiKey);",
  "if (json.messageId) setVar('messageId', json.messageId);",
  "if (json.messages?.[0]?.message_id) setVar('messageId', json.messages[0].message_id);",
  "if (json.batchId) setVar('batchId', json.batchId);",
  "for (const item of json.tracking || []) {",
  "  if (item.kind === 'open') setVar('openToken', item.token);",
  "  if (item.kind === 'click') setVar('clickToken', item.token);",
  "  if (item.kind === 'unsubscribe') setVar('unsubscribeToken', item.token);",
  "}",
];

const newCustRef = [
  "const value = 'pm' + Date.now();",
  "pm.collectionVariables.set('custRef', value);",
  "pm.environment.set('custRef', value);",
];

const sendTest = capture([
  ...saveIds,
  "pm.test('accepted', () => pm.expect(pm.response.json().requestStatus).to.eql('success'));",
]);

const collection = {
  info: {
    _postman_id: "7c2d1a90-4b18-4f3e-9c21-emailgateway01",
    name: "Email Gateway API",
    description:
      "Complete Postman collection for the Node gateway and every dashboard test action.\n\nStart API: `npm start` → http://127.0.0.1:3000\nStart dashboard: `npm run dashboard` → http://127.0.0.1:3001\n\nImport this collection and `Email-Gateway-Local.postman_environment.json`.\n\nRun folder 00 Setup first. Then send, templates, bulk, traffic types, query API, DLR, tracking, webhooks, and admin.\n\nNon-HTTP ingress (cannot run in Postman HTTP):\n- SMTP AUTH on port 2525 with demo / demo-pass\n- SFTP/CSV drop: data/sftp/inbox/demo__campaign.csv\n\nPOST /sendEmail returns HTTP 200 even on API errors. Check requestStatus and statusCode.",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  event: [pre(newCustRef)],
  variable: [
    { key: "baseUrl", value: "http://127.0.0.1:3000" },
    { key: "dashboardUrl", value: "http://127.0.0.1:3001" },
    { key: "userName", value: "demo" },
    { key: "password", value: "demo-pass" },
    { key: "apiKey", value: "demo-key" },
    { key: "adminKey", value: "dev-admin-key" },
    { key: "fromEmail", value: "alerts@example.com" },
    { key: "replyTo", value: "alerts@example.com" },
    { key: "recipient", value: "user@example.com" },
    { key: "recipient2", value: "second@example.com" },
    { key: "recipient3", value: "third@example.com" },
    { key: "tenantId", value: "" },
    { key: "promoTenantId", value: "" },
    { key: "promoUser", value: "" },
    { key: "semiTenantId", value: "" },
    { key: "semiUser", value: "" },
    { key: "messageId", value: "" },
    { key: "batchId", value: "" },
    { key: "custRef", value: "pm001" },
    { key: "openToken", value: "" },
    { key: "clickToken", value: "" },
    { key: "unsubscribeToken", value: "" },
    { key: "newApiKey", value: "" },
  ],
  item: [
    {
      name: "00 Setup",
      description: "Run these first. They save tenantId and prepare the demo account for bulk sends.",
      item: [
        request({
          name: "GET /health",
          method: "GET",
          path: "/health",
          events: [capture(["pm.test('ok', () => pm.expect(pm.response.json().ok).to.eql(true));"])],
        }),
        request({
          name: "GET dashboard proxy /gateway/health",
          method: "GET",
          path: "/health",
          description: "Same health check through the dashboard rewrite. Requires dashboard on port 3001.",
          events: [
            pre(["pm.request.url = pm.variables.get('dashboardUrl') + '/gateway/health';"]),
          ],
        }),
        request({
          name: "GET /admin/tenants",
          method: "GET",
          path: "/admin/tenants",
          headers: adminGetHeaders,
          events: [capture(saveIds)],
        }),
        request({
          name: "PATCH demo maxRecipients=10 for bulk",
          method: "PATCH",
          path: "/admin/tenants/{{tenantId}}",
          headers: adminHeaders,
          body: jsonBody({ maxRecipients: 10, trafficType: "pure_trans", active: true, apiAccess: true }),
          description: "Demo tenant starts with maxRecipients=1. Bulk Multiple sends need a higher limit.",
        }),
        request({
          name: "PUT webhook to demo receiver",
          method: "PUT",
          path: "/admin/tenants/{{tenantId}}/webhook",
          headers: adminHeaders,
          body: jsonBody({ url: "http://127.0.0.1:3000/demo/webhook", format: "json" }),
        }),
        request({
          name: "GET /admin/tenants/:id/templates",
          method: "GET",
          path: "/admin/tenants/{{tenantId}}/templates",
          headers: adminGetHeaders,
        }),
      ],
    },
    {
      name: "01 Single send — types and auth",
      description: "Dashboard Phase 1 Send tab plus extra body types.",
      item: [
        request({
          name: "HTML + text (username/password)",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload()),
          events: [sendTest],
        }),
        request({
          name: "HTML only",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ message: message({ text: "", html: "<h1>HTML only</h1><p>No plain text body.</p>" }) })),
          events: [sendTest],
        }),
        request({
          name: "Text only",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ message: message({ html: "", text: "Plain text only email." }) })),
          events: [sendTest],
        }),
        request({
          name: "includeFooter=no",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ includeFooter: "no" })),
          events: [sendTest],
        }),
        request({
          name: "API key in body",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody({ version: "1.0", key: "{{apiKey}}", includeFooter: "yes", requestType: "Single", message: message() }),
          events: [sendTest],
        }),
        request({
          name: "Bearer API key",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          auth: bearerAuth,
          body: jsonBody({ version: "1.0", includeFooter: "yes", requestType: "Single", message: message() }),
          events: [sendTest],
        }),
        request({
          name: "Basic auth header",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          auth: basicAuth,
          body: jsonBody({ version: "1.0", includeFooter: "yes", requestType: "Single", message: message() }),
          events: [sendTest],
        }),
        request({
          name: "Tags + attachment",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              message: message({
                mtag: { mtag1: "postman", mtag2: "campaign" },
                attachments: [{ name: "note.txt", attachmentData: "aGVsbG8gcG9zdG1hbg==" }],
              }),
            }),
          ),
          events: [sendTest],
        }),
        request({
          name: "Dashboard default payload",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody({
            version: "1.0",
            includeFooter: "yes",
            userName: "{{userName}}",
            password: "{{password}}",
            message: {
              custRef: "{{custRef}}",
              html: "<p>Hello from the email gateway dashboard.</p>",
              text: "Hello from the email gateway dashboard.",
              subject: "Dashboard test",
              fromEmail: "{{fromEmail}}",
              fromName: "Dashboard",
              replyTo: "{{replyTo}}",
              recipient: "{{recipient}}",
            },
          }),
          events: [sendTest],
        }),
      ],
    },
    {
      name: "02 Templates",
      description: "Dashboard Phase 4 Content tab: create templates, then send with placeholders, groups, and attachments.",
      item: [
        request({
          name: "Upsert WELCOME template",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/templates",
          headers: adminHeaders,
          body: jsonBody({
            templateId: "WELCOME",
            html: "<p>Hello {{name}}</p><p><a href=\"https://example.com\">Visit our site</a></p>",
            text: "Hello {{name}}\nVisit https://example.com",
          }),
        }),
        request({
          name: "Upsert template without placeholders",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/templates",
          headers: adminHeaders,
          body: jsonBody({
            templateId: "HTML_TMPL_ID_without_PH",
            html: "<p>Hello</p>",
            text: "Hello",
          }),
        }),
        request({
          name: "Upsert grouped OTP template",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/templates",
          headers: adminHeaders,
          body: jsonBody({
            templateId: "OTP_LOGIN",
            groupId: "otp",
            html: "<p>Your login code is {{code}}</p>",
            text: "Your login code is {{code}}",
          }),
        }),
        request({
          name: "Upsert reminder template",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/templates",
          headers: adminHeaders,
          body: jsonBody({
            templateId: "REMINDER",
            groupId: "semi",
            html: "<p>Hi {{name}}, this is a reminder for {{item}}.</p>",
            text: "Hi {{name}}, this is a reminder for {{item}}.",
          }),
        }),
        request({
          name: "List templates",
          method: "GET",
          path: "/admin/tenants/{{tenantId}}/templates",
          headers: adminGetHeaders,
        }),
        request({
          name: "Send WELCOME template",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              message: message({
                html: "",
                text: "",
                subject: "Welcome template",
                template: { templateId: "WELCOME", templateValues: { name: "Postman" } },
              }),
            }),
          ),
          events: [sendTest],
        }),
        request({
          name: "Send template without placeholders",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              message: message({
                html: "",
                text: "",
                subject: "No placeholder template",
                template: { templateId: "HTML_TMPL_ID_without_PH", templateValues: {} },
              }),
            }),
          ),
          events: [sendTest],
        }),
        request({
          name: "Send grouped OTP template",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              message: message({
                html: "",
                text: "",
                subject: "OTP login",
                template: { templateId: "OTP_LOGIN", groupId: "otp", templateValues: { code: "482913" } },
              }),
            }),
          ),
          events: [sendTest],
        }),
        request({
          name: "Dashboard template + attachment send",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              message: message({
                html: "",
                text: "",
                subject: "Phase 4 template send",
                fromName: "Dashboard",
                template: { templateId: "WELCOME", templateValues: { name: "Het" } },
                attachments: [{ name: "note.txt", attachmentData: "aGVsbG8gZnJvbSBkYXNoYm9hcmQ=" }],
              }),
            }),
          ),
          events: [sendTest],
        }),
        request({
          name: "PUT footer",
          method: "PUT",
          path: "/admin/tenants/{{tenantId}}/footer",
          headers: adminHeaders,
          body: jsonBody({ footerText: "You received this email from an authorized sender." }),
        }),
        request({
          name: "GET credit units quote",
          method: "GET",
          path: "/admin/credit-units",
          query: [{ key: "bytes", value: "103424" }],
          headers: adminGetHeaders,
        }),
      ],
    },
    {
      name: "03 Bulk email",
      description: "Two bulk styles: one send with many recipients, and CSV/JSONL campaign batches used by the dashboard Ingress tab.",
      item: [
        request({
          name: "Multiple recipients in one send",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              requestType: "Multiple",
              message: message({
                subject: "Bulk multiple recipients",
                recipient: "{{recipient}},{{recipient2}},{{recipient3}}",
              }),
            }),
          ),
          description: "Run 00 Setup first so maxRecipients is 10.",
          events: [sendTest],
        }),
        request({
          name: "Multiple recipients with semicolon list",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              requestType: "Multiple",
              message: message({
                subject: "Bulk semicolon recipients",
                recipient: "{{recipient}};{{recipient2}}",
              }),
            }),
          ),
          events: [sendTest],
        }),
        request({
          name: "CSV batch campaign",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/batches",
          headers: adminHeaders,
          body: jsonBody({
            filename: "dashboard.csv",
            format: "csv",
            content: "toEmail,custRef,subject,text\na@example.com,batch-1,Batch A,Hello A\nb@example.com,batch-2,Batch B,Hello B\nc@example.com,batch-3,Batch C,Hello C",
          }),
          events: [capture(saveIds)],
        }),
        request({
          name: "JSONL batch campaign",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/batches",
          headers: adminHeaders,
          body: jsonBody({
            filename: "campaign.jsonl",
            format: "jsonl",
            content:
              '{"toEmail":"a@example.com","custRef":"j1","subject":"JSONL A","text":"Hello A"}\n{"toEmail":"b@example.com","custRef":"j2","subject":"JSONL B","text":"Hello B"}',
          }),
          events: [capture(saveIds)],
        }),
        request({
          name: "CSV batch with WELCOME template",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/batches",
          headers: adminHeaders,
          body: jsonBody({
            filename: "welcome-batch.csv",
            format: "csv",
            content:
              "toEmail,custRef,subject,templateId,name\na@example.com,tb1,Welcome A,WELCOME,Alice\nb@example.com,tb2,Welcome B,WELCOME,Bob",
          }),
          events: [capture(saveIds)],
        }),
        request({
          name: "CSV batch HTML + text",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/batches",
          headers: adminHeaders,
          body: jsonBody({
            filename: "html-batch.csv",
            format: "csv",
            content:
              "toEmail,custRef,subject,text,html\na@example.com,h1,HTML A,Hello A,<p>Hello A</p>\nb@example.com,h2,HTML B,Hello B,<p>Hello B</p>",
          }),
          events: [capture(saveIds)],
        }),
        request({
          name: "GET /admin/batches",
          method: "GET",
          path: "/admin/batches",
          headers: adminGetHeaders,
        }),
      ],
    },
    {
      name: "04 Traffic types",
      description: "Dashboard Phase 6: pure_trans, semi_trans, promotional. Promotional mail needs consent and footer=yes.",
      item: [
        request({
          name: "Create semi-transactional tenant",
          method: "POST",
          path: "/admin/tenants",
          headers: adminHeaders,
          body: jsonBody({
            name: "Semi Tenant",
            username: "semi-{{$timestamp}}",
            password: "semi-pass",
            credits: 50,
            trafficType: "semi_trans",
            maxRecipients: 5,
            allowedIps: ["127.0.0.1", "::1"],
            fromAddresses: [{ email: "alerts@example.com", displayName: "Alerts" }],
            replyTo: ["alerts@example.com"],
          }),
          events: [
            capture([
              "pm.test('created', () => pm.expect(pm.response.code).to.eql(201));",
              "const json = pm.response.json();",
              "if (json.tenant?.id) { pm.collectionVariables.set('semiTenantId', json.tenant.id); pm.environment.set('semiTenantId', json.tenant.id); }",
              "if (json.tenant?.username) { pm.collectionVariables.set('semiUser', json.tenant.username); pm.environment.set('semiUser', json.tenant.username); }",
            ]),
          ],
        }),
        request({
          name: "Send semi-transactional reminder template",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody({
            version: "1.0",
            userName: "{{semiUser}}",
            password: "semi-pass",
            includeFooter: "yes",
            trafficType: "semi_trans",
            message: {
              custRef: "{{custRef}}",
              html: "<p>Hi {{name}}, this is a reminder for {{item}}.</p>",
              text: "Hi {{name}}, this is a reminder for {{item}}.",
              subject: "Appointment reminder",
              fromEmail: "{{fromEmail}}",
              fromName: "Alerts",
              replyTo: "{{replyTo}}",
              recipient: "{{recipient}}",
            },
          }),
          events: [sendTest],
        }),
        request({
          name: "Create promotional tenant",
          method: "POST",
          path: "/admin/tenants",
          headers: adminHeaders,
          body: jsonBody({
            name: "Promo Tenant",
            username: "promo-{{$timestamp}}",
            password: "promo-pass",
            credits: 50,
            trafficType: "promotional",
            maxRecipients: 5,
            allowedIps: ["127.0.0.1", "::1"],
            fromAddresses: [{ email: "alerts@example.com", displayName: "Alerts" }],
            replyTo: ["alerts@example.com"],
          }),
          events: [
            capture([
              "pm.test('created', () => pm.expect(pm.response.code).to.eql(201));",
              "const json = pm.response.json();",
              "if (json.tenant?.id) { pm.collectionVariables.set('promoTenantId', json.tenant.id); pm.environment.set('promoTenantId', json.tenant.id); }",
              "if (json.tenant?.username) { pm.collectionVariables.set('promoUser', json.tenant.username); pm.environment.set('promoUser', json.tenant.username); }",
            ]),
          ],
        }),
        request({
          name: "Promo send without consent → 218",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody({
            version: "1.0",
            userName: "{{promoUser}}",
            password: "promo-pass",
            includeFooter: "yes",
            message: message({ subject: "Promo blocked" }),
          }),
          events: [capture(["pm.test('blocked', () => pm.expect(pm.response.json().statusCode).to.eql('218'));"])],
        }),
        request({
          name: "Add promotional consent",
          method: "POST",
          path: "/admin/tenants/{{promoTenantId}}/consent",
          headers: adminHeaders,
          body: jsonBody({ email: "{{recipient}}", source: "dashboard" }),
        }),
        request({
          name: "List promotional consent",
          method: "GET",
          path: "/admin/tenants/{{promoTenantId}}/consent",
          headers: adminGetHeaders,
        }),
        request({
          name: "Promo send with consent",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody({
            version: "1.0",
            userName: "{{promoUser}}",
            password: "promo-pass",
            includeFooter: "yes",
            trafficType: "promotional",
            message: message({ subject: "Promo offer", html: "<p>Special offer</p>", text: "Special offer" }),
          }),
          events: [sendTest],
        }),
        request({
          name: "Restore demo to pure_trans",
          method: "PATCH",
          path: "/admin/tenants/{{tenantId}}",
          headers: adminHeaders,
          body: jsonBody({ trafficType: "pure_trans" }),
        }),
      ],
    },
    {
      name: "05 Query-string and form send",
      description: "Dashboard Phase 6 query-string API. GET /email and POST /email.",
      item: [
        request({
          name: "GET /email dashboard query send",
          method: "GET",
          path: "/email",
          query: [
            { key: "uname", value: "{{userName}}" },
            { key: "pass", value: "{{password}}" },
            { key: "fromEmail", value: "{{fromEmail}}" },
            { key: "fromName", value: "Dashboard" },
            { key: "replyTo", value: "{{replyTo}}" },
            { key: "toEmail", value: "{{recipient}}" },
            { key: "subject", value: "Query string test" },
            { key: "msgPlain", value: "Hello from the query-string API." },
            { key: "custRef", value: "{{custRef}}" },
          ],
          events: [sendTest],
        }),
        request({
          name: "GET /email with WELCOME template",
          method: "GET",
          path: "/email",
          query: [
            { key: "uname", value: "{{userName}}" },
            { key: "pass", value: "{{password}}" },
            { key: "fromEmail", value: "{{fromEmail}}" },
            { key: "fromName", value: "Alerts" },
            { key: "replyTo", value: "{{replyTo}}" },
            { key: "toEmail", value: "{{recipient}}" },
            { key: "subject", value: "Query template" },
            { key: "TemplateID", value: "WELCOME" },
            { key: "TemplateValues", value: "name:{QueryUser}" },
            { key: "custRef", value: "{{custRef}}" },
          ],
          events: [sendTest],
        }),
        request({
          name: "GET /email with API key",
          method: "GET",
          path: "/email",
          query: [
            { key: "key", value: "{{apiKey}}" },
            { key: "fromEmail", value: "{{fromEmail}}" },
            { key: "fromName", value: "Alerts" },
            { key: "replyTo", value: "{{replyTo}}" },
            { key: "toEmail", value: "{{recipient}}" },
            { key: "subject", value: "Query key send" },
            { key: "msgPlain", value: "Hello with API key" },
            { key: "msgHTML", value: "<p>Hello with API key</p>" },
            { key: "custRef", value: "{{custRef}}" },
          ],
          events: [sendTest],
        }),
        request({
          name: "GET /email with attachment",
          method: "GET",
          path: "/email",
          query: [
            { key: "uname", value: "{{userName}}" },
            { key: "pass", value: "{{password}}" },
            { key: "fromEmail", value: "{{fromEmail}}" },
            { key: "fromName", value: "Alerts" },
            { key: "replyTo", value: "{{replyTo}}" },
            { key: "toEmail", value: "{{recipient}}" },
            { key: "subject", value: "Query attachment" },
            { key: "msgPlain", value: "See attached" },
            { key: "attachment_count", value: "1" },
            { key: "attachment_name_0", value: "note.txt" },
            { key: "attachment_data_0", value: "aGVsbG8gcG9zdG1hbg==" },
            { key: "custRef", value: "{{custRef}}" },
          ],
          events: [sendTest],
        }),
        request({
          name: "POST /email form send",
          method: "POST",
          path: "/email",
          headers: [{ key: "Content-Type", value: "application/x-www-form-urlencoded" }],
          body: formBody([
            ["uname", "{{userName}}"],
            ["pass", "{{password}}"],
            ["fromEmail", "{{fromEmail}}"],
            ["fromName", "Alerts"],
            ["replyTo", "{{replyTo}}"],
            ["toEmail", "{{recipient}}"],
            ["subject", "Form send from Postman"],
            ["msgPlain", "Hello from form body"],
            ["msgHTML", "<p>Hello from form body</p>"],
            ["includeFooter", "yes"],
            ["custRef", "{{custRef}}"],
          ]),
          events: [sendTest],
        }),
      ],
    },
    {
      name: "06 Delivery reports",
      description: "Dashboard Phase 2 Delivery tab.",
      item: [
        request({
          name: "POST /getDlr",
          method: "POST",
          path: "/getDlr",
          headers: jsonHeader,
          body: jsonBody({
            userName: "{{userName}}",
            password: "{{password}}",
            messageId: "{{messageId}}",
            message: { custRef: "{{custRef}}" },
          }),
        }),
        request({
          name: "GET /admin/messages",
          method: "GET",
          path: "/admin/messages",
          headers: adminGetHeaders,
          events: [capture(saveIds)],
        }),
        request({
          name: "GET /admin/messages/:messageId",
          method: "GET",
          path: "/admin/messages/{{messageId}}",
          headers: adminGetHeaders,
          events: [capture(saveIds)],
        }),
        request({
          name: "GET /admin/messages/:messageId/events",
          method: "GET",
          path: "/admin/messages/{{messageId}}/events",
          headers: adminGetHeaders,
        }),
      ],
    },
    {
      name: "07 Tracking",
      description: "Dashboard Phase 5. Send HTML with a link, wait for delivery, then load message tracking tokens.",
      item: [
        request({
          name: "Load tracking tokens from message",
          method: "GET",
          path: "/admin/messages/{{messageId}}",
          headers: adminGetHeaders,
          events: [capture(saveIds)],
        }),
        request({
          name: "Simulate open pixel",
          method: "GET",
          path: "/t/o/{{openToken}}",
        }),
        request({
          name: "Simulate click redirect",
          method: "GET",
          path: "/t/c/{{clickToken}}",
        }),
        request({
          name: "Simulate unsubscribe page",
          method: "GET",
          path: "/t/u/{{unsubscribeToken}}",
        }),
        request({
          name: "One-click unsubscribe POST",
          method: "POST",
          path: "/t/u/{{unsubscribeToken}}",
        }),
        request({
          name: "Load engagement events",
          method: "GET",
          path: "/admin/messages/{{messageId}}/events",
          headers: adminGetHeaders,
        }),
      ],
    },
    {
      name: "08 Webhooks",
      description: "Dashboard Phase 3 Webhooks tab.",
      item: [
        request({
          name: "Save webhook JSON format",
          method: "PUT",
          path: "/admin/tenants/{{tenantId}}/webhook",
          headers: adminHeaders,
          body: jsonBody({ url: "http://127.0.0.1:3000/demo/webhook", format: "json" }),
        }),
        request({
          name: "Save webhook query format",
          method: "PUT",
          path: "/admin/tenants/{{tenantId}}/webhook",
          headers: adminHeaders,
          body: jsonBody({ url: "http://127.0.0.1:3000/demo/webhook", format: "query" }),
        }),
        request({
          name: "POST /demo/webhook",
          method: "POST",
          path: "/demo/webhook",
          headers: jsonHeader,
          body: jsonBody({ messageId: "{{messageId}}", status: "sent", eventCode: "2.0.0", recipient: "{{recipient}}" }),
        }),
        request({
          name: "GET /demo/webhook events",
          method: "GET",
          path: "/demo/webhook",
        }),
      ],
    },
    {
      name: "09 Admin tenants",
      description: "Dashboard Phase 0 Tenants tab plus remaining admin routes.",
      item: [
        request({
          name: "Create tenant",
          method: "POST",
          path: "/admin/tenants",
          headers: adminHeaders,
          body: jsonBody({
            name: "Test Tenant",
            username: "tester-{{$timestamp}}",
            password: "tester-pass",
            credits: 50,
            allowedIps: ["127.0.0.1", "::1"],
            fromAddresses: [{ email: "alerts@example.com" }],
            replyTo: ["alerts@example.com"],
          }),
        }),
        request({
          name: "GET tenant by id",
          method: "GET",
          path: "/admin/tenants/{{tenantId}}",
          headers: adminGetHeaders,
        }),
        request({
          name: "Deactivate tenant",
          method: "PATCH",
          path: "/admin/tenants/{{tenantId}}",
          headers: adminHeaders,
          body: jsonBody({ active: false }),
        }),
        request({
          name: "Activate tenant",
          method: "PATCH",
          path: "/admin/tenants/{{tenantId}}",
          headers: adminHeaders,
          body: jsonBody({ active: true }),
        }),
        request({
          name: "Replace IP allowlist",
          method: "PUT",
          path: "/admin/tenants/{{tenantId}}/ips",
          headers: adminHeaders,
          body: jsonBody({ ips: ["127.0.0.1", "::1", "::ffff:127.0.0.1"] }),
        }),
        request({
          name: "Add from address",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/from-addresses",
          headers: adminHeaders,
          body: jsonBody({ email: "alerts@example.com", displayName: "Alerts" }),
        }),
        request({
          name: "Add reply-to",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/reply-to",
          headers: adminHeaders,
          body: jsonBody({ email: "alerts@example.com" }),
        }),
        request({
          name: "Add credits",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/credits",
          headers: adminHeaders,
          body: jsonBody({ delta: 10 }),
        }),
        request({
          name: "Blacklist recipient",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/suppression",
          headers: adminHeaders,
          body: jsonBody({ email: "blocked@example.com", reason: "blacklist" }),
        }),
        request({
          name: "Unsubscribe suppression",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/suppression",
          headers: adminHeaders,
          body: jsonBody({ email: "left@example.com", reason: "unsubscribe" }),
        }),
        request({
          name: "Add demo consent",
          method: "POST",
          path: "/admin/tenants/{{tenantId}}/consent",
          headers: adminHeaders,
          body: jsonBody({ email: "{{recipient}}", source: "dashboard" }),
        }),
        request({
          name: "List demo consent",
          method: "GET",
          path: "/admin/tenants/{{tenantId}}/consent",
          headers: adminGetHeaders,
        }),
      ],
    },
    {
      name: "10 Negative tests",
      description: "HTTP status is still 200 for send APIs. Read statusCode.",
      item: [
        request({
          name: "Bad password → 201",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ password: "wrong-password" })),
        }),
        request({
          name: "Unknown from → 209",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ message: message({ fromEmail: "other@example.com" }) })),
        }),
        request({
          name: "Unknown reply-to → 210",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ message: message({ replyTo: "other@example.com" }) })),
        }),
        request({
          name: "Invalid recipient → 202",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ message: message({ recipient: "not-an-email" }) })),
        }),
        request({
          name: "Blank subject → 213",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(payload({ message: message({ subject: "   " }) })),
        }),
        request({
          name: "Unknown template → 207",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              message: message({ html: "", text: "", template: { templateId: "missing", templateValues: {} } }),
            }),
          ),
        }),
        request({
          name: "Single request with 2 recipients → 220",
          method: "POST",
          path: "/sendEmail",
          headers: jsonHeader,
          body: jsonBody(
            payload({
              requestType: "Single",
              message: message({ recipient: "{{recipient}},{{recipient2}}" }),
            }),
          ),
        }),
        request({
          name: "Missing JSON content-type → 216",
          method: "POST",
          path: "/sendEmail",
          headers: [{ key: "Content-Type", value: "text/plain" }],
          body: { mode: "raw", raw: "not-json" },
        }),
        request({
          name: "Admin without key → 401",
          method: "GET",
          path: "/admin/tenants",
        }),
      ],
    },
  ],
};

const environment = {
  id: "a91c4e20-8d77-4c11-b0aa-emailgatewayenv",
  name: "Email Gateway Local",
  values: [
    { key: "baseUrl", value: "http://127.0.0.1:3000", enabled: true, type: "default" },
    { key: "dashboardUrl", value: "http://127.0.0.1:3001", enabled: true, type: "default" },
    { key: "userName", value: "demo", enabled: true, type: "default" },
    { key: "password", value: "demo-pass", enabled: true, type: "secret" },
    { key: "apiKey", value: "demo-key", enabled: true, type: "secret" },
    { key: "adminKey", value: "dev-admin-key", enabled: true, type: "secret" },
    { key: "fromEmail", value: "alerts@example.com", enabled: true, type: "default" },
    { key: "replyTo", value: "alerts@example.com", enabled: true, type: "default" },
    { key: "recipient", value: "user@example.com", enabled: true, type: "default" },
    { key: "recipient2", value: "second@example.com", enabled: true, type: "default" },
    { key: "recipient3", value: "third@example.com", enabled: true, type: "default" },
    { key: "tenantId", value: "", enabled: true, type: "default" },
    { key: "promoTenantId", value: "", enabled: true, type: "default" },
    { key: "promoUser", value: "", enabled: true, type: "default" },
    { key: "semiTenantId", value: "", enabled: true, type: "default" },
    { key: "semiUser", value: "", enabled: true, type: "default" },
    { key: "messageId", value: "", enabled: true, type: "default" },
    { key: "batchId", value: "", enabled: true, type: "default" },
    { key: "custRef", value: "pm001", enabled: true, type: "default" },
    { key: "openToken", value: "", enabled: true, type: "default" },
    { key: "clickToken", value: "", enabled: true, type: "default" },
    { key: "unsubscribeToken", value: "", enabled: true, type: "default" },
  ],
  _postman_variable_scope: "environment",
};

writeFileSync(join(dir, "Email-Gateway.postman_collection.json"), JSON.stringify(collection, null, 2) + "\n");
writeFileSync(join(dir, "Email-Gateway-Local.postman_environment.json"), JSON.stringify(environment, null, 2) + "\n");
console.log("Wrote expanded Postman collection and environment");
