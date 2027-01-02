"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Mail,
  MousePointerClick,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  UserMinus,
  Webhook,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { gateway } from "@/lib/api";

type Row = Record<string, unknown>;

const STATUS_LABELS: Record<string, string> = {
  sent: "Sent",
  suppressed: "Suppressed",
  hard: "Failed permanently",
  soft: "Failed temporarily",
  accepted: "Queued",
  sending: "Sending",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(value: unknown) {
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return String(value ?? "");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} · ${hours}:${minutes}`;
}

function statusLabel(status: unknown) {
  const key = String(status ?? "");
  return STATUS_LABELS[key] ?? (key || "Unknown");
}

function eventName(type: unknown) {
  const key = String(type ?? "");
  if (key === "1" || key === "open") return "Opened";
  if (key === "2" || key === "click") return "Link clicked";
  if (key === "unsubscribe") return "Unsubscribed";
  if (key === "dlr") return "Delivery status";
  return key || "Event";
}

function Panel({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="cb-pane grid content-start gap-4 p-5 sm:p-6" aria-label={title}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold tracking-[-0.02em]">{title}</h2>
          {hint && <p className="cb-muted mt-1 max-w-2xl text-sm leading-6">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Stat({ icon, label, value, hint }: { icon: ReactNode; label: string; value: number; hint: string }) {
  return (
    <div className="cb-pane flex items-start gap-4 p-5">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">{icon}</span>
      <div className="min-w-0">
        <p className="cb-muted text-[13px] font-semibold">{label}</p>
        <p className="mt-0.5 text-[28px] font-semibold tracking-[-0.03em]">{value.toLocaleString()}</p>
        <p className="cb-faint text-xs">{hint}</p>
      </div>
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="cb-btn shrink-0"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export function TrackingPanel({
  token,
  messages,
  opens,
  clicks,
  unsubscribes,
  initialMessageId,
}: {
  token: string;
  messages: Row[];
  opens: number;
  clicks: number;
  unsubscribes: number;
  initialMessageId: string;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(initialMessageId);
  const [detail, setDetail] = useState<Row | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = messages.filter((row) => {
      if (!needle) return true;
      return [row.message_id, row.recipient, row.subject, row.cust_ref].some((value) =>
        String(value ?? "").toLowerCase().includes(needle),
      );
    });
    return rows.slice(0, 12);
  }, [messages, query]);

  async function load(messageId: string) {
    if (!messageId.trim()) return;
    setSelectedId(messageId);
    setLoading(true);
    setError("");
    const res = await gateway(`/panel/messages/${encodeURIComponent(messageId.trim())}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    setLoading(false);
    if (res.status !== 200 || !res.data || typeof res.data !== "object") {
      setDetail(null);
      setError("No message was found with that ID.");
      return;
    }
    setDetail(res.data as Row);
  }

  useEffect(() => {
    const first = initialMessageId || String(messages[0]?.message_id ?? "");
    if (first) void load(first);
    // Load the latest message once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tracking = ((detail?.tracking as Row[]) ?? []) as Row[];
  const events = ((detail?.events as Row[]) ?? []) as Row[];
  const selectedMessage = messages.find((row) => String(row.message_id) === selectedId);
  const groups = [
    { kind: "open", label: "Open tracking", hint: "Records when the recipient opens the email.", icon: <Eye size={17} /> },
    { kind: "click", label: "Click tracking", hint: "Records when the recipient clicks a link.", icon: <MousePointerClick size={17} /> },
    { kind: "unsubscribe", label: "Unsubscribe link", hint: "Lets the recipient stop receiving emails.", icon: <UserMinus size={17} /> },
  ];

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Stat icon={<Eye size={20} />} label="Opens" value={opens} hint="Times recipients opened an email" />
        <Stat icon={<MousePointerClick size={20} />} label="Clicks" value={clicks} hint="Times recipients clicked a link" />
        <Stat icon={<UserMinus size={20} />} label="Unsubscribes" value={unsubscribes} hint="Recipients who stopped receiving email" />
      </div>

      <Panel
        title="How tracking works"
        hint="Each email can include hidden tracking links. When a recipient opens the email, clicks a link, or unsubscribes, the action is recorded here."
      >
        <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
          {[
            { icon: <Send size={18} />, title: "Email is sent", text: "Tracking links are added to the message." },
            { icon: <Eye size={18} />, title: "Recipient interacts", text: "They open it, click a link, or unsubscribe." },
            { icon: <CheckCircle2 size={18} />, title: "Activity is recorded", text: "The event appears for that message below." },
          ].map((step, index) => (
            <div key={step.title} className="contents">
              <div className="cb-well flex items-start gap-3 rounded-2xl p-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-surface)]">{step.icon}</span>
                <div>
                  <p className="text-sm font-semibold">{step.title}</p>
                  <p className="cb-muted mt-0.5 text-xs leading-5">{step.text}</p>
                </div>
              </div>
              {index < 2 && <ArrowRight size={18} className="cb-faint mx-auto hidden md:block" />}
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.15fr)]">
        <Panel title="Choose a message" hint="Select a recent message, or search by recipient, subject, or message ID.">
          <label className="cb-well flex items-center gap-2 rounded-xl px-3">
            <Search size={16} className="cb-muted" />
            <input
              className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search messages"
              aria-label="Search messages"
            />
          </label>
          <ul className="grid gap-2">
            {filtered.map((row) => {
              const id = String(row.message_id);
              const active = id === selectedId;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => void load(id)}
                    className={`grid w-full gap-1 rounded-2xl border px-4 py-3 text-left transition ${
                      active ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line)] hover:bg-[var(--cb-well)]"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-semibold">{String(row.subject || "No subject")}</span>
                      <span className="cb-well shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold">{statusLabel(row.status)}</span>
                    </span>
                    <span className="cb-muted truncate text-xs">
                      {String(row.recipient || "Recipient not recorded")} · {formatDate(row.created_at)}
                    </span>
                    <span className="cb-faint font-mono text-[11px]">ID {id}</span>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && <li className="cb-muted py-4 text-center text-sm">No messages match this search.</li>}
          </ul>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("messageId");
              void load(String(value ?? ""));
            }}
          >
            <input
              name="messageId"
              className="cb-input min-w-48 flex-1 font-mono text-xs"
              placeholder="Or enter a message ID"
              aria-label="Message ID"
            />
            <Button type="submit">Load</Button>
          </form>
        </Panel>

        <Panel
          title="Tracking for the selected message"
          hint={
            selectedMessage
              ? `${String(selectedMessage.subject || "No subject")} · ${String(selectedMessage.recipient || "")}`
              : selectedId
                ? `Message ID ${selectedId}`
                : "Choose a message to see its tracking links and activity."
          }
        >
          {loading && <p className="cb-muted text-sm">Loading tracking details...</p>}
          {error && <p className="text-sm text-[var(--cb-down)]">{error}</p>}
          {!loading && detail && (
            <>
              <div className="grid gap-3">
                <h3 className="text-sm font-semibold">Activity</h3>
                {events.length > 0 ? (
                  <ol className="grid gap-2">
                    {events.map((event, index) => (
                      <li key={String(event.id ?? index)} className="cb-well flex items-start gap-3 rounded-2xl px-4 py-3">
                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">
                          {String(event.event_type) === "unsubscribe" ? (
                            <UserMinus size={15} />
                          ) : String(event.event_type) === "2" ? (
                            <MousePointerClick size={15} />
                          ) : (
                            <Eye size={15} />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{eventName(event.event_type)}</p>
                          <p className="cb-muted text-xs">
                            {String(event.to_email ?? "")} · {formatDate(event.created_at)}
                          </p>
                          {event.destination_url ? (
                            <p className="cb-faint break-all text-xs">Link: {String(event.destination_url)}</p>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="cb-well rounded-2xl px-4 py-3 text-sm cb-muted">
                    No opens, clicks, or unsubscribes have been recorded for this message yet.
                  </p>
                )}
              </div>

              <div className="grid gap-3">
                <h3 className="text-sm font-semibold">Tracking links in this email</h3>
                {groups.map((group) => {
                  const links = tracking.filter((item) => item.kind === group.kind);
                  return (
                    <div key={group.kind} className="rounded-2xl border border-[var(--cb-line)] p-4">
                      <div className="flex items-start gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">{group.icon}</span>
                        <div>
                          <p className="text-sm font-semibold">{group.label}</p>
                          <p className="cb-muted text-xs">{group.hint}</p>
                        </div>
                      </div>
                      <div className="mt-3 grid gap-2">
                        {links.map((item) => (
                          <div key={String(item.token)} className="flex flex-wrap items-center gap-2">
                            <div className="cb-well min-w-0 flex-1 rounded-xl px-3 py-2">
                              <p className="cb-muted text-[11px]">{String(item.to_email ?? "")}</p>
                              <a
                                className="block truncate font-mono text-xs underline underline-offset-2"
                                href={String(item.url)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {String(item.url)}
                              </a>
                              {item.destination_url ? (
                                <p className="cb-faint truncate text-[11px]">Opens {String(item.destination_url)}</p>
                              ) : null}
                            </div>
                            <CopyButton value={String(item.url)} />
                          </div>
                        ))}
                        {links.length === 0 && <p className="cb-faint text-xs">This message has no {group.label.toLowerCase()} link.</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}

type DemoEvent = { receivedAt: string; payload: Row };

export function WebhooksPanel({
  url,
  setUrl,
  format,
  setFormat,
  reporting,
  busy,
  onSave,
}: {
  url: string;
  setUrl: (value: string) => void;
  format: "json" | "query";
  setFormat: (value: "json" | "query") => void;
  reporting: string;
  busy: boolean;
  onSave: () => void;
}) {
  const [events, setEvents] = useState<DemoEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState("");
  const isDemo = url.includes("/demo/webhook");

  async function loadEvents() {
    setLoading(true);
    const res = await gateway("/demo/webhook");
    const list = ((res.data as { events?: DemoEvent[] } | null)?.events ?? []) as DemoEvent[];
    setEvents(list);
    setLoading(false);
  }

  useEffect(() => {
    void loadEvents();
  }, []);

  const visible = events.filter((event) => {
    const type = String(event.payload.event_type ?? "");
    if (filter === "all") return true;
    if (filter === "delivery") return type === "dlr" || (!type && event.payload.Status);
    if (filter === "open") return type === "1" || type === "open";
    if (filter === "click") return type === "2" || type === "click";
    if (filter === "unsubscribe") return type === "unsubscribe";
    return true;
  });

  const counts = {
    delivery: events.filter((event) => String(event.payload.event_type ?? "") === "dlr").length,
    open: events.filter((event) => String(event.payload.event_type ?? "") === "1").length,
    click: events.filter((event) => String(event.payload.event_type ?? "") === "2").length,
    unsubscribe: events.filter((event) => String(event.payload.event_type ?? "") === "unsubscribe").length,
  };

  return (
    <div className="grid gap-5">
      <Panel
        title="Where should we send email updates?"
        hint="Paste the link from your website, CRM, Slack, or Zapier. Whenever an email is delivered, failed, opened, or clicked, we notify it automatically."
        action={
          <span className="cb-well inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold">
            <span className={`h-2.5 w-2.5 rounded-full ${url.trim() ? "bg-emerald-500" : "bg-[var(--cb-line-2)]"}`} />
            {url.trim() ? "Connected" : "Not connected"}
          </span>
        }
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold">Your app&apos;s update link (Webhook URL)</span>
            <input
              className="cb-input h-12 text-[15px]"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://your-website.com/email-updates"
            />
          </label>
          <Button variant="ink" disabled={busy} onClick={onSave}>
            <Check size={16} />
            Save link
          </Button>
        </div>

        <details className="border-t border-[var(--cb-line)] pt-2.5">
          <summary className="cb-muted cursor-pointer text-xs font-semibold hover:text-[var(--cb-text)]">
            Developer settings (message format: {format === "json" ? "JSON" : "Query string"})
          </summary>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {(
              [
                ["json", "JSON (Recommended)", "Standard format for modern apps"],
                ["query", "Query string", "For older systems using URL parameters"],
              ] as const
            ).map(([value, label, hint]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFormat(value)}
                aria-pressed={format === value}
                className={`rounded-xl border px-3.5 py-2 text-left transition ${
                  format === value ? "border-[var(--cb-pill)] bg-[var(--cb-well)]" : "border-[var(--cb-line)] hover:bg-[var(--cb-well)]/50"
                }`}
              >
                <span className="block text-sm font-semibold">{label}</span>
                <span className="cb-muted block text-xs">{hint}</span>
              </button>
            ))}
          </div>
        </details>
      </Panel>

      <CustomWebhooksBuilder
        onUse={(targetUrl, targetFormat) => {
          setUrl(targetUrl);
          setFormat(targetFormat);
        }}
      />

      <Panel
        title="Notifications received by the demo receiver"
        hint="These are the latest 20 notifications delivered to the built-in demo webhook address. The counts below cover these latest notifications."
        action={
          <Button onClick={() => void loadEvents()} disabled={loading}>
            <RefreshCw size={15} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            ["Delivery status", counts.delivery],
            ["Opened", counts.open],
            ["Link clicked", counts.click],
            ["Unsubscribed", counts.unsubscribe],
          ].map(([label, value]) => (
            <div key={String(label)} className="cb-well rounded-xl px-3 py-2.5">
              <p className="cb-muted text-xs font-semibold">{label}</p>
              <p className="text-xl font-semibold">{value}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter notifications">
          {[
            ["all", "All"],
            ["delivery", "Delivery status"],
            ["open", "Opened"],
            ["click", "Link clicked"],
            ["unsubscribe", "Unsubscribed"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={filter === value}
              onClick={() => setFilter(value)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                filter === value ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-well"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-2">
          {visible.map((event, index) => {
            const payload = event.payload;
            const key = `${event.receivedAt}-${index}`;
            const type = String(payload.event_type ?? "");
            const status = payload.Status ? statusLabel(payload.Status) : "";
            return (
              <div key={key} className="rounded-2xl border border-[var(--cb-line)] px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
                      {type === "1" ? <Eye size={16} /> : type === "2" ? <MousePointerClick size={16} /> : type === "unsubscribe" ? <UserMinus size={16} /> : <Mail size={16} />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {eventName(type || "dlr")}
                        {status ? <span className="cb-muted font-medium"> · {status}</span> : null}
                      </p>
                      <p className="cb-muted truncate text-xs">
                        {String(payload.subject || "No subject")} · to {String(payload.to_email || "unknown recipient")}
                      </p>
                      {payload.status_desc ? <p className="cb-faint text-xs">{String(payload.status_desc)}</p> : null}
                      {payload.esp_reason && String(payload.Status) !== "sent" ? (
                        <p className="cb-faint break-words text-xs">Reason: {String(payload.esp_reason).split("\n")[0]}</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="cb-muted text-xs">{formatDate(event.receivedAt)}</p>
                    <button
                      type="button"
                      className="mt-1 text-xs font-semibold underline underline-offset-2"
                      onClick={() => setExpanded(expanded === key ? "" : key)}
                    >
                      {expanded === key ? "Hide details" : "Show details"}
                    </button>
                  </div>
                </div>
                {expanded === key && (
                  <dl className="mt-3 grid gap-x-4 gap-y-1 rounded-xl bg-[var(--cb-well)] p-3 text-xs sm:grid-cols-2">
                    {[
                      ["Message ID", payload.MID ?? payload.message_id],
                      ["Customer reference", payload.CustRef ?? payload.customer_reference_id],
                      ["Sender", payload.from_email ?? payload.From_Email],
                      ["File", payload.file_name],
                      ["Batch", payload.bulk_id],
                    ]
                      .filter(([, value]) => value)
                      .map(([label, value]) => (
                        <div key={String(label)} className="flex min-w-0 gap-2">
                          <dt className="cb-muted shrink-0">{String(label)}</dt>
                          <dd className="truncate font-medium">{String(value)}</dd>
                        </div>
                      ))}
                  </dl>
                )}
              </div>
            );
          })}
          {visible.length === 0 && (
            <p className="cb-muted rounded-2xl border border-dashed border-[var(--cb-line)] px-4 py-8 text-center text-sm">
              No notifications of this type are among the latest 20.
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
}

export function ConsentPanel({
  email,
  setEmail,
  list,
  trafficType,
  busy,
  confirmUrl,
  onSingle,
  onDouble,
  onRefresh,
}: {
  email: string;
  setEmail: (value: string) => void;
  list: Row[];
  trafficType: string;
  busy: boolean;
  confirmUrl: string;
  onSingle: () => void;
  onDouble: () => void;
  onRefresh: () => void;
}) {
  const [mode, setMode] = useState<"single" | "double">("single");
  const [query, setQuery] = useState("");
  const filtered = list.filter((item) => String(item.email ?? "").toLowerCase().includes(query.trim().toLowerCase()));
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  function sourceLabel(source: unknown) {
    const value = String(source ?? "");
    if (value === "double-opt-in") return "Double opt-in confirmed";
    if (value === "client-panel") return "Added from dashboard";
    return value ? `Recorded by ${value}` : "Recorded";
  }

  return (
    <div className="grid gap-4">
      <Panel
        title="What is consent?"
        hint="Consent means a person has agreed to receive promotional emails from you. Promotional emails can be sent only to people whose consent is recorded."
      >
        <div className="cb-well flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
          <ShieldCheck size={18} />
          <span>
            Your account sends <span className="font-semibold">{trafficType === "promotional" ? "promotional" : trafficType === "semi_trans" ? "semi-transactional" : "pure transactional"}</span> email.
            {trafficType === "promotional"
              ? " Consent is required for each promotional recipient."
              : " Consent is used when promotional email is sent."}
          </span>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]">
        <Panel title="Add a person who agreed" hint="Enter the email address and choose how the agreement is recorded.">
          <label className="grid gap-1.5">
            <span className="text-[12.5px] font-semibold">Email address</span>
            <input
              className="cb-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="user@example.com"
            />
          </label>
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => setMode("single")}
              aria-pressed={mode === "single"}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left ${
                mode === "single" ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line)]"
              }`}
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-surface)]">
                <CheckCircle2 size={18} />
              </span>
              <span>
                <span className="block text-sm font-semibold">Single opt-in</span>
                <span className="cb-muted block text-xs leading-5">
                  Record consent immediately. Use this when the person has already agreed, for example on a signup form.
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMode("double")}
              aria-pressed={mode === "double"}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left ${
                mode === "double" ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line)]"
              }`}
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-surface)]">
                <Mail size={18} />
              </span>
              <span>
                <span className="block text-sm font-semibold">Double opt-in</span>
                <span className="cb-muted block text-xs leading-5">
                  Send a confirmation email. Consent is recorded after the person clicks the confirmation link.
                </span>
              </span>
            </button>
          </div>
          <Button variant="ink" disabled={busy || !valid} onClick={mode === "single" ? onSingle : onDouble}>
            {mode === "single" ? "Add consent" : "Send confirmation email"}
          </Button>
          {!valid && email.trim() && <p className="text-xs text-[var(--cb-down)]">Enter a valid email address.</p>}
          {confirmUrl && (
            <div className="rounded-2xl border border-[var(--cb-line)] p-4">
              <p className="text-sm font-semibold">Confirmation link</p>
              <p className="cb-muted mt-1 text-xs">Consent is recorded when this link is opened.</p>
              <div className="mt-2 flex items-center gap-2">
                <a className="min-w-0 flex-1 truncate font-mono text-xs underline" href={confirmUrl} target="_blank" rel="noreferrer">
                  {confirmUrl}
                </a>
                <CopyButton value={confirmUrl} />
              </div>
            </div>
          )}
        </Panel>

        <Panel
          title={`People with consent · ${list.length}`}
          hint="These addresses have agreed to receive promotional email."
          action={
            <Button onClick={onRefresh} disabled={busy}>
              <RefreshCw size={15} />
              Refresh
            </Button>
          }
        >
          <label className="cb-well flex items-center gap-2 rounded-xl px-3">
            <Search size={16} className="cb-muted" />
            <input
              className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by email"
              aria-label="Search consent list"
            />
          </label>
          {filtered.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-[var(--cb-line)]">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
                    <th className="px-4 py-2.5 font-semibold">Email</th>
                    <th className="px-4 py-2.5 font-semibold">How consent was recorded</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr key={String(item.email)} className="border-t border-[var(--cb-line)]">
                      <td className="px-4 py-3 font-semibold">
                        {String(item.email)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="cb-well inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold">
                          <Check size={12} />
                          {sourceLabel(item.source)}
                        </span>
                      </td>
                      <td className="cb-muted px-4 py-3 text-xs">{formatDate(item.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="cb-muted rounded-2xl border border-dashed border-[var(--cb-line)] px-4 py-8 text-center text-sm">
              {list.length ? "No addresses match this search." : "No consent has been recorded yet. Add an email address on the left."}
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}

export type CustomWebhook = {
  id: string;
  name: string;
  url: string;
  format: "json" | "query";
  events: string[];
  payloadTemplate: string;
};

const WEBHOOK_PRESETS: Array<{ name: string; summary: string; events: string[]; format: "json" | "query"; payloadTemplate: string }> = [
  {
    name: "Alert Sales on Click",
    summary: "When a customer opens or clicks your email → notify your CRM.",
    events: ["click", "open"],
    format: "json",
    payloadTemplate: '{\n  "event": "{{event}}",\n  "email": "{{email}}",\n  "link": "{{url}}",\n  "subject": "{{subject}}"\n}',
  },
  {
    name: "Alert Team on Failure",
    summary: "When an email fails to deliver → send a Slack or team alert.",
    events: ["dlr", "hard"],
    format: "json",
    payloadTemplate: '{\n  "text": "Email {{status}} for {{email}} (ID: {{messageId}})"\n}',
  },
  {
    name: "Update Order Status",
    summary: "When an invoice or receipt is sent → update your website.",
    events: ["dlr", "open", "click"],
    format: "json",
    payloadTemplate: '{\n  "messageId": "{{messageId}}",\n  "status": "{{status}}",\n  "recipient": "{{email}}"\n}',
  },
  {
    name: "Sync Unsubscribes",
    summary: "When someone unsubscribes → remove them from your contact list.",
    events: ["unsubscribe"],
    format: "json",
    payloadTemplate: '{\n  "action": "suppress",\n  "email": "{{email}}",\n  "reason": "unsubscribed"\n}',
  },
];

const EVENT_OPTIONS = [
  { id: "dlr", label: "Delivered" },
  { id: "hard", label: "Failed" },
  { id: "open", label: "Opened" },
  { id: "click", label: "Clicked" },
  { id: "unsubscribe", label: "Unsubscribed" },
];

function CustomWebhooksBuilder({ onUse }: { onUse: (url: string, format: "json" | "query") => void }) {
  const [hooks, setHooks] = useState<CustomWebhook[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [format, setFormat] = useState<"json" | "query">("json");
  const [events, setEvents] = useState<string[]>(["click", "open"]);
  const [payloadTemplate, setPayloadTemplate] = useState(WEBHOOK_PRESETS[0]!.payloadTemplate);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("unicorn_custom_webhooks") || "[]") as CustomWebhook[];
      if (Array.isArray(saved)) setHooks(saved);
    } catch {
      setHooks([]);
    }
  }, []);

  function saveHooks(next: CustomWebhook[]) {
    setHooks(next);
    try {
      localStorage.setItem("unicorn_custom_webhooks", JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function applyPreset(preset: (typeof WEBHOOK_PRESETS)[number]) {
    setName(preset.name);
    setEvents(preset.events);
    setFormat(preset.format);
    setPayloadTemplate(preset.payloadTemplate);
  }

  function addHook() {
    if (!name.trim() || !url.trim()) return;
    const item: CustomWebhook = {
      id: `wh_${Date.now()}`,
      name: name.trim(),
      url: url.trim(),
      format,
      events,
      payloadTemplate,
    };
    saveHooks([item, ...hooks]);
    setName("");
    setUrl("");
  }

  function toggleEvent(id: string) {
    setEvents((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  return (
    <Panel
      title="Ready-made automations (Pick a recipe)"
      hint="Choose what you want to happen automatically — no coding needed."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {WEBHOOK_PRESETS.map((preset) => {
          const selected = name === preset.name;
          return (
            <button
              key={preset.name}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`rounded-2xl border p-4 text-left transition ${
                selected
                  ? "border-[var(--cb-pill)] bg-[var(--cb-well)] shadow-sm"
                  : "border-[var(--cb-line)] bg-[var(--cb-surface)] hover:bg-[var(--cb-well)]/50"
              }`}
            >
              <p className="text-[15px] font-semibold">{preset.name}</p>
              <p className="cb-muted mt-1 text-xs leading-5">{preset.summary}</p>
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 pt-1 md:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold">1. Name this alert</span>
          <input className="cb-input h-11 text-[14.5px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Notify Sales Team" />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold">2. Where should we send it? (paste link)</span>
          <input className="cb-input h-11 text-[14.5px]" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.slack.com/..." />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-semibold">3. Send when email is:</span>
        {EVENT_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => toggleEvent(opt.id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              events.includes(opt.id)
                ? "border-[var(--cb-pill)] bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"
                : "border-[var(--cb-line)] bg-[var(--cb-surface)]"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <details className="border-t border-[var(--cb-line)] pt-2.5">
        <summary className="cb-muted cursor-pointer text-xs font-semibold hover:text-[var(--cb-text)]">
          Optional: Customize technical JSON message (for developers)
        </summary>
        <div className="mt-3 grid gap-2">
          <div className="flex flex-wrap gap-1.5">
            {["{{event}}", "{{email}}", "{{messageId}}", "{{status}}", "{{subject}}", "{{url}}"].map((tok) => (
              <button
                key={tok}
                type="button"
                onClick={() => setPayloadTemplate((cur) => `${cur}\n${tok}`)}
                className="rounded-md bg-[var(--cb-well)] px-2 py-0.5 font-mono text-[11px] font-semibold hover:opacity-80"
              >
                {tok}
              </button>
            ))}
          </div>
          <textarea
            className="cb-input min-h-[150px] font-mono text-xs leading-5"
            value={payloadTemplate}
            onChange={(e) => setPayloadTemplate(e.target.value)}
          />
        </div>
      </details>

      <div className="flex justify-end">
        <Button variant="ink" disabled={!name.trim() || !url.trim()} onClick={addHook}>
          <Check size={15} />
          Save automation
        </Button>
      </div>

      {hooks.length > 0 && (
        <div className="grid gap-2.5 border-t border-[var(--cb-line)] pt-4">
          {hooks.map((hook) => (
            <div key={hook.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--cb-line)] bg-[var(--cb-well)]/60 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[14.5px] font-semibold">{hook.name}</p>
                <p className="cb-muted truncate font-mono text-xs">{hook.url}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {hook.events.map((ev) => (
                    <span key={ev} className="rounded-full bg-[var(--cb-surface)] px-2 py-0.5 text-[10.5px] font-semibold">
                      {ev}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button onClick={() => onUse(hook.url, hook.format)}>Use active</Button>
                <Button variant="ghost" onClick={() => saveHooks(hooks.filter((h) => h.id !== hook.id))}>
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
