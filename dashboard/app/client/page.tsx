"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { gateway, type Json } from "@/lib/api";

type Tab = "compose" | "template" | "delivery" | "campaigns" | "tracking" | "webhooks" | "consent" | "analytics";

type Profile = {
  id: string;
  name: string;
  username: string;
  credits: number;
  trafficType: string;
  reporting: string;
  accountType: string;
  webhookUrl: string | null;
  webhookFormat: string;
  fromAddresses: string[];
  replyTo: string[];
};

type Template = { templateId: string; groupId: string | null; html: string; text: string };

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "compose", label: "Compose", hint: "Send a single email" },
  { id: "template", label: "Templates", hint: "Send with a saved template" },
  { id: "delivery", label: "Delivery", hint: "Check DLR and message status" },
  { id: "campaigns", label: "Campaigns", hint: "Upload CSV / JSONL batches" },
  { id: "tracking", label: "Tracking", hint: "Open, click, unsubscribe links" },
  { id: "webhooks", label: "Webhooks", hint: "Delivery callback URL" },
  { id: "consent", label: "Consent", hint: "Promotional opt-in" },
  { id: "analytics", label: "Analytics", hint: "Rates and latency" },
];

export default function ClientDashboardPage() {
  const [tab, setTab] = useState<Tab>("compose");
  const [username, setUsername] = useState("demo");
  const [password, setPassword] = useState("demo-pass");
  const [token, setToken] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Json>(null);
  const [toast, setToast] = useState("");

  const [fromEmail, setFromEmail] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [fromName, setFromName] = useState("Client");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("Hello from the client dashboard");
  const [text, setText] = useState("This message was sent from the client dashboard.");
  const [html, setHtml] = useState("<p>This message was sent from the client dashboard.</p>");
  const [custRef, setCustRef] = useState(() => `client-${Date.now()}`);
  const [includeFooter, setIncludeFooter] = useState("yes");
  const [attachName, setAttachName] = useState("note.txt");
  const [attachBody, setAttachBody] = useState("attached from client dashboard");
  const [useAttachment, setUseAttachment] = useState(false);

  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [templateName, setTemplateName] = useState("Friend");

  const [messages, setMessages] = useState<Record<string, unknown>[]>([]);
  const [lookupId, setLookupId] = useState("");
  const [messageDetail, setMessageDetail] = useState<Record<string, unknown> | null>(null);

  const [batchCsv, setBatchCsv] = useState(
    "toEmail,custRef,subject,text\nuser1@example.com,c1,Hello A,Body A\nuser2@example.com,c2,Hello B,Body B",
  );
  const [batches, setBatches] = useState<Record<string, unknown>[]>([]);

  const [webhookUrl, setWebhookUrl] = useState("http://127.0.0.1:3000/demo/webhook");
  const [consentEmail, setConsentEmail] = useState("");
  const [consentList, setConsentList] = useState<Record<string, unknown>[]>([]);
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);

  const resultText = useMemo(() => JSON.stringify(result, null, 2), [result]);
  const loggedIn = Boolean(token && profile);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setToast("");
    try {
      await action();
    } catch (error) {
      setResult({ error: error instanceof Error ? error.message : "Request failed" });
      setToast(error instanceof Error ? error.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  function authHeaders() {
    return { authorization: `Bearer ${token}` };
  }

  async function login() {
    await run(async () => {
      const res = await gateway("/panel/login", { body: { username, password } });
      if (res.status !== 200 || !(res.data as { token?: string })?.token) {
        throw new Error("Login failed. Check username and password.");
      }
      const data = res.data as { token: string; profile?: Profile };
      setToken(data.token);
      const me = data.profile ?? ((await gateway("/panel/me", { headers: { authorization: `Bearer ${data.token}` } })).data as Profile);
      setProfile(me);
      setFromEmail(me.fromAddresses[0] ?? "");
      setReplyTo(me.replyTo[0] ?? me.fromAddresses[0] ?? "");
      setWebhookUrl(me.webhookUrl ?? "http://127.0.0.1:3000/demo/webhook");
      setResult(res.data);
      setToast(`Signed in as ${me.username}`);
    });
  }

  async function refreshMessages() {
    const res = await gateway("/panel/messages", { headers: authHeaders() });
    setMessages(((res.data as { messages?: Record<string, unknown>[] })?.messages ?? []) as Record<string, unknown>[]);
    setResult(res.data);
  }

  async function refreshTemplates() {
    const res = await gateway("/panel/templates", { headers: authHeaders() });
    const list = ((res.data as { templates?: Template[] })?.templates ?? []) as Template[];
    setTemplates(list);
    if (!templateId && list[0]) setTemplateId(list[0].templateId);
    setResult(res.data);
  }

  async function refreshBatches() {
    const res = await gateway("/panel/batches", { headers: authHeaders() });
    setBatches(((res.data as { batches?: Record<string, unknown>[] })?.batches ?? []) as Record<string, unknown>[]);
    setResult(res.data);
  }

  async function refreshConsent() {
    const res = await gateway("/panel/consent", { headers: authHeaders() });
    setConsentList(((res.data as { consent?: Record<string, unknown>[] })?.consent ?? []) as Record<string, unknown>[]);
    setResult(res.data);
  }

  async function refreshAnalytics() {
    const res = await gateway("/panel/analytics", { headers: authHeaders() });
    setAnalytics((res.data ?? {}) as Record<string, unknown>);
    setResult(res.data);
  }

  async function refreshMe() {
    const res = await gateway("/panel/me", { headers: authHeaders() });
    setProfile(res.data as Profile);
  }

  useEffect(() => {
    if (!loggedIn) return;
    void refreshMessages();
    void refreshTemplates();
    void refreshAnalytics();
  }, [loggedIn]);

  async function sendCompose() {
    await run(async () => {
      const res = await gateway("/panel/send", {
        headers: authHeaders(),
        body: {
          version: "1.0",
          includeFooter,
          requestType: "Single",
          message: {
            custRef,
            fromEmail,
            fromName,
            replyTo,
            recipient,
            subject,
            text,
            html,
            attachments: useAttachment
              ? [{ name: attachName, attachmentData: btoa(attachBody) }]
              : undefined,
          },
        },
      });
      setResult(res.data);
      const messageId = (res.data as { messageId?: string; requestStatus?: string })?.messageId;
      if ((res.data as { requestStatus?: string })?.requestStatus === "success" && messageId) {
        setLookupId(messageId);
        setToast(`Sent · message ID ${messageId}`);
        setCustRef(`client-${Date.now()}`);
        await refreshMessages();
        await refreshMe();
      } else {
        setToast((res.data as { statusDesc?: string })?.statusDesc ?? "Send failed");
      }
    });
  }

  async function sendTemplate() {
    await run(async () => {
      const res = await gateway("/panel/send", {
        headers: authHeaders(),
        body: {
          version: "1.0",
          includeFooter: "yes",
          message: {
            custRef: `tpl-${Date.now()}`,
            fromEmail,
            fromName,
            replyTo,
            recipient,
            subject: subject || "Template email",
            html: "",
            text: "",
            template: { templateId, templateValues: { name: templateName } },
          },
        },
      });
      setResult(res.data);
      const messageId = (res.data as { messageId?: string })?.messageId;
      if ((res.data as { requestStatus?: string })?.requestStatus === "success" && messageId) {
        setLookupId(messageId);
        setToast(`Template sent · ${messageId}`);
        await refreshMessages();
      } else {
        setToast((res.data as { statusDesc?: string })?.statusDesc ?? "Send failed");
      }
    });
  }

  if (!loggedIn) {
    return (
      <div className="min-h-screen px-6 py-10">
        <div className="mx-auto max-w-md space-y-6">
          <div>
            <p className="text-sm text-[var(--muted)]">Client portal</p>
            <h1 className="text-3xl font-semibold">Sign in to send mail</h1>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Use your gateway username and password. No Postman needed.
            </p>
          </div>
          <Card title="Account">
            <div className="space-y-3">
              <Field label="Username">
                <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
              </Field>
              <Field label="Password">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </Field>
              <button className="btn w-full" disabled={busy} onClick={() => void login()}>
                {busy ? "Signing in..." : "Open client dashboard"}
              </button>
            </div>
          </Card>
          <p className="text-center text-sm text-[var(--muted)]">
            Demo account: <code>demo</code> / <code>demo-pass</code>
          </p>
          <p className="text-center text-sm">
            <Link className="text-[var(--accent)] underline" href="/">
              Admin test console
            </Link>
          </p>
          {toast && <p className="text-center text-sm text-[var(--bad)]">{toast}</p>}
        </div>
        <GlobalStyles />
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--line)] bg-[var(--panel)] px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-[var(--muted)]">Client dashboard</p>
            <h1 className="text-2xl font-semibold">{profile.name}</h1>
            <p className="text-sm text-[var(--muted)]">
              @{profile.username} · {profile.credits} credits · {profile.trafficType} · reporting {profile.reporting}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className="btn-ghost" href="/">
              Admin console
            </Link>
            <button
              className="btn-ghost"
              onClick={() => {
                setToken("");
                setProfile(null);
                setResult(null);
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 lg:grid-cols-[220px_1fr]">
        <nav className="flex flex-col gap-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-lg border px-3 py-3 text-left ${
                tab === item.id ? "border-[var(--accent)] bg-[var(--panel-2)]" : "border-[var(--line)] bg-[var(--panel)]"
              }`}
            >
              <div className="font-medium">{item.label}</div>
              <div className="text-xs text-[var(--muted)]">{item.hint}</div>
            </button>
          ))}
        </nav>

        <main className="space-y-4">
          {toast && (
            <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3 text-sm text-[var(--good)]">
              {toast}
            </div>
          )}

          {tab === "compose" && (
            <Card title="Compose email">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="From">
                  <select value={fromEmail} onChange={(e) => setFromEmail(e.target.value)}>
                    {profile.fromAddresses.map((email) => (
                      <option key={email} value={email}>
                        {email}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Reply-To">
                  <select value={replyTo} onChange={(e) => setReplyTo(e.target.value)}>
                    {profile.replyTo.map((email) => (
                      <option key={email} value={email}>
                        {email}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="From name">
                  <input value={fromName} onChange={(e) => setFromName(e.target.value)} />
                </Field>
                <Field label="Recipient">
                  <input
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder="customer@example.com"
                  />
                </Field>
                <Field label="Subject">
                  <input value={subject} onChange={(e) => setSubject(e.target.value)} />
                </Field>
                <Field label="Customer ref">
                  <input value={custRef} onChange={(e) => setCustRef(e.target.value)} />
                </Field>
                <Field label="Include footer">
                  <select value={includeFooter} onChange={(e) => setIncludeFooter(e.target.value)}>
                    <option value="yes">yes</option>
                    <option value="no">no</option>
                  </select>
                </Field>
              </div>
              <div className="mt-3 grid gap-3">
                <Field label="Text body">
                  <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
                </Field>
                <Field label="HTML body">
                  <textarea rows={3} value={html} onChange={(e) => setHtml(e.target.value)} />
                </Field>
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={useAttachment} onChange={(e) => setUseAttachment(e.target.checked)} />
                Attach a small text file
              </label>
              {useAttachment && (
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <Field label="Attachment name">
                    <input value={attachName} onChange={(e) => setAttachName(e.target.value)} />
                  </Field>
                  <Field label="Attachment text">
                    <input value={attachBody} onChange={(e) => setAttachBody(e.target.value)} />
                  </Field>
                </div>
              )}
              <button className="btn mt-4" disabled={busy || !recipient} onClick={() => void sendCompose()}>
                {busy ? "Sending..." : "Send email"}
              </button>
            </Card>
          )}

          {tab === "template" && (
            <Card title="Send with template">
              <div className="mb-3 flex flex-wrap gap-2">
                <button className="btn-ghost" onClick={() => run(refreshTemplates)}>
                  Refresh templates
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Template">
                  <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                    {templates.map((item) => (
                      <option key={item.templateId} value={item.templateId}>
                        {item.templateId}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Placeholder name">
                  <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
                </Field>
                <Field label="Recipient">
                  <input value={recipient} onChange={(e) => setRecipient(e.target.value)} />
                </Field>
                <Field label="Subject">
                  <input value={subject} onChange={(e) => setSubject(e.target.value)} />
                </Field>
              </div>
              {templates.find((item) => item.templateId === templateId) && (
                <pre className="result mt-3">
                  {templates.find((item) => item.templateId === templateId)?.html ||
                    templates.find((item) => item.templateId === templateId)?.text}
                </pre>
              )}
              <button className="btn mt-4" disabled={busy || !templateId || !recipient} onClick={() => void sendTemplate()}>
                Send template email
              </button>
            </Card>
          )}

          {tab === "delivery" && (
            <>
              <Card title="Check delivery">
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
                        const res = await gateway("/panel/dlr", {
                          headers: authHeaders(),
                          body: { messageId: lookupId },
                        });
                        setResult(res.data);
                        setToast((res.data as { deliveryStatus?: string })?.deliveryStatus ?? "Loaded");
                      })
                    }
                  >
                    Get DLR
                  </button>
                  <button
                    className="btn-ghost"
                    onClick={() =>
                      run(async () => {
                        const res = await gateway(`/panel/messages/${lookupId}`, { headers: authHeaders() });
                        setMessageDetail((res.data ?? null) as Record<string, unknown> | null);
                        setResult(res.data);
                      })
                    }
                  >
                    Full detail
                  </button>
                  <button className="btn-ghost" onClick={() => run(refreshMessages)}>
                    Refresh list
                  </button>
                </div>
              </Card>
              <Card title="Recent messages">
                <table className="w-full text-left text-sm">
                  <thead className="text-[var(--muted)]">
                    <tr>
                      <th>Message ID</th>
                      <th>Ref</th>
                      <th>Status</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {messages.map((row) => (
                      <tr
                        key={String(row.message_id)}
                        className="cursor-pointer border-t border-[var(--line)] hover:bg-[var(--panel-2)]"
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
              {messageDetail && (
                <Card title="Message detail">
                  <pre className="result">{JSON.stringify(messageDetail, null, 2)}</pre>
                </Card>
              )}
            </>
          )}

          {tab === "campaigns" && (
            <>
              <Card title="Upload campaign file">
                <p className="mb-3 text-sm text-[var(--muted)]">
                  Paste CSV or JSONL. Columns like <code>toEmail,custRef,subject,text</code>. Optional{" "}
                  <code>attachment_name</code> and <code>attachment_data</code>.
                </p>
                <Field label="CSV / JSONL content">
                  <textarea rows={8} value={batchCsv} onChange={(e) => setBatchCsv(e.target.value)} />
                </Field>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const res = await gateway("/panel/batches", {
                          headers: authHeaders(),
                          body: { filename: "client.csv", format: "csv", content: batchCsv },
                        });
                        setResult(res.data);
                        setToast(`Batch accepted ${String((res.data as { totalRows?: number })?.totalRows ?? 0)} rows`);
                        await refreshBatches();
                        await refreshMessages();
                        await refreshMe();
                      })
                    }
                  >
                    Upload CSV campaign
                  </button>
                  <button className="btn-ghost" onClick={() => run(refreshBatches)}>
                    Refresh batches
                  </button>
                </div>
              </Card>
              <Card title="Your batches">
                <div className="space-y-2">
                  {batches.map((batch) => (
                    <pre key={String(batch.id)} className="result">
                      {JSON.stringify(batch, null, 2)}
                    </pre>
                  ))}
                  {batches.length === 0 && <p className="text-sm text-[var(--muted)]">No batches yet.</p>}
                </div>
              </Card>
            </>
          )}

          {tab === "tracking" && (
            <Card title="Tracking links">
              <p className="mb-3 text-sm text-[var(--muted)]">
                Load a message to see open, click, and unsubscribe URLs. Click a link to simulate recipient action.
              </p>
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
                      const res = await gateway(`/panel/messages/${lookupId}`, { headers: authHeaders() });
                      setMessageDetail((res.data ?? null) as Record<string, unknown> | null);
                      setResult(res.data);
                    })
                  }
                >
                  Load tracking
                </button>
              </div>
              <div className="mt-4 space-y-2">
                {(((messageDetail?.tracking as Record<string, unknown>[]) ?? []) as Record<string, unknown>[]).map(
                  (item) => (
                    <div key={String(item.token)} className="rounded-lg border border-[var(--line)] p-3 text-sm">
                      <div className="font-medium">
                        {String(item.kind)} · {String(item.to_email)}
                      </div>
                      <a className="break-all text-[var(--accent)] underline" href={String(item.url)} target="_blank" rel="noreferrer">
                        {String(item.url)}
                      </a>
                    </div>
                  ),
                )}
              </div>
            </Card>
          )}

          {tab === "webhooks" && (
            <Card title="Delivery webhook">
              <p className="mb-3 text-sm text-[var(--muted)]">
                When reporting is webhook, DLR and engagement events POST here. Use the demo endpoint to inspect payloads.
              </p>
              <Field label="Webhook URL">
                <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
              </Field>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  className="btn"
                  onClick={() =>
                    run(async () => {
                      const res = await gateway("/panel/webhook", {
                        headers: authHeaders(),
                        method: "PUT",
                        body: { url: webhookUrl, format: "json" },
                      });
                      setResult(res.data);
                      setProfile(res.data as Profile);
                      setToast("Webhook saved");
                    })
                  }
                >
                  Save webhook
                </button>
                <button
                  className="btn-ghost"
                  onClick={() =>
                    run(async () => {
                      const res = await gateway("/demo/webhook");
                      setResult(res.data);
                    })
                  }
                >
                  View demo events
                </button>
              </div>
            </Card>
          )}

          {tab === "consent" && (
            <Card title="Promotional consent">
              <p className="mb-3 text-sm text-[var(--muted)]">
                Required when your traffic type is promotional. Double opt-in emails a confirmation link first.
              </p>
              <Field label="Email">
                <input value={consentEmail} onChange={(e) => setConsentEmail(e.target.value)} placeholder="user@example.com" />
              </Field>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  className="btn"
                  onClick={() =>
                    run(async () => {
                      const res = await gateway("/panel/consent", {
                        headers: authHeaders(),
                        body: { email: consentEmail, mode: "single" },
                      });
                      setResult(res.data);
                      await refreshConsent();
                      setToast("Consent saved");
                    })
                  }
                >
                  Add consent
                </button>
                <button
                  className="btn-ghost"
                  onClick={() =>
                    run(async () => {
                      const res = await gateway("/panel/consent", {
                        headers: authHeaders(),
                        body: { email: consentEmail, mode: "double" },
                      });
                      setResult(res.data);
                      setToast((res.data as { confirmUrl?: string })?.confirmUrl ?? "Double opt-in started");
                    })
                  }
                >
                  Start double opt-in
                </button>
                <button className="btn-ghost" onClick={() => run(refreshConsent)}>
                  Refresh list
                </button>
              </div>
              <div className="mt-4 space-y-2">
                {consentList.map((item) => (
                  <pre key={String(item.email)} className="result">
                    {JSON.stringify(item, null, 2)}
                  </pre>
                ))}
              </div>
            </Card>
          )}

          {tab === "analytics" && (
            <Card title="Analytics">
              <button className="btn" onClick={() => run(refreshAnalytics)}>
                Refresh analytics
              </button>
              {analytics && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-4">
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

          <Card title="Last response">
            <pre className="result">{busy ? "Working..." : resultText}</pre>
          </Card>
        </main>
      </div>
      <GlobalStyles />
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

function GlobalStyles() {
  return (
    <style jsx global>{`
      input,
      select,
      textarea {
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
      .btn-ghost {
        border: 1px solid var(--line);
        background: var(--panel-2);
        color: var(--text);
        border-radius: 8px;
        padding: 8px 12px;
      }
      .btn:disabled,
      .btn-ghost:disabled {
        opacity: 0.6;
      }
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
      td,
      th {
        padding: 8px 6px;
      }
      code {
        font-family: var(--font-geist-mono), monospace;
        font-size: 0.9em;
      }
    `}</style>
  );
}
