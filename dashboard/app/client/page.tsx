"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  BarChart3,
  Check,
  ChevronRight,
  Link2,
  LogOut,
  Mail,
  Moon,
  Send,
  ShieldCheck,
  Sun,
  Webhook,
} from "lucide-react";
import { gateway, type Json } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Count } from "@/components/ui/count";
import {
  MailDesigner,
  readDesign,
  templateLabel,
  templateSubject,
  type SavedTemplate,
} from "@/components/mail-designer";
import {
  MAX_COPIES,
  buildCampaignCsv,
  clampCopies,
  readRecipientFile,
  recipientEmail,
  recipientName,
  tableToRows,
  parseCsvText,
  type RecipientRow,
} from "@/lib/recipient-list";

type Tab =
  | "dashboard"
  | "compose"
  | "template"
  | "delivery"
  | "campaigns"
  | "tracking"
  | "webhooks"
  | "consent"
  | "analytics";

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

type Template = SavedTemplate;

const TOP_TABS: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "compose", label: "Compose" },
  { id: "template", label: "Templates" },
  { id: "delivery", label: "Delivery" },
  { id: "campaigns", label: "Campaigns" },
  { id: "analytics", label: "Analytics" },
];

const TITLES: Record<Tab, string> = {
  dashboard: "Dashboard",
  compose: "Compose",
  template: "Templates",
  delivery: "Delivery",
  campaigns: "Campaigns",
  tracking: "Tracking",
  webhooks: "Webhooks",
  consent: "Consent",
  analytics: "Analytics",
};

const EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export default function ClientDashboardPage() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [theme, setTheme] = useState<"light" | "dark">("light");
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
  const [copies, setCopies] = useState(1);
  const [composeDesign, setComposeDesign] = useState("");
  const [templateCopies, setTemplateCopies] = useState(1);
  const [campaignCopies, setCampaignCopies] = useState(1);
  const [campaignDesign, setCampaignDesign] = useState("");
  const [campaignSubject, setCampaignSubject] = useState("");
  const [campaignFile, setCampaignFile] = useState("");
  const [campaignRows, setCampaignRows] = useState<RecipientRow[]>([]);
  const [campaignJsonl, setCampaignJsonl] = useState("");
  const [campaignError, setCampaignError] = useState("");
  const [pasteFormat, setPasteFormat] = useState<"csv" | "jsonl">("csv");

  const [webhookUrl, setWebhookUrl] = useState("http://127.0.0.1:3000/demo/webhook");
  const [consentEmail, setConsentEmail] = useState("");
  const [consentList, setConsentList] = useState<Record<string, unknown>[]>([]);
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);

  const resultText = useMemo(() => JSON.stringify(result, null, 2), [result]);
  const loggedIn = Boolean(token && profile);
  const initials = (profile?.name ?? "U")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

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
      const me =
        data.profile ?? ((await gateway("/panel/me", { headers: { authorization: `Bearer ${data.token}` } })).data as Profile);
      setProfile(me);
      setFromEmail(me.fromAddresses[0] ?? "");
      setReplyTo(me.replyTo[0] ?? me.fromAddresses[0] ?? "");
      setWebhookUrl(me.webhookUrl ?? "http://127.0.0.1:3000/demo/webhook");
      setResult(res.data);
      setToast(`Signed in as ${me.username}`);
      setTab("dashboard");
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

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  function fillRecipient(value: string, email: string, name: string) {
    return value
      .replaceAll("{{email}}", email)
      .replaceAll("{email}", email)
      .replaceAll("{{name}}", name)
      .replaceAll("{name}", name);
  }

  async function sendRepeated(
    times: number,
    message: (copy: number, email: string) => Record<string, unknown>,
    footer: string,
  ) {
    const recipients = recipient
      .split(/[,;\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const total = clampCopies(times);
    let accepted = 0;
    const ids: string[] = [];
    let failure = "";
    let last: Json = null;
    outer: for (const email of recipients) {
      for (let copy = 1; copy <= total; copy += 1) {
        const res = await gateway("/panel/send", {
          headers: authHeaders(),
          body: {
            version: "1.0",
            includeFooter: footer,
            requestType: "Single",
            message: message(copy, email),
          },
        });
        last = res.data;
        const data = res.data as { messageId?: string; requestStatus?: string; statusDesc?: string };
        if (data?.requestStatus === "success" && data.messageId) {
          accepted += 1;
          ids.push(data.messageId);
        } else {
          failure = data?.statusDesc ?? "Send failed";
          break outer;
        }
      }
    }
    setResult({ accepted, requested: recipients.length * total, messageIds: ids, last });
    if (ids.length) setLookupId(ids[ids.length - 1]!);
    setToast(
      failure
        ? `Sent ${accepted} of ${recipients.length * total}. ${failure}`
        : `Sent ${accepted} ${accepted === 1 ? "email" : "emails"}${ids.length === 1 ? ` · message ID ${ids[0]}` : ""}`,
    );
    await refreshMessages();
    await refreshMe();
    await refreshAnalytics();
  }

  async function sendCompose() {
    await run(async () => {
      const stamp = Date.now();
      await sendRepeated(
        copies,
        (copy, email) => ({
          custRef: copies > 1 || recipient.includes(",") ? `${custRef}-${stamp}-${copy}-${email.replace(/[^a-zA-Z0-9]/g, "")}` : custRef,
          fromEmail,
          fromName,
          replyTo,
          recipient: email,
          subject,
          text: fillRecipient(text, email, templateName),
          html: fillRecipient(html, email, templateName),
          attachments: useAttachment ? [{ name: attachName, attachmentData: btoa(attachBody) }] : undefined,
        }),
        includeFooter,
      );
      setCustRef(`client-${Date.now()}`);
    });
  }

  async function sendTemplate() {
    await run(async () => {
      const stamp = Date.now();
      const selected = templates.find((item) => item.templateId === templateId);
      const design = selected ? readDesign(selected) : null;
      await sendRepeated(
        templateCopies,
        (copy, email) => ({
          custRef: `tpl-${stamp}-${copy}-${email.split("@")[0]}`,
          fromEmail,
          fromName,
          replyTo,
          recipient: email,
          subject: subject || "Template email",
          html: "",
          text: "",
          template: { templateId, templateValues: { name: templateName, email } },
        }),
        design?.includeFooter ?? "yes",
      );
    });
  }

  function applyDesign(template: Template, target: "compose" | "template") {
    const design = readDesign(template);
    setTemplateId(template.templateId);
    if (design?.subject) setSubject(design.subject);
    else if (!design) setSubject(template.templateId);
    if (target === "compose") {
      setComposeDesign(template.templateId);
      const email = recipient.split(/[,;\s]+/)[0] || "{{email}}";
      setHtml(fillRecipient(template.html, email, templateName));
      setText(fillRecipient(template.text, email, templateName));
      if (design) setIncludeFooter(design.includeFooter);
      setTab("compose");
      setToast(`Loaded “${templateLabel(template)}” into Compose`);
    }
  }

  async function importCampaignFile(file: File) {
    setCampaignError("");
    try {
      const parsed = await readRecipientFile(file);
      setCampaignFile(file.name);
      if (parsed.format === "jsonl") {
        setCampaignJsonl(parsed.content ?? "");
        setCampaignRows([]);
      } else {
        setCampaignJsonl("");
        setCampaignRows(parsed.rows);
        if (!parsed.rows.some((row) => recipientEmail(row))) {
          setCampaignError("No email addresses were found. Add a column named email or toEmail.");
        }
      }
    } catch (error) {
      setCampaignRows([]);
      setCampaignJsonl("");
      setCampaignError(error instanceof Error ? error.message : "Could not read the file");
    }
  }

  function loadPastedList() {
    setCampaignError("");
    setCampaignFile("Pasted list");
    if (pasteFormat === "jsonl") {
      setCampaignJsonl(batchCsv);
      setCampaignRows([]);
      return;
    }
    const rows = tableToRows(parseCsvText(batchCsv));
    setCampaignJsonl("");
    setCampaignRows(rows);
    if (!rows.some((row) => recipientEmail(row))) setCampaignError("No email addresses were found in the pasted list.");
  }

  async function sendCampaign() {
    await run(async () => {
      let content = campaignJsonl;
      let format: "csv" | "jsonl" = "jsonl";
      let filename = campaignFile || "campaign.jsonl";
      let expected = 0;
      if (!campaignJsonl) {
        const design = templates.find((item) => item.templateId === campaignDesign);
        const designMeta = design ? readDesign(design) : null;
        const built = buildCampaignCsv(campaignRows, {
          copies: campaignCopies,
          subject: campaignSubject || (design ? templateSubject(design) : subject),
          html: design ? "" : html,
          text: design ? "" : text,
          templateId: design?.templateId ?? "",
          fromName,
          includeFooter: designMeta?.includeFooter ?? includeFooter,
        });
        content = built.content;
        expected = built.count;
        filename = `${filename.replace(/\.[^.]+$/, "")}.jsonl`;
      }
      if (!content.trim()) throw new Error("Import an Excel or CSV list first.");
      const res = await gateway("/panel/batches", {
        headers: authHeaders(),
        body: { filename, format, content },
      });
      setResult(res.data);
      if (res.status !== 200) {
        setToast((res.data as { error?: string })?.error ?? "Campaign upload failed");
        return;
      }
      const batch = (res.data as { batch?: { accepted_rows?: number; failed_rows?: number; last_error?: string } })?.batch;
      const accepted = batch?.accepted_rows ?? expected;
      setToast(
        batch?.failed_rows
          ? `Campaign: ${accepted} accepted, ${batch.failed_rows} failed${batch.last_error ? ` · ${batch.last_error}` : ""}`
          : `Campaign sent ${accepted} ${accepted === 1 ? "email" : "emails"}`,
      );
      await refreshBatches();
      await refreshMessages();
      await refreshMe();
    });
  }

  const num = (key: string) => Number(analytics?.[key] ?? 0);
  const sent = num("sent");
  const delivered = num("messages") ? Math.round((num("deliveryRate") / 100) * num("messages")) : sent;
  const weekSeries = useMemo(() => dayCounts(messages, 8), [messages]);
  const last3 = weekSeries.slice(-3);
  const mid = Math.max(1, Math.floor(messages.length / 2));
  const newer = messages.slice(0, mid);
  const older = messages.slice(mid);
  const sentDelta = older.length ? change(newer.length, older.length) : undefined;
  const msgDelta = older.length ? change(newer.length, older.length) : undefined;
  const deliveryDelta = older.length ? change(rate(newer, "sent"), rate(older, "sent")) : undefined;
  const eqValues = [
    num("accepted"),
    num("sent"),
    num("soft"),
    num("hard"),
    num("opens"),
    num("clicks"),
    Math.max(1, num("messages") - num("sent")),
    num("unsubscribes") + 1,
    Math.max(1, delivered),
    Math.max(1, num("sent")),
  ].map((v) => v / Math.max(1, num("messages")));
  const perfScore = Math.round(
    Math.min(100, num("deliveryRate") * 0.55 + num("openRate") * 0.35 + Math.min(num("clickRate"), 20) * 0.5),
  );

  if (!loggedIn) {
    return (
      <div className="cb relative isolate min-h-screen overflow-hidden" data-theme={theme} data-palette="mono">
        <div className="cb-mesh pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-10">
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EXPO }}>
            <p className="cb-muted text-sm">Client portal</p>
            <h1 className="mt-1 text-[34px] font-semibold tracking-[-0.03em]">Sign in to send mail</h1>
            <p className="cb-muted mt-2 text-sm">Use your gateway username and password. No Postman needed.</p>
            <section className="cb-pane mt-6 grid gap-3 p-5">
              <Field label="Username">
                <input className="cb-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
              </Field>
              <Field label="Password">
                <input
                  className="cb-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </Field>
              <Button variant="ink" className="w-full" disabled={busy} onClick={() => void login()}>
                {busy ? "Signing in..." : "Open client dashboard"}
              </Button>
            </section>
            <p className="cb-faint mt-4 text-center text-sm">
              Demo account: <code>demo</code> / <code>demo-pass</code>
            </p>
            <p className="mt-2 text-center text-sm">
              <Link className="font-semibold underline decoration-[var(--cb-line-2)] underline-offset-4" href="/">
                Admin test console
              </Link>
            </p>
            {toast && <p className="mt-3 text-center text-sm text-[var(--cb-down)]">{toast}</p>}
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="cb relative isolate min-h-screen overflow-x-clip lg:h-[100dvh] lg:overflow-hidden" data-theme={theme} data-palette="mono">
      <div className="cb-mesh pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>

      <div className="relative mx-auto flex min-h-screen w-full max-w-[100rem] flex-col lg:h-full">
        <div className="fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex justify-center lg:absolute lg:inset-x-auto lg:bottom-0 lg:left-5 lg:top-0 lg:items-center">
          <nav
            aria-label="Workspace tools"
            className="relative flex gap-1 rounded-full bg-[var(--cb-dock)] p-1.5 text-[var(--cb-on-dock)] shadow-[0_20px_40px_-18px_rgba(10,20,30,.5)] lg:flex-col lg:p-2"
          >
            <DockBtn label="Compose" current={tab === "compose"} onClick={() => setTab("compose")}>
              <Send size={18} />
            </DockBtn>
            <DockBtn label="Tracking" current={tab === "tracking"} onClick={() => setTab("tracking")}>
              <Link2 size={18} />
            </DockBtn>
            <DockBtn label="Webhooks" current={tab === "webhooks"} onClick={() => setTab("webhooks")}>
              <Webhook size={18} />
            </DockBtn>
            <DockBtn label="Consent" current={tab === "consent"} onClick={() => setTab("consent")}>
              <ShieldCheck size={18} />
            </DockBtn>
            <span className="mx-1 my-2.5 w-px bg-white/15 lg:mx-2.5 lg:my-1 lg:h-px lg:w-auto" aria-hidden="true" />
            <DockBtn label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </DockBtn>
            <DockBtn
              label="Sign out"
              onClick={() => {
                setToken("");
                setProfile(null);
                setResult(null);
              }}
            >
              <LogOut size={18} />
            </DockBtn>
          </nav>
        </div>

        <motion.header
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 px-4 pb-3 pt-4 sm:px-6 lg:grid-cols-[auto_1fr_auto] lg:gap-5 lg:pb-5 lg:pl-[104px] lg:pr-7 lg:pt-[22px]"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: EXPO }}
        >
          <button type="button" onClick={() => setTab("dashboard")} className="inline-flex min-w-0 items-center gap-2.5 rounded-[14px] text-left">
            <span className="grid h-10 w-10 flex-none place-items-center rounded-[13px] bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">
              <Mail size={18} />
            </span>
            <span className="grid min-w-0 leading-[1.2]">
              <b className="truncate text-[17px] font-bold tracking-[-0.02em]">{profile.name}</b>
              <small className="cb-muted whitespace-nowrap text-xs">@{profile.username} · {profile.trafficType}</small>
            </span>
          </button>
          <div className="hidden min-w-0 max-w-full justify-self-center overflow-x-auto lg:block">
            <nav aria-label="Primary" className="flex w-max rounded-full bg-[var(--cb-glass)] p-1 shadow-[inset_0_0_0_1px_var(--cb-rim)]">
              {TOP_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={tab === item.id ? "page" : undefined}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "rounded-full px-4 py-2.5 text-[13.5px] font-semibold transition-colors",
                    tab === item.id ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "hover:bg-[var(--cb-well)]",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2.5 justify-self-end">
            <div className="cb-well hidden items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-semibold sm:flex">
              {profile.credits} credits
            </div>
            <span className="cb-av grid h-11 w-11 text-sm" title={profile.name}>
              {initials}
            </span>
          </div>
        </motion.header>

        <main className="cb-scroll min-w-0 flex-1 px-4 pb-[160px] sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:pl-[104px] lg:pr-7 lg:pb-10">
          <div className="mb-5 flex min-h-12 flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-semibold tracking-[-0.025em] lg:text-[clamp(28px,2.4vw,38px)]">{TITLES[tab]}</h1>
            <div className="ml-auto inline-flex h-[34px] items-center gap-2 rounded-full bg-[var(--cb-mint)] px-3 text-[13.5px] font-semibold text-[#121212] shadow-[inset_0_0_0_1px_var(--cb-line)] [.cb[data-theme=dark]_&]:text-[var(--cb-text)] [.cb[data-theme=dark]_&]:shadow-none">
              <span className="h-[7px] w-[7px] rounded-full bg-current" />
              {busy ? "Working" : "Ready to send"}
            </div>
          </div>

          <div className="mb-4 flex gap-2 overflow-x-auto lg:hidden">
            {[...TOP_TABS, { id: "tracking" as const, label: "Tracking" }, { id: "webhooks" as const, label: "Webhooks" }, { id: "consent" as const, label: "Consent" }].map(
              (item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn("cb-btn", tab === item.id && "cb-btn-ink")}
                >
                  {item.label}
                </button>
              ),
            )}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.35, ease: EXPO }}
              className="grid gap-4"
            >
              {tab === "dashboard" && (
                <>
                  <section aria-label="Key figures" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                    <Kpi tone="sky" label="Credits" value={profile.credits} delta={sentDelta} more="Send an email" onMore={() => setTab("compose")}>
                      <MiniBars values={last3} />
                    </Kpi>
                    <Kpi tone="mint" label="Messages" value={num("messages")} delta={msgDelta} more="See delivery" onMore={() => setTab("delivery")}>
                      <Spark values={weekSeries} />
                    </Kpi>
                    <Kpi tone="lemon" label="Delivery rate" value={num("deliveryRate")} format={(n) => `${n.toFixed(1)}%`} delta={deliveryDelta} more="See analytics" onMore={() => setTab("analytics")}>
                      <MiniRing share={Math.min(1, num("deliveryRate") / 100)} />
                    </Kpi>
                    <Kpi tone="coral" label="Open rate" value={num("openRate")} format={(n) => `${n.toFixed(1)}%`} more="See tracking" onMore={() => setTab("tracking")}>
                      <Equaliser values={eqValues} />
                    </Kpi>
                  </section>
                  <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
                    <section className="cb-pane overflow-hidden p-5" aria-label="Send volume">
                      <header className="mb-3.5 flex min-h-8 items-center justify-between gap-3">
                        <h2 className="text-[15px] font-semibold">Send volume</h2>
                        <span className="cb-faint text-[12.5px]">Last 8 days</span>
                      </header>
                      <VolumeChart values={weekSeries} />
                    </section>
                    <section className="cb-ocean grid content-start gap-3 p-5" aria-label="Sending performance">
                      <h2 className="text-[15px] font-semibold">Sending performance</h2>
                      <PerformanceGauge score={perfScore} />
                      <p className="cb-muted text-[12.5px]">
                        Reporting {profile.reporting} · {profile.accountType}. From {profile.fromAddresses[0] ?? "—"}.
                      </p>
                      <p className="text-[22px] font-semibold tracking-[-0.03em]">
                        <Count value={delivered} /> delivered
                      </p>
                      <button type="button" onClick={() => setTab("compose")} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold underline underline-offset-4">
                        Compose a message <ChevronRight size={14} />
                      </button>
                    </section>
                  </div>
                  <section className="cb-pane overflow-hidden" aria-label="Recent messages">
                    <header className="flex items-center justify-between px-5 py-4">
                      <h2 className="text-[15px] font-semibold">Recent messages</h2>
                      <button type="button" className="cb-btn" onClick={() => void run(refreshMessages)}>
                        Refresh
                      </button>
                    </header>
                    <MessageTable
                      messages={messages}
                      onPick={(id) => {
                        setLookupId(id);
                        setTab("delivery");
                      }}
                    />
                  </section>
                </>
              )}

              {tab === "compose" && (
                <Pane title="Compose email">
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="From">
                      <select className="cb-input" value={fromEmail} onChange={(e) => setFromEmail(e.target.value)}>
                        {profile.fromAddresses.map((email) => (
                          <option key={email} value={email}>
                            {email}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Reply-To">
                      <select className="cb-input" value={replyTo} onChange={(e) => setReplyTo(e.target.value)}>
                        {profile.replyTo.map((email) => (
                          <option key={email} value={email}>
                            {email}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="From name">
                      <input className="cb-input" value={fromName} onChange={(e) => setFromName(e.target.value)} />
                    </Field>
                    <Field label="Recipient. Separate several addresses with commas.">
                      <input className="cb-input" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="customer@example.com" />
                    </Field>
                    <Field label="Saved design">
                      <select
                        className="cb-input"
                        value={composeDesign}
                        onChange={(e) => {
                          const selected = templates.find((item) => item.templateId === e.target.value);
                          if (selected) applyDesign(selected, "compose");
                          else setComposeDesign("");
                        }}
                      >
                        <option value="">Write your own message</option>
                        {templates.map((item) => (
                          <option key={item.templateId} value={item.templateId}>
                            {templateLabel(item)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Subject">
                      <input className="cb-input" value={subject} onChange={(e) => setSubject(e.target.value)} />
                    </Field>
                    <Field label={`Send the same email this many times (1–${MAX_COPIES})`}>
                      <input
                        className="cb-input"
                        type="number"
                        min={1}
                        max={MAX_COPIES}
                        value={copies}
                        onChange={(e) => setCopies(clampCopies(e.target.value))}
                      />
                    </Field>
                    <Field label="Customer ref">
                      <input className="cb-input" value={custRef} onChange={(e) => setCustRef(e.target.value)} />
                    </Field>
                    <Field label="Include footer">
                      <select className="cb-input" value={includeFooter} onChange={(e) => setIncludeFooter(e.target.value)}>
                        <option value="yes">yes</option>
                        <option value="no">no</option>
                      </select>
                    </Field>
                  </div>
                  <div className="mt-3 grid gap-3">
                    <Field label="Text body">
                      <textarea className="cb-input min-h-24" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
                    </Field>
                    <Field label="HTML body">
                      <textarea className="cb-input min-h-24" rows={3} value={html} onChange={(e) => setHtml(e.target.value)} />
                    </Field>
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={useAttachment} onChange={(e) => setUseAttachment(e.target.checked)} />
                    Attach a small text file
                  </label>
                  {useAttachment && (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <Field label="Attachment name">
                        <input className="cb-input" value={attachName} onChange={(e) => setAttachName(e.target.value)} />
                      </Field>
                      <Field label="Attachment text">
                        <input className="cb-input" value={attachBody} onChange={(e) => setAttachBody(e.target.value)} />
                      </Field>
                    </div>
                  )}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button variant="ink" disabled={busy || !recipient} onClick={() => void sendCompose()}>
                      {busy ? "Sending..." : clampCopies(copies) > 1 ? `Send ${clampCopies(copies)} times` : "Send email"}
                    </Button>
                    <Button onClick={() => setTab("template")}>Create or edit designs</Button>
                    <Button onClick={() => setTab("campaigns")}>Import an Excel list</Button>
                  </div>
                  {html.trim().startsWith("<") || html.includes("<table") ? (
                    <div className="mt-4">
                      <p className="mb-2 text-sm font-semibold">Preview</p>
                      <iframe
                        title="Compose preview"
                        sandbox=""
                        srcDoc={fillRecipient(html, recipient.split(/[,;\s]+/)[0] || "customer@example.com", templateName)}
                        className="h-[520px] w-full rounded-2xl border border-[var(--cb-line)] bg-white"
                      />
                    </div>
                  ) : null}
                </Pane>
              )}

              {tab === "template" && (
                <>
                <MailDesigner
                  token={token}
                  templates={templates}
                  onSaved={async () => {
                    const res = await gateway("/panel/templates", { headers: authHeaders() });
                    setTemplates(((res.data as { templates?: Template[] })?.templates ?? []) as Template[]);
                  }}
                  onUse={(template) => applyDesign(template, "compose")}
                  notify={setToast}
                />
                <Pane title="Send a saved design">
                  <Button className="mb-3" onClick={() => void run(refreshTemplates)}>
                    Refresh templates
                  </Button>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Template">
                      <select
                        className="cb-input"
                        value={templateId}
                        onChange={(e) => {
                          setTemplateId(e.target.value);
                          const selected = templates.find((item) => item.templateId === e.target.value);
                          if (selected && readDesign(selected)) setSubject(templateSubject(selected));
                        }}
                      >
                        {templates.map((item) => (
                          <option key={item.templateId} value={item.templateId}>
                            {templateLabel(item)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Placeholder name">
                      <input className="cb-input" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
                    </Field>
                    <Field label="Recipient. Separate several addresses with commas.">
                      <input className="cb-input" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
                    </Field>
                    <Field label="Subject">
                      <input className="cb-input" value={subject} onChange={(e) => setSubject(e.target.value)} />
                    </Field>
                    <Field label={`Send the same email this many times (1–${MAX_COPIES})`}>
                      <input
                        className="cb-input"
                        type="number"
                        min={1}
                        max={MAX_COPIES}
                        value={templateCopies}
                        onChange={(e) => setTemplateCopies(clampCopies(e.target.value))}
                      />
                    </Field>
                  </div>
                  {templates.find((item) => item.templateId === templateId) && (
                    <iframe
                      title="Selected design preview"
                      sandbox=""
                      srcDoc={(
                        templates.find((item) => item.templateId === templateId)?.html ||
                        `<pre>${templates.find((item) => item.templateId === templateId)?.text ?? ""}</pre>`
                      )
                        .replaceAll("{{name}}", templateName)
                        .replaceAll("{{email}}", recipient || "customer@example.com")}
                      className="mt-3 h-[480px] w-full rounded-2xl border border-[var(--cb-line)] bg-white"
                    />
                  )}
                  <Button variant="ink" className="mt-4" disabled={busy || !templateId || !recipient} onClick={() => void sendTemplate()}>
                    {clampCopies(templateCopies) > 1 ? `Send design ${clampCopies(templateCopies)} times` : "Send template email"}
                  </Button>
                </Pane>
                </>
              )}

              {tab === "delivery" && (
                <>
                  <Pane title="Check delivery">
                    <div className="flex flex-wrap gap-2">
                      <input className="cb-input min-w-72 flex-1" value={lookupId} onChange={(e) => setLookupId(e.target.value)} placeholder="messageId" />
                      <Button
                        variant="ink"
                        onClick={() =>
                          void run(async () => {
                            const res = await gateway("/panel/dlr", { headers: authHeaders(), body: { messageId: lookupId } });
                            setResult(res.data);
                            setToast((res.data as { deliveryStatus?: string })?.deliveryStatus ?? "Loaded");
                          })
                        }
                      >
                        Get DLR
                      </Button>
                      <Button
                        onClick={() =>
                          void run(async () => {
                            const res = await gateway(`/panel/messages/${lookupId}`, { headers: authHeaders() });
                            setMessageDetail((res.data ?? null) as Record<string, unknown> | null);
                            setResult(res.data);
                          })
                        }
                      >
                        Full detail
                      </Button>
                      <Button variant="ghost" onClick={() => void run(refreshMessages)}>
                        Refresh list
                      </Button>
                    </div>
                  </Pane>
                  <Pane title="Recent messages">
                    <MessageTable messages={messages} onPick={setLookupId} />
                  </Pane>
                  {messageDetail && (
                    <Pane title="Message detail">
                      <pre className="cb-result">{JSON.stringify(messageDetail, null, 2)}</pre>
                    </Pane>
                  )}
                </>
              )}

              {tab === "campaigns" && (
                <>
                  <Pane title="Import an Excel recipient list">
                    <p className="cb-muted mb-3 text-sm">
                      Upload an Excel (.xlsx) or CSV file. Use a column named <code>email</code> or <code>toEmail</code>. Optional columns:{" "}
                      <code>name</code>, <code>subject</code>, <code>text</code>, <code>templateId</code>, and <code>copies</code> to set how many
                      times that person receives the email.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="cb-btn cb-btn-ink cursor-pointer">
                        Choose Excel or CSV file
                        <input
                          type="file"
                          accept=".xlsx,.csv,.jsonl,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void importCampaignFile(file);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <a
                        className="text-sm font-semibold underline underline-offset-4"
                        href={`data:text/csv;charset=utf-8,${encodeURIComponent("email,name,copies\nuser1@example.com,Alex,1\nuser2@example.com,Sam,2\n")}`}
                        download="recipient-list-sample.csv"
                      >
                        Download sample list
                      </a>
                      {campaignFile && <span className="cb-muted text-sm">Loaded: {campaignFile}</span>}
                    </div>
                    {campaignError && <p className="mt-3 text-sm text-[var(--cb-down)]">{campaignError}</p>}

                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                      <Field label="Email design for this list">
                        <select
                          className="cb-input"
                          value={campaignDesign}
                          onChange={(e) => {
                            setCampaignDesign(e.target.value);
                            const selected = templates.find((item) => item.templateId === e.target.value);
                            if (selected) setCampaignSubject(templateSubject(selected));
                          }}
                        >
                          <option value="">Use the message from Compose</option>
                          {templates.map((item) => (
                            <option key={item.templateId} value={item.templateId}>
                              {templateLabel(item)}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Subject">
                        <input
                          className="cb-input"
                          value={campaignSubject}
                          onChange={(e) => setCampaignSubject(e.target.value)}
                          placeholder={subject}
                        />
                      </Field>
                      <Field label={`Send to each recipient this many times (1–${MAX_COPIES})`}>
                        <input
                          className="cb-input"
                          type="number"
                          min={1}
                          max={MAX_COPIES}
                          value={campaignCopies}
                          onChange={(e) => setCampaignCopies(clampCopies(e.target.value))}
                        />
                      </Field>
                    </div>

                    {campaignRows.length > 0 && (
                      <div className="cb-scroll mt-4 max-h-72 overflow-auto rounded-2xl border border-[var(--cb-line)]">
                        <table className="w-full border-collapse text-[13.5px]">
                          <thead>
                            <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
                              <th className="px-4 py-2 font-semibold">#</th>
                              <th className="px-4 py-2 font-semibold">Email</th>
                              <th className="px-4 py-2 font-semibold">Name</th>
                            </tr>
                          </thead>
                          <tbody>
                            {campaignRows.slice(0, 200).map((row, index) => (
                              <tr key={index} className="border-t border-[var(--cb-line)]">
                                <td className="cb-muted px-4 py-2">{index + 1}</td>
                                <td className="px-4 py-2 font-semibold">{recipientEmail(row) || "—"}</td>
                                <td className="cb-muted px-4 py-2">{recipientName(row)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {campaignRows.length > 0 && (
                      <p className="cb-muted mt-2 text-sm">
                        {campaignRows.filter((row) => recipientEmail(row)).length} recipients
                        {campaignRows.length > 200 ? `, showing the first 200` : ""}. Each receives the email {clampCopies(campaignCopies)}{" "}
                        {clampCopies(campaignCopies) === 1 ? "time" : "times"}, unless the row has its own copies value.
                      </p>
                    )}

                    <details className="mt-4">
                      <summary className="cursor-pointer text-sm font-semibold">Or paste a CSV / JSONL list</summary>
                      <div className="mt-3 grid gap-3">
                        <Field label="Pasted format">
                          <select className="cb-input" value={pasteFormat} onChange={(e) => setPasteFormat(e.target.value === "jsonl" ? "jsonl" : "csv")}>
                            <option value="csv">CSV</option>
                            <option value="jsonl">JSONL</option>
                          </select>
                        </Field>
                        <Field label="CSV / JSONL content">
                          <textarea className="cb-input min-h-40" rows={8} value={batchCsv} onChange={(e) => setBatchCsv(e.target.value)} />
                        </Field>
                        <Button className="justify-self-start" onClick={loadPastedList}>
                          Load pasted list
                        </Button>
                      </div>
                    </details>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        variant="ink"
                        disabled={busy || (!campaignJsonl && !campaignRows.some((row) => recipientEmail(row)))}
                        onClick={() => void sendCampaign()}
                      >
                        {busy ? "Sending..." : "Send to imported list"}
                      </Button>
                      <Button onClick={() => void run(refreshBatches)}>Refresh batches</Button>
                      <Button variant="ghost" onClick={() => setTab("template")}>
                        Create a design
                      </Button>
                    </div>
                  </Pane>
                  <Pane title="Your batches">
                    <div className="space-y-2">
                      {batches.map((batch) => (
                        <pre key={String(batch.id)} className="cb-result">
                          {JSON.stringify(batch, null, 2)}
                        </pre>
                      ))}
                      {batches.length === 0 && <p className="cb-muted text-sm">No batches yet.</p>}
                    </div>
                  </Pane>
                </>
              )}

              {tab === "tracking" && (
                <Pane title="Tracking links">
                  <p className="cb-muted mb-3 text-sm">Load a message to see open, click, and unsubscribe URLs.</p>
                  <div className="flex flex-wrap gap-2">
                    <input className="cb-input min-w-72 flex-1" value={lookupId} onChange={(e) => setLookupId(e.target.value)} placeholder="messageId" />
                    <Button
                      variant="ink"
                      onClick={() =>
                        void run(async () => {
                          const res = await gateway(`/panel/messages/${lookupId}`, { headers: authHeaders() });
                          setMessageDetail((res.data ?? null) as Record<string, unknown> | null);
                          setResult(res.data);
                        })
                      }
                    >
                      Load tracking
                    </Button>
                  </div>
                  <div className="mt-4 space-y-2">
                    {(((messageDetail?.tracking as Record<string, unknown>[]) ?? []) as Record<string, unknown>[]).map((item) => (
                      <div key={String(item.token)} className="cb-well rounded-2xl p-3 text-sm">
                        <div className="font-semibold">
                          {String(item.kind)} · {String(item.to_email)}
                        </div>
                        <a className="break-all font-semibold underline" href={String(item.url)} target="_blank" rel="noreferrer">
                          {String(item.url)}
                        </a>
                      </div>
                    ))}
                  </div>
                </Pane>
              )}

              {tab === "webhooks" && (
                <Pane title="Delivery webhook">
                  <p className="cb-muted mb-3 text-sm">When reporting is webhook, DLR and engagement events POST here.</p>
                  <Field label="Webhook URL">
                    <input className="cb-input" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
                  </Field>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="ink"
                      onClick={() =>
                        void run(async () => {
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
                    </Button>
                    <Button
                      onClick={() =>
                        void run(async () => {
                          const res = await gateway("/demo/webhook");
                          setResult(res.data);
                        })
                      }
                    >
                      View demo events
                    </Button>
                  </div>
                </Pane>
              )}

              {tab === "consent" && (
                <Pane title="Promotional consent">
                  <p className="cb-muted mb-3 text-sm">Required when your traffic type is promotional.</p>
                  <Field label="Email">
                    <input className="cb-input" value={consentEmail} onChange={(e) => setConsentEmail(e.target.value)} placeholder="user@example.com" />
                  </Field>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="ink"
                      onClick={() =>
                        void run(async () => {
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
                    </Button>
                    <Button
                      onClick={() =>
                        void run(async () => {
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
                    </Button>
                    <Button variant="ghost" onClick={() => void run(refreshConsent)}>
                      Refresh list
                    </Button>
                  </div>
                  <div className="mt-4 space-y-2">
                    {consentList.map((item) => (
                      <pre key={String(item.email)} className="cb-result">
                        {JSON.stringify(item, null, 2)}
                      </pre>
                    ))}
                  </div>
                </Pane>
              )}

              {tab === "analytics" && (
                <Pane title="Analytics">
                  <Button variant="ink" onClick={() => void run(refreshAnalytics)}>
                    <BarChart3 size={16} /> Refresh analytics
                  </Button>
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
                        <div key={String(label)} className="cb-well rounded-[18px] p-3">
                          <div className="cb-muted text-xs font-semibold">{String(label)}</div>
                          <div className="mt-1 text-lg font-semibold">{String(value ?? 0)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </Pane>
              )}

              <Pane title="Last response">
                <pre className="cb-result">{busy ? "Working..." : resultText}</pre>
              </Pane>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <div className="pointer-events-none fixed inset-x-3 bottom-[92px] z-[90] grid justify-items-center lg:bottom-[18px]" role="status" aria-live="polite">
        <AnimatePresence>
          {toast && (
            <motion.div
              className="pointer-events-auto flex max-w-[min(400px,calc(100vw-36px))] items-center gap-2.5 rounded-full bg-[var(--cb-pill)] py-2.5 pl-2.5 pr-4 text-[13.5px] font-semibold text-[var(--cb-on-pill)] shadow-[var(--cb-shadow-pop)]"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
            >
              <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-[var(--cb-mint)] text-[#14202a]">
                <Check size={14} strokeWidth={2.4} />
              </span>
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function DockBtn({
  label,
  current,
  onClick,
  children,
}: {
  label: string;
  current?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="cb-dock-btn" aria-label={label} aria-current={current ? "page" : undefined} onClick={onClick}>
      {children}
      <span className="cb-tipr">{label}</span>
    </button>
  );
}

function Kpi({
  tone,
  label,
  value,
  format,
  delta,
  more,
  onMore,
  children,
}: {
  tone: "sky" | "mint" | "lemon" | "coral";
  label: string;
  value: number;
  format?: (n: number) => string;
  delta?: number;
  more: string;
  onMore: () => void;
  children: ReactNode;
}) {
  return (
    <motion.article
      className={`cb-tile cb-${tone} grid min-w-0 gap-3 px-5 pb-4 pt-[18px] max-sm:gap-2 max-sm:p-3.5`}
      whileHover={{ y: -3, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } }}
    >
      <h2 className="cb-muted text-[12.5px] font-semibold">{label}</h2>
      <div className="flex items-end justify-between gap-3">
        <div className="grid min-w-0 gap-2">
          <p className="whitespace-nowrap text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] max-sm:text-[22px]">
            <Count value={value} format={format} />
          </p>
          {delta !== undefined && (
            <p className="cb-faint flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <Delta v={delta} />
              <span className="max-sm:hidden">vs earlier</span>
            </p>
          )}
        </div>
        <div className="flex h-11 w-[84px] flex-none items-end justify-end max-sm:hidden" aria-hidden="true">
          {children}
        </div>
      </div>
      <button
        type="button"
        onClick={onMore}
        className="cb-muted inline-flex w-full items-center gap-1.5 border-t border-dashed border-[var(--cb-line-2)] pt-2.5 text-left text-[12.5px] font-semibold underline underline-offset-[3px]"
      >
        {more}
      </button>
    </motion.article>
  );
}

function Delta({ v }: { v: number }) {
  const down = v < 0;
  return (
    <span className={`cb-delta ${down ? "is-down" : ""}`}>
      <ArrowUp size={12} strokeWidth={2.4} aria-hidden="true" />
      {Math.abs(v * 100).toFixed(1)}%
    </span>
  );
}

function MiniBars({ values }: { values: number[] }) {
  const series = values.length ? values : [0, 0, 0];
  const max = Math.max(1, ...series);
  return (
    <span className="flex h-[42px] items-stretch gap-[5px]">
      {series.map((v, i) => (
        <span key={i} className="cb-well relative w-[13px] overflow-hidden rounded-[5px]">
          <motion.span
            className="absolute inset-x-0 bottom-0 rounded-[5px]"
            style={{ background: i === series.length - 1 ? "var(--cb-primary)" : "var(--cb-c2)" }}
            initial={{ height: 0 }}
            animate={{ height: `${Math.max(10, (v / max) * 92)}%` }}
            transition={{ duration: 0.9, ease: EXPO, delay: 0.2 + i * 0.08 }}
          />
        </span>
      ))}
    </span>
  );
}

function Spark({ values }: { values: number[] }) {
  const id = useId().replace(/:/g, "");
  const pts = values.length ? values : [0, 0];
  const lo = Math.min(...pts) * 0.9;
  const hi = Math.max(...pts, lo + 1);
  const xy = pts.map((v, i) => [4 + i * (76 / Math.max(1, pts.length - 1)), 34 - ((v - lo) / (hi - lo)) * 28] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const end = xy[xy.length - 1] ?? [80, 20];
  return (
    <svg viewBox="0 0 84 40" className="h-10 w-[84px] overflow-visible">
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--cb-c1)", stopOpacity: 0.28 }} />
          <stop offset="1" style={{ stopColor: "var(--cb-c1)", stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <motion.path d={`${line} L80 40 L4 40 Z`} fill={`url(#${id}g)`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.5 }} />
      <motion.path d={line} fill="none" stroke="var(--cb-c1)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.65, 0, 0.35, 1] }} />
      <motion.circle cx={end[0]} cy={end[1]} r={3.2} fill="var(--cb-surface)" stroke="var(--cb-c1)" strokeWidth={2.2} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.45, delay: 1 }} />
    </svg>
  );
}

function MiniRing({ share }: { share: number }) {
  const s = Math.max(0, Math.min(1, share));
  return (
    <span className="relative h-[46px] w-[46px]">
      <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
        <circle cx="22" cy="22" r="17" fill="none" strokeWidth={5} stroke="var(--cb-well)" />
        <motion.circle
          cx="22"
          cy="22"
          r="17"
          fill="none"
          strokeWidth={5}
          stroke="var(--cb-c3)"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: s }}
          transition={{ duration: 1.2, ease: [0.65, 0, 0.35, 1] }}
        />
      </svg>
      <b className="absolute inset-0 grid place-items-center text-[11px] font-semibold">
        <Count value={s * 100} format={(n) => `${Math.round(n)}%`} duration={1.2} />
      </b>
    </span>
  );
}

function Equaliser({ values }: { values: number[] }) {
  const series = values.length ? values : [0.2, 0.4, 0.3, 0.6];
  const max = Math.max(0.05, ...series);
  return (
    <span className="flex h-[42px] items-stretch gap-[3px]">
      {series.map((v, i) => (
        <span key={i} className="cb-well relative w-[5px] overflow-hidden rounded-[3px]">
          <motion.span
            className="absolute inset-x-0 bottom-0 rounded-[3px]"
            style={{ background: i === series.length - 1 ? "var(--cb-primary)" : "var(--cb-c2)" }}
            initial={{ height: 0 }}
            animate={{ height: `${Math.max(12, (v / max) * 100)}%` }}
            transition={{ duration: 0.8, ease: EXPO, delay: 0.15 + i * 0.04 }}
          />
        </span>
      ))}
    </span>
  );
}

function VolumeChart({ values }: { values: number[] }) {
  const series = values.length ? values : Array(8).fill(0);
  const max = Math.max(1, ...series);
  return (
    <div className="grid h-[180px] grid-cols-8 items-end gap-2">
      {series.map((v, i) => (
        <div key={i} className="grid h-full grid-rows-[1fr_auto] gap-1">
          <div className="relative overflow-hidden rounded-full bg-[var(--cb-well)]">
            <motion.span
              className="absolute inset-x-0 bottom-0 rounded-full"
              style={{
                background:
                  i === series.length - 1
                    ? "linear-gradient(180deg, var(--cb-c2), var(--cb-primary))"
                    : "repeating-linear-gradient(-45deg, var(--cb-hatch) 0 2px, transparent 2px 7px), var(--cb-hatch-bg)",
              }}
              initial={{ height: 0 }}
              animate={{ height: `${Math.max(8, (v / max) * 100)}%` }}
              transition={{ duration: 0.9, ease: EXPO, delay: 0.1 + i * 0.04 }}
            />
          </div>
          <span className="cb-faint text-center text-[11px]">{i === series.length - 1 ? "Today" : `${series.length - 1 - i}d`}</span>
        </div>
      ))}
    </div>
  );
}

const TICKS = 31;
const GAUGE_ARC = "M30 125 A90 90 0 0 1 210 125";
const TICK_LINES = Array.from({ length: TICKS }, (_, i) => {
  const a = Math.PI - (i / (TICKS - 1)) * Math.PI;
  const r1 = 104;
  const r2 = i % 5 === 0 ? 113 : 109;
  return { x1: 120 + r1 * Math.cos(a), y1: 125 - r1 * Math.sin(a), x2: 120 + r2 * Math.cos(a), y2: 125 - r2 * Math.sin(a) };
});

function PerformanceGauge({ score }: { score: number }) {
  const id = useId().replace(/:/g, "");
  const lit = Math.round((Math.max(0, Math.min(100, score)) / 100) * (TICKS - 1));
  return (
    <div className="relative mx-auto w-full max-w-[260px]">
      <svg viewBox="0 0 240 136" className="block h-auto w-full overflow-visible" role="img" aria-label={`Sending score ${score} of 100`}>
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: "var(--cb-c2)" }} />
            <stop offset=".55" style={{ stopColor: "var(--cb-c1)" }} />
            <stop offset="1" style={{ stopColor: "var(--cb-c4)" }} />
          </linearGradient>
        </defs>
        {TICK_LINES.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="var(--cb-primary)" strokeWidth={2} strokeLinecap="round" style={{ opacity: i <= lit ? 0.85 : 0.14 }} />
        ))}
        <path d={GAUGE_ARC} fill="none" stroke="var(--cb-well)" strokeWidth={16} strokeLinecap="round" />
        <motion.path
          d={GAUGE_ARC}
          fill="none"
          stroke={`url(#${id}g)`}
          strokeWidth={16}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: Math.max(0, Math.min(1, score / 100)) }}
          transition={{ duration: 1.4, ease: [0.65, 0, 0.35, 1] }}
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center">
        <b className="text-[34px] font-semibold leading-none tracking-[-0.035em]">
          <Count value={score} />
        </b>
        <small className="cb-faint text-xs">of 100 points</small>
      </div>
    </div>
  );
}

function dayCounts(messages: Record<string, unknown>[], days: number) {
  const counts = Array.from({ length: days }, () => 0);
  for (const row of messages) {
    const ago = daysAgo(row);
    if (ago >= 0 && ago < days) counts[days - 1 - ago] += 1;
  }
  return counts;
}

function daysAgo(row: Record<string, unknown>) {
  const t = Date.parse(String(row.created_at ?? ""));
  if (!Number.isFinite(t)) return 999;
  return Math.floor((Date.now() - t) / 86_400_000);
}

function rate(rows: Record<string, unknown>[], status: string) {
  if (!rows.length) return 0;
  return rows.filter((row) => String(row.status) === status).length / rows.length;
}


function sum(values: number[]) {
  return values.reduce((a, b) => a + b, 0);
}

function change(now: number, prev: number) {
  if (!prev && !now) return 0;
  if (!prev) return 1;
  return (now - prev) / prev;
}

function Pane({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="cb-pane p-5" aria-label={title}>
      <h2 className="mb-3 text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm">
      <span className="cb-muted text-[12.5px] font-semibold">{label}</span>
      {children}
    </label>
  );
}

function MessageTable({ messages, onPick }: { messages: Record<string, unknown>[]; onPick: (id: string) => void }) {
  if (!messages.length) {
    return <p className="cb-muted px-5 pb-6 text-sm">No messages yet. Send one from Compose.</p>;
  }
  return (
    <div className="cb-scroll overflow-x-auto">
      <table className="w-full border-collapse text-[13.5px]">
        <thead>
          <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
            <th className="px-5 py-2.5 font-semibold">Message ID</th>
            <th className="px-3.5 py-2.5 font-semibold">Ref</th>
            <th className="px-3.5 py-2.5 font-semibold">Status</th>
            <th className="px-5 py-2.5 font-semibold">Created</th>
          </tr>
        </thead>
        <tbody>
          {messages.map((row) => (
            <tr
              key={String(row.message_id)}
              tabIndex={0}
              className="cb-row cursor-pointer border-t border-[var(--cb-line)]"
              onClick={() => onPick(String(row.message_id))}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onPick(String(row.message_id));
                }
              }}
            >
              <td className="px-5 py-3 font-semibold">{String(row.message_id)}</td>
              <td className="cb-muted px-3.5 py-3">{String(row.cust_ref)}</td>
              <td className="px-3.5 py-3">{String(row.status)}</td>
              <td className="cb-muted px-5 py-3">{String(row.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
