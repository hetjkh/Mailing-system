"use client";

import { useEffect, useMemo, useState } from "react";
import { gateway, type Json } from "@/lib/api";

type Tab = "overview" | "tenants" | "send" | "delivery" | "webhooks" | "content" | "tracking" | "ingress" | "analytics" | "panel";
type AuthMode = "payload" | "bearer" | "basic";

type Tenant = {
  id: string;
  name: string;
  username: string;
  active: boolean;
  apiAccess: boolean;
  credits: number;
  webhookUrl: string | null;
  fromAddresses: string[];
  replyTo: string[];
  allowedIps: string[];
  trafficType: string;
  reporting?: string;
  maxRecipients: number;
};

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "overview", label: "Overview", hint: "Health and current phase" },
  { id: "tenants", label: "Phase 0 Tenants", hint: "Accounts, credits, from, IPs" },
  { id: "send", label: "Phase 1 Send", hint: "POST /sendEmail" },
  { id: "delivery", label: "Phase 2 Delivery", hint: "DLR and message status" },
  { id: "webhooks", label: "Phase 3 Webhooks", hint: "Callback URL and events" },
  { id: "content", label: "Phase 4 Content", hint: "Templates, files, footer, credits" },
  { id: "tracking", label: "Phase 5 Tracking", hint: "Open, click, unsubscribe" },
  { id: "ingress", label: "Phase 6 Ingress", hint: "Types, query string, SMTP, batch" },
  { id: "analytics", label: "Analytics", hint: "Delivery, opens, clicks, latency" },
  { id: "panel", label: "Customer panel", hint: "Tenant login and reporting" },
];

export default function DashboardPage() {
  const [tab, setTab] = useState<Tab>("overview");
  const [adminKey, setAdminKey] = useState("dev-admin-key");
  const [authMode, setAuthMode] = useState<AuthMode>("payload");
  const [userName, setUserName] = useState("demo");
  const [password, setPassword] = useState("demo-pass");
  const [apiKey, setApiKey] = useState("demo-key");
  const [health, setHealth] = useState<Json>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<Record<string, unknown>[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<Record<string, unknown>[]>([]);
  const [result, setResult] = useState<Json>(null);
  const [busy, setBusy] = useState(false);
  const [lastMessageId, setLastMessageId] = useState("");

  const selected = tenants.find((item) => item.id === selectedId) ?? tenants[0];
  const defaultFrom = selected?.fromAddresses.includes("hetjani818@gmail.com")
    ? "hetjani818@gmail.com"
    : (selected?.fromAddresses[0] ?? "alerts@example.com");

  const [fromEmail, setFromEmail] = useState("alerts@example.com");
  const [replyTo, setReplyTo] = useState("alerts@example.com");
  const [recipient, setRecipient] = useState("hetjani818@gmail.com");
  const [subject, setSubject] = useState("Dashboard test");
  const [text, setText] = useState("Hello from the email gateway dashboard.");
  const [html, setHtml] = useState("<p>Hello from the email gateway dashboard.</p>");
  const [custRef, setCustRef] = useState("dash-001");
  const [lookupId, setLookupId] = useState("");

  const [newTenant, setNewTenant] = useState({
    name: "Test Tenant",
    username: "tester",
    password: "tester-pass",
    credits: "50",
    fromEmail: "alerts@example.com",
  });
  const [creditDelta, setCreditDelta] = useState("10");
  const [extraFrom, setExtraFrom] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("http://127.0.0.1:3000/demo/webhook");
  const [suppressEmail, setSuppressEmail] = useState("");
  const [templateId, setTemplateId] = useState("WELCOME");
  const [templateName, setTemplateName] = useState("Het");
  const [footerText, setFooterText] = useState("You received this email from an authorized sender.");
  const [attachName, setAttachName] = useState("note.txt");
  const [attachBody, setAttachBody] = useState("hello from dashboard");
  const [creditBytes, setCreditBytes] = useState("103424");
  const [templates, setTemplates] = useState<Record<string, unknown>[]>([]);
  const [tracking, setTracking] = useState<Record<string, unknown>[]>([]);
  const [events, setEvents] = useState<Record<string, unknown>[]>([]);
  const [trafficType, setTrafficType] = useState("pure_trans");
  const [consentEmail, setConsentEmail] = useState("user@example.com");
  const [batchCsv, setBatchCsv] = useState(
    "toEmail,custRef,subject,text\na@example.com,batch-1,Batch A,Hello A\nb@example.com,batch-2,Batch B,Hello B",
  );
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [panelToken, setPanelToken] = useState("");
  const [panelMessages, setPanelMessages] = useState<Record<string, unknown>[]>([]);
  const [panelStats, setPanelStats] = useState<Record<string, unknown> | null>(null);
  const [reporting, setReporting] = useState("webhook");
  const [doiConfirmUrl, setDoiConfirmUrl] = useState("");

  const resultText = useMemo(() => JSON.stringify(result, null, 2), [result]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setResult({ error: error instanceof Error ? error.message : "Request failed" });
    } finally {
      setBusy(false);
    }
  }

  async function refreshHealth() {
    const res = await gateway("/health");
    setHealth(res.data);
  }

  async function refreshTenants() {
    const res = await gateway("/admin/tenants", { adminKey });
    const list = ((res.data as { tenants?: Tenant[] })?.tenants ?? []) as Tenant[];
    setTenants(list);
    if (!selectedId && list[0]) setSelectedId(list[0].id);
    setResult(res.data);
  }

  async function refreshMessages() {
    const res = await gateway("/admin/messages", { adminKey });
    setMessages(((res.data as { messages?: Record<string, unknown>[] })?.messages ?? []) as Record<string, unknown>[]);
    setResult(res.data);
  }

  async function refreshWebhooks() {
    const res = await gateway("/demo/webhook");
    setWebhookEvents(((res.data as { events?: Record<string, unknown>[] })?.events ?? []) as Record<string, unknown>[]);
    setResult(res.data);
  }

  useEffect(() => {
    void refreshHealth();
    void refreshTenants();
  }, []);

  useEffect(() => {
    if (defaultFrom) {
      setFromEmail(defaultFrom);
      setReplyTo(selected?.replyTo.includes(defaultFrom) ? defaultFrom : (selected?.replyTo[0] ?? defaultFrom));
    }
  }, [defaultFrom, selected]);

  function authHeaders(): Record<string, string> {
    if (authMode === "bearer") return { authorization: `Bearer ${apiKey}` };
    if (authMode === "basic") return { authorization: `Basic ${btoa(`${userName}:${password}`)}` };
    return {};
  }

  function authBody() {
    if (authMode === "payload") return { userName, password };
    return {};
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--line)] bg-[var(--panel)] px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-[var(--muted)]">Email gateway operations console</p>
            <h1 className="text-2xl font-semibold">Dashboard · Gateway, analytics, and panel</h1>
          </div>
          <div className="flex flex-wrap gap-3">
            <a className="btn" href="/client">
              Client dashboard
            </a>
            <Field label="Admin key">
              <input value={adminKey} onChange={(e) => setAdminKey(e.target.value)} className="w-44" />
            </Field>
            <button className="btn" onClick={() => run(async () => { await refreshHealth(); await refreshTenants(); })}>
              Refresh
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 lg:grid-cols-[240px_1fr]">
        <nav className="flex flex-col gap-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-lg border px-3 py-3 text-left ${
                tab === item.id
                  ? "border-[var(--accent)] bg-[var(--panel-2)]"
                  : "border-[var(--line)] bg-[var(--panel)]"
              }`}
            >
              <div className="font-medium">{item.label}</div>
              <div className="text-xs text-[var(--muted)]">{item.hint}</div>
            </button>
          ))}
        </nav>

        <main className="space-y-4">
          {tab === "overview" && (
            <Card title="System status">
              <p className="text-[var(--muted)]">
                HTTP API on port 3000, HTTPS API on port {(health as { httpsPort?: number } | null)?.httpsPort ?? 3443}. This dashboard proxies HTTP requests through Next.js.
              </p>
              <pre className="result">{JSON.stringify(health, null, 2)}</pre>
              <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--muted)]">
                <li>SMTP ingress {(health as { smtpIngressPort?: number } | null)?.smtpIngressPort ?? 2525} with STARTTLS and MIME attachments</li>
                <li>SFTP {(health as { sftpPort?: number } | null)?.sftpPort ?? 2222} and FTP {(health as { ftpPort?: number } | null)?.ftpPort ?? 2121} for campaign files up to 10 million rows</li>
                <li>Webhooks include DLR, open, click, and unsubscribe fields from the API spec</li>
                <li>Analytics covers delivery, open, click, and latency rates</li>
                <li>Customer panel login shows tenant messages when reporting is set to panel</li>
                <li>Double opt-in sends a confirmation link before promotional consent is stored</li>
              </ul>
            </Card>
          )}

          {tab === "tenants" && (
            <>
              <Card title="Tenants">
                <div className="mb-3 flex gap-2">
                  <button className="btn" onClick={() => run(refreshTenants)}>Load tenants</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-[var(--muted)]">
                      <tr>
                        <th>Name</th><th>User</th><th>Credits</th><th>Active</th><th>From</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tenants.map((tenant) => (
                        <tr
                          key={tenant.id}
                          className={`cursor-pointer border-t border-[var(--line)] ${selected?.id === tenant.id ? "bg-[var(--panel-2)]" : ""}`}
                          onClick={() => setSelectedId(tenant.id)}
                        >
                          <td>{tenant.name}</td>
                          <td>{tenant.username}</td>
                          <td>{tenant.credits}</td>
                          <td>{tenant.active ? "yes" : "no"}</td>
                          <td>{tenant.fromAddresses.join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card title="Create tenant">
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Name"><input value={newTenant.name} onChange={(e) => setNewTenant({ ...newTenant, name: e.target.value })} /></Field>
                  <Field label="Username"><input value={newTenant.username} onChange={(e) => setNewTenant({ ...newTenant, username: e.target.value })} /></Field>
                  <Field label="Password"><input value={newTenant.password} onChange={(e) => setNewTenant({ ...newTenant, password: e.target.value })} /></Field>
                  <Field label="Credits"><input value={newTenant.credits} onChange={(e) => setNewTenant({ ...newTenant, credits: e.target.value })} /></Field>
                  <Field label="From / Reply-To"><input value={newTenant.fromEmail} onChange={(e) => setNewTenant({ ...newTenant, fromEmail: e.target.value })} /></Field>
                </div>
                <button
                  className="btn mt-3"
                  onClick={() =>
                    run(async () => {
                      const res = await gateway("/admin/tenants", {
                        adminKey,
                        body: {
                          name: newTenant.name,
                          username: newTenant.username,
                          password: newTenant.password,
                          credits: Number(newTenant.credits),
                          allowedIps: ["127.0.0.1", "::1"],
                          fromAddresses: [{ email: newTenant.fromEmail }],
                          replyTo: [newTenant.fromEmail],
                        },
                      });
                      setResult(res.data);
                      await refreshTenants();
                    })
                  }
                >
                  Create tenant
                </button>
              </Card>

              {selected && (
                <Card title={`Manage ${selected.name}`}>
                  <p className="mb-3 text-sm text-[var(--muted)]">ID: {selected.id}</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Add credits">
                      <div className="flex gap-2">
                        <input value={creditDelta} onChange={(e) => setCreditDelta(e.target.value)} />
                        <button
                          className="btn"
                          onClick={() =>
                            run(async () => {
                              const res = await gateway(`/admin/tenants/${selected.id}/credits`, {
                                adminKey,
                                body: { delta: Number(creditDelta) },
                              });
                              setResult(res.data);
                              await refreshTenants();
                            })
                          }
                        >
                          Add
                        </button>
                      </div>
                    </Field>
                    <Field label="Add From address">
                      <div className="flex gap-2">
                        <input value={extraFrom} onChange={(e) => setExtraFrom(e.target.value)} placeholder="name@domain.com" />
                        <button
                          className="btn"
                          onClick={() =>
                            run(async () => {
                              const res = await gateway(`/admin/tenants/${selected.id}/from-addresses`, {
                                adminKey,
                                body: { email: extraFrom },
                              });
                              setResult(res.data);
                              await refreshTenants();
                            })
                          }
                        >
                          Add
                        </button>
                      </div>
                    </Field>
                    <Field label="Suppress recipient">
                      <div className="flex gap-2">
                        <input value={suppressEmail} onChange={(e) => setSuppressEmail(e.target.value)} />
                        <button
                          className="btn"
                          onClick={() =>
                            run(async () => {
                              const res = await gateway(`/admin/tenants/${selected.id}/suppression`, {
                                adminKey,
                                body: { email: suppressEmail, reason: "blacklist" },
                              });
                              setResult(res.data);
                            })
                          }
                        >
                          Blacklist
                        </button>
                      </div>
                    </Field>
                    <div className="flex items-end gap-2">
                      <button
                        className="btn"
                        onClick={() =>
                          run(async () => {
                            const res = await gateway(`/admin/tenants/${selected.id}`, {
                              adminKey,
                              method: "PATCH",
                              body: { active: !selected.active },
                            });
                            setResult(res.data);
                            await refreshTenants();
                          })
                        }
                      >
                        {selected.active ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </div>
                </Card>
              )}
            </>
          )}

          {tab === "send" && (
            <Card title="Send email">
              <div className="mb-4 grid gap-3 md:grid-cols-3">
                <Field label="Auth mode">
                  <select value={authMode} onChange={(e) => setAuthMode(e.target.value as AuthMode)}>
                    <option value="payload">Payload username/password</option>
                    <option value="bearer">Bearer API key</option>
                    <option value="basic">Basic header</option>
                  </select>
                </Field>
                <Field label="Username"><input value={userName} onChange={(e) => setUserName(e.target.value)} /></Field>
                <Field label="Password"><input value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
                <Field label="API key"><input value={apiKey} onChange={(e) => setApiKey(e.target.value)} /></Field>
                <Field label="From"><input value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} /></Field>
                <Field label="Reply-To"><input value={replyTo} onChange={(e) => setReplyTo(e.target.value)} /></Field>
                <Field label="Recipient"><input value={recipient} onChange={(e) => setRecipient(e.target.value)} /></Field>
                <Field label="Customer ref"><input value={custRef} onChange={(e) => setCustRef(e.target.value)} /></Field>
                <Field label="Subject"><input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
              </div>
              <Field label="Text body"><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
              <div className="mt-3">
                <Field label="HTML body"><textarea rows={3} value={html} onChange={(e) => setHtml(e.target.value)} /></Field>
              </div>
              <button
                className="btn mt-4"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const res = await gateway("/sendEmail", {
                      headers: authHeaders(),
                      body: {
                        version: "1.0",
                        includeFooter: "yes",
                        ...authBody(),
                        message: {
                          custRef,
                          html,
                          text,
                          subject,
                          fromEmail,
                          fromName: "Dashboard",
                          replyTo,
                          recipient,
                        },
                      },
                    });
                    setResult(res.data);
                    const messageId = (res.data as { messageId?: string })?.messageId;
                    if (messageId) {
                      setLastMessageId(messageId);
                      setLookupId(messageId);
                    }
                  })
                }
              >
                Send email
              </button>
              {lastMessageId && <p className="mt-3 text-sm text-[var(--good)]">Last message ID: {lastMessageId}</p>}
            </Card>
          )}

          {tab === "delivery" && (
            <>
              <Card title="Lookup delivery report">
                <div className="flex flex-wrap gap-2">
                  <input
                    className="min-w-72"
                    value={lookupId}
                    onChange={(e) => setLookupId(e.target.value)}
                    placeholder="messageId"
                  />
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway("/getDlr", {
                          body: { userName, password, messageId: lookupId },
                        });
                        setResult(res.data);
                      })
                    }
                  >
                    Get DLR
                  </button>
                  <button className="btn" onClick={() => run(refreshMessages)}>Load recent messages</button>
                </div>
              </Card>
              <Card title="Recent messages">
                <table className="w-full text-left text-sm">
                  <thead className="text-[var(--muted)]">
                    <tr><th>Message ID</th><th>Ref</th><th>Status</th><th>Created</th></tr>
                  </thead>
                  <tbody>
                    {messages.map((row) => (
                      <tr
                        key={String(row.message_id)}
                        className="cursor-pointer border-t border-[var(--line)]"
                        onClick={() => setLookupId(String(row.message_id))}
                      >
                        <td>{String(row.message_id)}</td>
                        <td>{String(row.cust_ref)}</td>
                        <td>{String(row.status)}</td>
                        <td>{String(row.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          )}

          {tab === "content" && selected && (
            <>
              <Card title="Templates and footer">
                <div className="mb-3 flex flex-wrap gap-2">
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/admin/tenants/${selected.id}/templates`, { adminKey });
                        setTemplates(((res.data as { templates?: Record<string, unknown>[] })?.templates ?? []) as Record<string, unknown>[]);
                        setResult(res.data);
                      })
                    }
                  >
                    Load templates
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/admin/tenants/${selected.id}/footer`, {
                          adminKey,
                          method: "PUT",
                          body: { footerText },
                        });
                        setResult(res.data);
                      })
                    }
                  >
                    Save footer
                  </button>
                </div>
                <Field label="Footer text">
                  <input value={footerText} onChange={(e) => setFooterText(e.target.value)} />
                </Field>
                <div className="mt-3 space-y-2">
                  {templates.map((item) => (
                    <pre key={String(item.templateId)} className="result">{JSON.stringify(item, null, 2)}</pre>
                  ))}
                </div>
              </Card>

              <Card title="Send with template, attachment, and credit quote">
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Template ID"><input value={templateId} onChange={(e) => setTemplateId(e.target.value)} /></Field>
                  <Field label="Placeholder name"><input value={templateName} onChange={(e) => setTemplateName(e.target.value)} /></Field>
                  <Field label="Attachment name"><input value={attachName} onChange={(e) => setAttachName(e.target.value)} /></Field>
                  <Field label="Attachment text"><input value={attachBody} onChange={(e) => setAttachBody(e.target.value)} /></Field>
                  <Field label="Credit quote bytes"><input value={creditBytes} onChange={(e) => setCreditBytes(e.target.value)} /></Field>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const res = await gateway("/sendEmail", {
                          headers: authHeaders(),
                          body: {
                            version: "1.0",
                            includeFooter: "yes",
                            ...authBody(),
                            message: {
                              custRef: `p4-${Date.now()}`,
                              html: "",
                              text: "",
                              subject: "Phase 4 template send",
                              fromEmail,
                              fromName: "Dashboard",
                              replyTo,
                              recipient,
                              template: { templateId, templateValues: { name: templateName } },
                              attachments: [
                                { name: attachName, attachmentData: btoa(attachBody) },
                              ],
                            },
                          },
                        });
                        setResult(res.data);
                        const messageId = (res.data as { messageId?: string })?.messageId;
                        if (messageId) {
                          setLastMessageId(messageId);
                          setLookupId(messageId);
                        }
                      })
                    }
                  >
                    Send template email
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/admin/credit-units?bytes=${encodeURIComponent(creditBytes)}`, { adminKey });
                        setResult(res.data);
                      })
                    }
                  >
                    Quote credits
                  </button>
                </div>
                {lastMessageId && <p className="mt-3 text-sm text-[var(--good)]">Last message ID: {lastMessageId}</p>}
              </Card>
            </>
          )}

          {tab === "tracking" && (
            <>
              <Card title="Load tracking links">
                <div className="flex flex-wrap gap-2">
                  <input
                    className="min-w-72"
                    value={lookupId}
                    onChange={(e) => setLookupId(e.target.value)}
                    placeholder="messageId"
                  />
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const id = lookupId || lastMessageId;
                        const res = await gateway(`/admin/messages/${id}`, { adminKey });
                        const data = res.data as { tracking?: Record<string, unknown>[]; events?: Record<string, unknown>[] };
                        setTracking(data.tracking ?? []);
                        setEvents(data.events ?? []);
                        setResult(res.data);
                      })
                    }
                  >
                    Load tracking
                  </button>
                </div>
                <div className="mt-3 space-y-2 text-sm">
                  {tracking.map((item) => (
                    <div key={String(item.token)} className="rounded-lg border border-[var(--line)] p-3">
                      <div className="font-medium">{String(item.kind)} · {String(item.to_email)}</div>
                      <div className="break-all text-[var(--muted)]">{String(item.url ?? "")}</div>
                    </div>
                  ))}
                </div>
              </Card>
              <Card title="Simulate recipient actions">
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const open = tracking.find((item) => item.kind === "open");
                        if (!open) throw new Error("Load tracking first");
                        const res = await fetch(`/gateway/t/o/${String(open.token)}`);
                        setResult({ status: res.status, contentType: res.headers.get("content-type") });
                      })
                    }
                  >
                    Simulate open
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const click = tracking.find((item) => item.kind === "click");
                        if (!click) throw new Error("Load tracking first");
                        const res = await fetch(`/gateway/t/c/${String(click.token)}`, { redirect: "manual" });
                        setResult({
                          recorded: true,
                          status: res.status || 302,
                          destination: String(click.destination_url ?? ""),
                        });
                      })
                    }
                  >
                    Simulate click
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const unsub = tracking.find((item) => item.kind === "unsubscribe");
                        if (!unsub) throw new Error("Load tracking first");
                        const res = await fetch(`/gateway/t/u/${String(unsub.token)}`);
                        setResult({ status: res.status, body: await res.text() });
                      })
                    }
                  >
                    Simulate unsubscribe
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const id = lookupId || lastMessageId;
                        const res = await gateway(`/admin/messages/${id}/events`, { adminKey });
                        setEvents(((res.data as { events?: Record<string, unknown>[] })?.events ?? []) as Record<string, unknown>[]);
                        setResult(res.data);
                      })
                    }
                  >
                    Load events
                  </button>
                </div>
              </Card>
              <Card title="Engagement events">
                <div className="space-y-3">
                  {events.map((event, index) => (
                    <pre key={index} className="result">{JSON.stringify(event, null, 2)}</pre>
                  ))}
                  {events.length === 0 && <p className="text-sm text-[var(--muted)]">No engagement events loaded yet.</p>}
                </div>
              </Card>
            </>
          )}

          {tab === "ingress" && selected && (
            <>
              <Card title="Traffic type">
                <p className="mb-3 text-sm text-[var(--muted)]">
                  Current type: {selected.trafficType}. Pure transactional is for OTP and orders. Semi-transactional is for reminders. Promotional needs consent and a footer.
                </p>
                <Field label="Traffic type">
                  <select value={trafficType} onChange={(e) => setTrafficType(e.target.value)}>
                    <option value="pure_trans">Pure transactional</option>
                    <option value="semi_trans">Semi-transactional</option>
                    <option value="promotional">Promotional</option>
                  </select>
                </Field>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/admin/tenants/${selected.id}`, {
                          adminKey,
                          method: "PATCH",
                          body: { trafficType },
                        });
                        setResult(res.data);
                        await refreshTenants();
                      })
                    }
                  >
                    Save traffic type
                  </button>
                </div>
                <div className="mt-4">
                  <Field label="Promotional consent email">
                    <input value={consentEmail} onChange={(e) => setConsentEmail(e.target.value)} />
                  </Field>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      className="btn"
                      onClick={() =>
                        run(async () => {
                          const res = await gateway(`/admin/tenants/${selected.id}/consent`, {
                            adminKey,
                            body: { email: consentEmail, source: "dashboard" },
                          });
                          setResult(res.data);
                        })
                      }
                    >
                      Add consent
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        run(async () => {
                          const res = await gateway(`/admin/tenants/${selected.id}/consent`, {
                            adminKey,
                            body: { email: consentEmail, mode: "double" },
                          });
                          const url = (res.data as { confirmUrl?: string })?.confirmUrl ?? "";
                          setDoiConfirmUrl(url);
                          setResult(res.data);
                        })
                      }
                    >
                      Start double opt-in
                    </button>
                  </div>
                  {doiConfirmUrl && (
                    <p className="mt-3 break-all text-sm text-[var(--muted)]">
                      Confirmation link: {doiConfirmUrl}
                    </p>
                  )}
                </div>
                <div className="mt-4">
                  <Field label="Reporting mode">
                    <select value={reporting} onChange={(e) => setReporting(e.target.value)}>
                      <option value="webhook">Webhook</option>
                      <option value="panel">Panel</option>
                    </select>
                  </Field>
                  <button
                    className="btn mt-3"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/admin/tenants/${selected.id}`, {
                          adminKey,
                          method: "PATCH",
                          body: { reporting },
                        });
                        setResult(res.data);
                        await refreshTenants();
                      })
                    }
                  >
                    Save reporting mode
                  </button>
                </div>
              </Card>

              <Card title="Query-string send">
                <p className="mb-3 text-sm text-[var(--muted)]">
                  Sends one email through GET /email, the Unicorn query-string API.
                </p>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const params = new URLSearchParams({
                        uname: userName,
                        pass: password,
                        fromEmail,
                        fromName: "Dashboard",
                        toEmail: recipient,
                        replyTo,
                        subject: "Query string test",
                        msgPlain: "Hello from the query-string API.",
                        custRef: `qs-${Date.now()}`,
                      });
                      const res = await gateway(`/email?${params.toString()}`);
                      setResult(res.data);
                      const messageId = (res.data as { messageId?: string })?.messageId;
                      if (messageId) {
                        setLastMessageId(messageId);
                        setLookupId(messageId);
                      }
                    })
                  }
                >
                  Send query-string email
                </button>
              </Card>

              <Card title="SMTP ingress">
                <p className="text-sm text-[var(--muted)]">
                  Customer apps can submit mail to port {(health as { smtpIngressPort?: number } | null)?.smtpIngressPort ?? 2525} with username and password. AUTH PLAIN or AUTH LOGIN, STARTTLS, and MIME attachments are supported. A successful DATA command returns a MID.
                </p>
              </Card>

              <Card title="SFTP / CSV batch">
                <p className="mb-3 text-sm text-[var(--muted)]">
                  Upload a CSV campaign, drop a file named username__campaign.csv into data/sftp/inbox, or send the file over SFTP port {(health as { sftpPort?: number } | null)?.sftpPort ?? 2222} or FTP port {(health as { ftpPort?: number } | null)?.ftpPort ?? 2121}. Each row becomes its own message ID. Rows can include attachment_name and attachment_data. Spec limit is 10 million rows.
                </p>
                <Field label="CSV content">
                  <textarea rows={5} value={batchCsv} onChange={(e) => setBatchCsv(e.target.value)} />
                </Field>
                <button
                  className="btn mt-3"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const res = await gateway(`/admin/tenants/${selected.id}/batches`, {
                        adminKey,
                        body: { filename: "dashboard.csv", format: "csv", content: batchCsv },
                      });
                      setResult(res.data);
                    })
                  }
                >
                  Upload batch
                </button>
              </Card>
            </>
          )}

          {tab === "analytics" && (
            <Card title="Delivery analytics">
              <p className="mb-3 text-sm text-[var(--muted)]">
                Rates use accepted messages, sent deliveries, opens, clicks, and average delivery latency.
              </p>
              <button
                className="btn"
                onClick={() =>
                  run(async () => {
                    const query = selected?.id ? `?tenantId=${encodeURIComponent(selected.id)}` : "";
                    const res = await gateway(`/admin/analytics${query}`, { adminKey });
                    setAnalytics((res.data ?? {}) as Record<string, unknown>);
                    setResult(res.data);
                  })
                }
              >
                Load analytics
              </button>
              {analytics && (
                <div className="mt-4 grid gap-3 md:grid-cols-4">
                  {[
                    ["Messages", analytics.messages],
                    ["Sent", analytics.sent],
                    ["Delivery rate", `${analytics.deliveryRate ?? 0}%`],
                    ["Open rate", `${analytics.openRate ?? 0}%`],
                    ["Click rate", `${analytics.clickRate ?? 0}%`],
                    ["Opens", analytics.opens],
                    ["Clicks", analytics.clicks],
                    ["Avg latency", `${analytics.avgLatencyMs ?? 0} ms`],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-lg border border-[var(--line)] p-3">
                      <div className="text-xs text-[var(--muted)]">{String(label)}</div>
                      <div className="text-lg font-semibold">{String(value ?? 0)}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === "panel" && (
            <>
              <Card title="Customer panel login">
                <p className="mb-3 text-sm text-[var(--muted)]">
                  Tenants with reporting set to panel review delivery in this panel. Login uses the tenant username and password.
                </p>
                <button
                  className="btn"
                  onClick={() =>
                    run(async () => {
                      const login = await gateway("/panel/login", { body: { username: userName, password } });
                      const token = String((login.data as { token?: string })?.token ?? "");
                      setPanelToken(token);
                      if (!token) {
                        setResult(login.data);
                        return;
                      }
                      const stats = await gateway("/panel/analytics", { headers: { authorization: `Bearer ${token}` } });
                      const list = await gateway("/panel/messages", { headers: { authorization: `Bearer ${token}` } });
                      setPanelStats((stats.data ?? {}) as Record<string, unknown>);
                      setPanelMessages(((list.data as { messages?: Record<string, unknown>[] })?.messages ?? []) as Record<string, unknown>[]);
                      setResult({ login: login.data, analytics: stats.data, messages: list.data });
                    })
                  }
                >
                  Open customer panel
                </button>
                {panelToken && <p className="mt-3 text-sm text-[var(--good)]">Panel session active</p>}
                {panelStats && (
                  <pre className="result mt-3">{JSON.stringify(panelStats, null, 2)}</pre>
                )}
              </Card>
              <Card title="Panel messages">
                <table className="w-full text-left text-sm">
                  <thead className="text-[var(--muted)]">
                    <tr><th>Message ID</th><th>Ref</th><th>Status</th><th>Created</th></tr>
                  </thead>
                  <tbody>
                    {panelMessages.map((row) => (
                      <tr key={String(row.message_id)} className="border-t border-[var(--line)]">
                        <td>{String(row.message_id)}</td>
                        <td>{String(row.cust_ref)}</td>
                        <td>{String(row.status)}</td>
                        <td>{String(row.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          )}

          {tab === "webhooks" && selected && (
            <>
              <Card title="Tenant webhook">
                <p className="mb-3 text-sm text-[var(--muted)]">
                  Current URL: {selected.webhookUrl ?? "not set"}
                </p>
                <Field label="Webhook URL">
                  <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
                </Field>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/admin/tenants/${selected.id}/webhook`, {
                          adminKey,
                          method: "PUT",
                          body: { url: webhookUrl, format: "json" },
                        });
                        setResult(res.data);
                        await refreshTenants();
                      })
                    }
                  >
                    Save webhook
                  </button>
                  <button className="btn" onClick={() => run(refreshWebhooks)}>Load demo events</button>
                </div>
              </Card>
              <Card title="Demo webhook events">
                <div className="space-y-3">
                  {webhookEvents.map((event, index) => (
                    <pre key={index} className="result">{JSON.stringify(event, null, 2)}</pre>
                  ))}
                  {webhookEvents.length === 0 && <p className="text-sm text-[var(--muted)]">No demo events loaded yet.</p>}
                </div>
              </Card>
            </>
          )}

          <Card title="Last API response">
            <pre className="result">{busy ? "Working..." : resultText}</pre>
          </Card>
        </main>
      </div>

      <style jsx global>{`
        input, select, textarea {
          width: 100%;
          border: 1px solid var(--line);
          background: #10161d;
          color: var(--text);
          border-radius: 8px;
          padding: 8px 10px;
        }
        .btn {
          border: 1px solid var(--line);
          background: var(--accent);
          color: #061018;
          border-radius: 8px;
          padding: 8px 12px;
          font-weight: 600;
        }
        .btn:disabled { opacity: 0.6; }
        .result {
          overflow: auto;
          white-space: pre-wrap;
          background: #10161d;
          border: 1px solid var(--line);
          border-radius: 8px;
          padding: 12px;
          font-family: var(--font-geist-mono), monospace;
          font-size: 12px;
        }
        td, th { padding: 8px 6px; }
      `}</style>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-[var(--muted)]">{label}</span>
      {children}
    </label>
  );
}
