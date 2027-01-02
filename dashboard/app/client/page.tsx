"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  BarChart3,
  Check,
  ChevronRight,
  FileText,
  Layers,
  LayoutDashboard,
  Link2,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Moon,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  ShieldCheck,
  Sun,
  Users,
  Webhook,
  X,
  Zap,
} from "lucide-react";
import { gateway, type Json } from "@/lib/api";
import { sampleCsvHref } from "@/lib/sample-csv";
import { getTrafficProfile } from "@/lib/traffic-profile";
import { ApiSnippetsCard } from "@/components/api-snippets-card";
import { AutomationsPanel } from "@/components/automations-panel";
import { BulkSendPanel } from "@/components/bulk-send-panel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Count } from "@/components/ui/count";
import { ComposePanel, plainTextFromHtml, templatePlaceholders, type MailType } from "@/components/compose-panel";
import { AnalyticsInsights, DashboardInsights, type AnalyticsData } from "@/components/analytics-insights";
import {
  MailDesigner,
  readDesign,
  previewHtml,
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
  tableToRows,
  parseCsvText,
  type RecipientRow,
} from "@/lib/recipient-list";
import {
  applyPersonalization,
  columnsAsVariables,
  findVariables,
  listColumns,
  resolveMapping,
  valuesForRow,
  type VariableMapping,
} from "@/lib/personalization";
import { PersonalizationPanel } from "@/components/personalization-panel";
import { ConsentPanel, TrackingPanel, WebhooksPanel } from "@/components/activity-panels";
import { ContactsPanel } from "@/components/contacts-panel";
import { RolesPanel } from "@/components/roles-panel";
import { RecentMessages } from "@/components/recent-messages";
import { ListQuality } from "@/components/list-quality";
import {
  CampaignOptionsPanel,
  CampaignProgress,
  defaultCampaignSettings,
  type CampaignSettings,
  type Draft,
} from "@/components/campaign-tools";
import { cleanRecipientList, isValidRecipientEmail } from "@/lib/personalization";
import { RecipientSources } from "@/components/recipient-sources";
import { detectAttachmentColumn } from "@/lib/contacts";

type Tab =
  | "dashboard"
  | "compose"
  | "bulk"
  | "template"
  | "delivery"
  | "automations"
  | "campaigns"
  | "contacts"
  | "tracking"
  | "webhooks"
  | "consent"
  | "roles"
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

const PRIMARY_NAV: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "compose", label: "Compose", icon: Send },
  { id: "bulk", label: "Bulk Send", icon: Layers },
  { id: "template", label: "Templates", icon: FileText },
  { id: "delivery", label: "Delivery", icon: PackageCheck },
  { id: "automations", label: "Automations", icon: Zap },
  { id: "campaigns", label: "Campaigns", icon: Megaphone },
  { id: "contacts", label: "Contacts", icon: Users },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
];

const TOOL_NAV: { id: Tab; label: string; icon: typeof Link2 }[] = [
  { id: "tracking", label: "Tracking", icon: Link2 },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
  { id: "consent", label: "Consent", icon: ShieldCheck },
  { id: "roles", label: "Roles & Access", icon: ShieldCheck },
];

const TITLES: Record<Tab, string> = {
  dashboard: "Dashboard",
  compose: "Compose",
  bulk: "Bulk Send",
  template: "Templates",
  delivery: "Delivery",
  automations: "Automations",
  campaigns: "Campaigns",
  contacts: "Contacts",
  tracking: "Tracking",
  webhooks: "Webhooks",
  consent: "Consent",
  roles: "Roles & Access",
  analytics: "Analytics",
};

const EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export default function ClientDashboardPage() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [username, setUsername] = useState("demo");
  const [password, setPassword] = useState("demo-pass");
  const router = useRouter();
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
  const [uploadedFiles, setUploadedFiles] = useState<{ id: string; name: string; size: number; attachmentData: string }[]>([]);
  const [uploadError, setUploadError] = useState("");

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
  const [mailType, setMailType] = useState<MailType>("text");
  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});
  const [templateGroupId, setTemplateGroupId] = useState("");
  const [templateCopies, setTemplateCopies] = useState(1);
  const [campaignCopies, setCampaignCopies] = useState(1);
  const [campaignDesign, setCampaignDesign] = useState("");
  const [campaignSubject, setCampaignSubject] = useState("");
  const [campaignFile, setCampaignFile] = useState("");
  const [campaignRows, setCampaignRows] = useState<RecipientRow[]>([]);
  const [mappingOverrides, setMappingOverrides] = useState<VariableMapping>({});
  const [customVariables, setCustomVariables] = useState<string[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [campaignInsertTarget, setCampaignInsertTarget] = useState<"subject" | "message" | "fromName">("message");
  const [recipientSource, setRecipientSource] = useState("");
  const [recipientAttachmentColumn, setRecipientAttachmentColumn] = useState("");
  const [campaignSettings, setCampaignSettings] = useState<CampaignSettings>(defaultCampaignSettings);
  const [campaignKind, setCampaignKind] = useState<"campaign" | "followup">("campaign");
  const [campaignParent, setCampaignParent] = useState("");
  const [campaignRefresh, setCampaignRefresh] = useState(0);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftName, setDraftName] = useState("");
  const [draftId, setDraftId] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [fallbacks, setFallbacks] = useState<Record<string, string>>({});
  const [removeInvalid, setRemoveInvalid] = useState(true);
  const [removeDuplicates, setRemoveDuplicates] = useState(false);
  const [contactsSection, setContactsSection] = useState<"lists" | "segments" | "files" | "suppression">("lists");
  const [pendingListSave, setPendingListSave] = useState<{ rows: RecipientRow[]; name: string } | null>(null);
  const [suppressedEmails, setSuppressedEmails] = useState<Set<string>>(new Set());
  const [excludeSuppressed, setExcludeSuppressed] = useState(true);
  const [campaignJsonl, setCampaignJsonl] = useState("");
  const [campaignError, setCampaignError] = useState("");
  const [pasteFormat, setPasteFormat] = useState<"csv" | "jsonl">("csv");

  const [webhookUrl, setWebhookUrl] = useState("http://127.0.0.1:3000/demo/webhook");
  const [webhookFormat, setWebhookFormat] = useState<"json" | "query">("json");
  const [consentConfirmUrl, setConsentConfirmUrl] = useState("");
  const [consentEmail, setConsentEmail] = useState("");
  const [consentList, setConsentList] = useState<Record<string, unknown>[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);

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

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = sessionStorage.getItem("unicorn_panel_token");
    if (!saved || token) return;
    void gateway("/panel/me", { headers: { authorization: `Bearer ${saved}` } }).then((res) => {
      if (res.status === 200 && res.data) {
        const me = res.data as Profile;
        setToken(saved);
        setProfile(me);
        setFromEmail(me.fromAddresses[0] ?? "");
        setReplyTo(me.replyTo[0] ?? me.fromAddresses[0] ?? "");
        setWebhookUrl(me.webhookUrl ?? "http://127.0.0.1:3000/demo/webhook");
        setWebhookFormat(me.webhookFormat === "query" ? "query" : "json");
      } else {
        sessionStorage.removeItem("unicorn_panel_token");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!token) return;
    void gateway("/panel/suppression", { headers: { authorization: `Bearer ${token}` } }).then((res) => {
      const rows = ((res.data as { suppression?: { email: string }[] })?.suppression ?? []) as { email: string }[];
      setSuppressedEmails(new Set(rows.map((row) => row.email.toLowerCase())));
    });
  }, [token, tab]);

  const sendableRows = cleanRecipientList(
    excludeSuppressed
      ? campaignRows.filter((row) => !suppressedEmails.has(recipientEmail(row).toLowerCase()))
      : campaignRows,
    { removeInvalid, removeDuplicates },
  ).filter((row) => isValidRecipientEmail(recipientEmail(row)) || !removeInvalid);
  const activeAttachmentColumn =
    recipientAttachmentColumn === "__none" ? "" : recipientAttachmentColumn || detectAttachmentColumn(campaignRows);

  function loadSavedRecipients(rows: RecipientRow[], name: string, label: string) {
    setCampaignRows(rows);
    setCampaignFile(name);
    setCampaignJsonl("");
    setCampaignError("");
    setMappingOverrides({});
    setPreviewIndex(0);
    setRecipientSource(label);
    setRecipientAttachmentColumn(detectAttachmentColumn(rows));
  }

  function listQualityPanel(context: "compose" | "campaign") {
    const design =
      context === "campaign"
        ? templates.find((item) => item.templateId === campaignDesign)
        : mailType === "template"
          ? templates.find((item) => item.templateId === composeDesign)
          : undefined;
    const content = design
      ? [design.html, design.text, context === "campaign" ? campaignSubject || templateSubject(design) : subject, fromName]
      : mailType === "html"
        ? [html, context === "campaign" ? campaignSubject || subject : subject, fromName]
        : [text, context === "campaign" ? campaignSubject || subject : subject, fromName];
    const insert = (snippet: string) => {
      if (design) {
        if (context === "campaign") setCampaignSubject((current) => `${current || templateSubject(design)}${snippet}`);
        else setSubject((current) => `${current}${snippet}`);
        setToast("The template content is edited on the Templates tab, so the condition was added to the subject.");
        return;
      }
      if (mailType === "html") setHtml((current) => `${current}${snippet}`);
      else setText((current) => `${current}${current ? "\n" : ""}${snippet}`);
    };
    return (
      <ListQuality
        rows={campaignRows}
        content={[...content, campaignSettings.abEnabled ? campaignSettings.subjectB : "", campaignSettings.abEnabled ? campaignSettings.contentB : ""]}
        mappingOverrides={mappingOverrides}
        fallbacks={fallbacks}
        onFallbackChange={(variable, value) => setFallbacks((current) => ({ ...current, [variable]: value }))}
        removeInvalid={removeInvalid}
        removeDuplicates={removeDuplicates}
        onRemoveInvalidChange={setRemoveInvalid}
        onRemoveDuplicatesChange={setRemoveDuplicates}
        suppressedEmails={suppressedEmails}
        onInsert={insert}
      />
    );
  }

  function campaignOptionsPanel(context: "compose" | "campaign") {
    const design = context === "campaign" ? templates.find((item) => item.templateId === campaignDesign) : undefined;
    return (
      <CampaignOptionsPanel
        settings={campaignSettings}
        onChange={setCampaignSettings}
        recipientCount={sendableRows.length}
        testEmail={testEmail}
        onTestEmailChange={setTestEmail}
        onSendTest={() => void sendTestEmail(context)}
        testBusy={testBusy}
        drafts={drafts}
        onSaveDraft={() => void saveDraft()}
        onLoadDraft={loadDraft}
        onDeleteDraft={(draft) => void deleteDraft(draft)}
        draftName={draftName}
        onDraftNameChange={setDraftName}
        subjectA={context === "campaign" ? campaignSubject || (design ? templateSubject(design) : subject) : subject}
      />
    );
  }

  function recipientSourcesPanel() {
    return (
      <RecipientSources
        token={token}
        rows={campaignRows}
        fileName={campaignFile}
        sourceLabel={recipientSource}
        attachmentColumn={recipientAttachmentColumn}
        onAttachmentColumnChange={setRecipientAttachmentColumn}
        onLoadRows={loadSavedRecipients}
        onSaveList={() => {
          setPendingListSave({
            rows: campaignRows,
            name: (campaignFile || "Uploaded list").replace(/\.[^.]+$/, ""),
          });
          setContactsSection("lists");
          setTab("contacts");
        }}
        onManage={(section) => {
          setContactsSection(section);
          setTab("contacts");
        }}
        suppressedEmails={suppressedEmails}
        excludeSuppressed={excludeSuppressed}
        onExcludeSuppressedChange={setExcludeSuppressed}
      />
    );
  }

  async function login() {
    await run(async () => {
      const res = await gateway("/panel/login", { body: { username, password } });
      if (res.status !== 200 || !(res.data as { token?: string })?.token) {
        throw new Error("Login failed. Check username and password.");
      }
      const data = res.data as { token: string; profile?: Profile };
      if (typeof window !== "undefined") sessionStorage.setItem("unicorn_panel_token", data.token);
      setToken(data.token);
      const me =
        data.profile ?? ((await gateway("/panel/me", { headers: { authorization: `Bearer ${data.token}` } })).data as Profile);
      setProfile(me);
      setFromEmail(me.fromAddresses[0] ?? "");
      setReplyTo(me.replyTo[0] ?? me.fromAddresses[0] ?? "");
      setWebhookUrl(me.webhookUrl ?? "http://127.0.0.1:3000/demo/webhook");
      setWebhookFormat(me.webhookFormat === "query" ? "query" : "json");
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
    setAnalytics((res.data ?? {}) as AnalyticsData);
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
    void refreshConsent();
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

  function composeAttachments() {
    const items = uploadedFiles.map((file) => ({ name: file.name, attachmentData: file.attachmentData }));
    return items.length ? items : undefined;
  }

  function readFileAsBase64(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? "");
        resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
      };
      reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
      reader.readAsDataURL(file);
    });
  }

  async function addLocalFiles(list: FileList | null, fromFolder = false) {
    if (!list?.length) return;
    const allowed = ["pdf", "txt", "csv", "png", "jpg", "jpeg", "doc", "docx", "xls", "xlsx", "zip"];
    const maxBytes = 2 * 1024 * 1024;
    const accepted: { id: string; name: string; size: number; attachmentData: string }[] = [];
    const problems: string[] = [];
    let skippedInFolder = 0;
    for (const file of Array.from(list)) {
      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
      if (!allowed.includes(ext)) {
        if (!fromFolder) problems.push(`${file.name}: this file type is not allowed`);
        else skippedInFolder += 1;
        continue;
      }
      if (file.size === 0) {
        problems.push(`${file.name}: the file is empty`);
        continue;
      }
      if (file.size > maxBytes) {
        problems.push(`${file.name}: larger than 2 MB`);
        continue;
      }
      try {
        accepted.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          size: file.size,
          attachmentData: await readFileAsBase64(file),
        });
      } catch {
        problems.push(`${file.name}: could not be read`);
      }
    }
    setUploadedFiles((current) => {
      const next = [...current];
      for (const file of accepted) {
        const duplicate = next.some(
          (item) => item.name === file.name && item.size === file.size && item.attachmentData === file.attachmentData,
        );
        if (duplicate) continue;
        let name = file.name;
        let copy = 2;
        while (next.some((item) => item.name === name)) {
          const dot = file.name.lastIndexOf(".");
          name = dot > 0 ? `${file.name.slice(0, dot)} (${copy})${file.name.slice(dot)}` : `${file.name} (${copy})`;
          copy += 1;
        }
        next.push({ ...file, name });
      }
      return next;
    });
    if (skippedInFolder) {
      problems.push(`${skippedInFolder} ${skippedInFolder === 1 ? "file" : "files"} in the folder skipped because the file type is not allowed`);
    }
    setUploadError(problems.join(" · "));
  }

  function personalizationContext(content: string[], subjectText: string) {
    const columns = listColumns(campaignRows);
    const columnVariables = columnsAsVariables(columns);
    const variables = [...findVariables(subjectText, fromName, ...content)];
    for (const item of columnVariables) {
      if (!variables.some((variable) => variable.toLowerCase() === item.key.toLowerCase())) variables.push(item.key);
    }
    const mapping = resolveMapping(variables, columns, mappingOverrides);
    const withFallbacks = (values: Record<string, string>) => {
      const next = { ...values };
      for (const [variable, fallback] of Object.entries(fallbacks)) {
        if (!fallback) continue;
        const key = Object.keys(next).find((item) => item.toLowerCase() === variable.toLowerCase());
        if (key === undefined) next[variable] = fallback;
        else if (!String(next[key] ?? "").trim()) next[key] = fallback;
      }
      return next;
    };
    return {
      personalize: (value: string, row: RecipientRow, html: boolean) =>
        applyPersonalization(value, valuesForRow(row, variables, mapping, columnVariables), { html, fallbacks }),
      valuesFor: (row: RecipientRow) => withFallbacks(valuesForRow(row, variables, mapping, columnVariables)),
    };
  }

  function applyAbVariants(rows: RecipientRow[]): RecipientRow[] {
    if (!campaignSettings.abEnabled || rows.length < 2) return rows;
    const shareB = (100 - campaignSettings.abSplit) / 100;
    let assignedB = 0;
    return rows.map((row, index) => {
      const shouldBeB = assignedB < Math.floor((index + 1) * shareB);
      if (shouldBeB) assignedB += 1;
      if (!shouldBeB) return { ...row, abVariant: "A" };
      const next: RecipientRow = { ...row, abVariant: "B" };
      if (campaignSettings.subjectB.trim()) next.subject = campaignSettings.subjectB;
      if (campaignSettings.contentB.trim()) {
        next.text = campaignSettings.contentB;
        next.html = `<p>${campaignSettings.contentB
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll("\n", "<br>")}</p>`;
        next.abContentOverride = "yes";
      }
      return next;
    });
  }

  function campaignRequestOptions() {
    const scheduledAt =
      campaignSettings.scheduleEnabled && campaignSettings.scheduledAt
        ? new Date(campaignSettings.scheduledAt).toISOString()
        : null;
    if (campaignSettings.scheduleEnabled && (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now())) {
      throw new Error("Choose a future date and time for the scheduled campaign.");
    }
    return {
      name: campaignSettings.name.trim() || (campaignFile || "Campaign").replace(/\.[^.]+$/, ""),
      scheduledAt,
      kind: campaignSettings.abEnabled ? "ab" : campaignKind,
      parentBatchId: campaignParent || null,
      background: true,
      ab: campaignSettings.abEnabled
        ? { enabled: true, split: campaignSettings.abSplit, subjectB: campaignSettings.subjectB }
        : undefined,
    };
  }

  async function loadDrafts() {
    const res = await gateway("/panel/drafts", { headers: authHeaders() });
    if (res.status === 200) setDrafts(((res.data as { drafts?: Draft[] }).drafts ?? []) as Draft[]);
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = sessionStorage.getItem("unicorn_panel_token");
    if (!saved || token) return;
    void gateway("/panel/me", { headers: { authorization: `Bearer ${saved}` } }).then((res) => {
      if (res.status === 200 && res.data) {
        const me = res.data as Profile;
        setToken(saved);
        setProfile(me);
        setFromEmail(me.fromAddresses[0] ?? "");
        setReplyTo(me.replyTo[0] ?? me.fromAddresses[0] ?? "");
        setWebhookUrl(me.webhookUrl ?? "http://127.0.0.1:3000/demo/webhook");
        setWebhookFormat(me.webhookFormat === "query" ? "query" : "json");
      } else {
        sessionStorage.removeItem("unicorn_panel_token");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!token) return;
    void gateway("/panel/drafts", { headers: { authorization: `Bearer ${token}` } }).then((res) => {
      if (res.status === 200) setDrafts(((res.data as { drafts?: Draft[] }).drafts ?? []) as Draft[]);
    });
  }, [token]);

  async function saveDraft() {
    const res = await gateway("/panel/drafts", {
      headers: authHeaders(),
      body: {
        id: draftId || undefined,
        name: draftName,
        content: {
          subject,
          text,
          html,
          mailType,
          fromName,
          fromEmail,
          replyTo,
          campaignSubject,
          campaignDesign,
          composeDesign,
          campaignRows,
          campaignFile,
          campaignSettings,
          fallbacks,
          mappingOverrides,
          recipientSource,
        },
      },
    });
    if (res.status !== 200) {
      setToast((res.data as { error?: string })?.error ?? "Could not save the draft");
      return;
    }
    const data = res.data as { id: string; drafts: Draft[] };
    setDraftId(data.id);
    setDrafts(data.drafts);
    setToast(`Draft “${draftName}” saved`);
  }

  function loadDraft(draft: Draft) {
    const content = draft.content as Record<string, unknown>;
    if (typeof content.subject === "string") setSubject(content.subject);
    if (typeof content.text === "string") setText(content.text);
    if (typeof content.html === "string") setHtml(content.html);
    if (content.mailType === "text" || content.mailType === "html" || content.mailType === "template") setMailType(content.mailType);
    if (typeof content.fromName === "string") setFromName(content.fromName);
    if (typeof content.campaignSubject === "string") setCampaignSubject(content.campaignSubject);
    if (typeof content.campaignDesign === "string") setCampaignDesign(content.campaignDesign);
    if (typeof content.composeDesign === "string") setComposeDesign(content.composeDesign);
    if (Array.isArray(content.campaignRows)) setCampaignRows(content.campaignRows as RecipientRow[]);
    if (typeof content.campaignFile === "string") setCampaignFile(content.campaignFile);
    if (content.campaignSettings && typeof content.campaignSettings === "object") {
      setCampaignSettings({ ...defaultCampaignSettings, ...(content.campaignSettings as CampaignSettings), scheduleEnabled: false });
    }
    if (content.fallbacks && typeof content.fallbacks === "object") setFallbacks(content.fallbacks as Record<string, string>);
    if (content.mappingOverrides && typeof content.mappingOverrides === "object") setMappingOverrides(content.mappingOverrides as VariableMapping);
    if (typeof content.recipientSource === "string") setRecipientSource(content.recipientSource);
    setCampaignJsonl("");
    setDraftId(draft.id);
    setDraftName(draft.name);
    setToast(`Opened draft “${draft.name}”`);
  }

  async function deleteDraft(draft: Draft) {
    const res = await gateway(`/panel/drafts/${draft.id}`, { method: "DELETE", headers: authHeaders() });
    if (res.status === 200) {
      setDrafts(((res.data as { drafts?: Draft[] }).drafts ?? []) as Draft[]);
      if (draftId === draft.id) setDraftId("");
    }
  }

  async function sendTestEmail(context: "compose" | "campaign") {
    const address = testEmail.trim();
    if (!isValidRecipientEmail(address)) {
      setToast("Enter a valid email address for the test");
      return;
    }
    setTestBusy(true);
    try {
      const design = context === "campaign" ? templates.find((item) => item.templateId === campaignDesign) : templates.find((item) => item.templateId === composeDesign);
      const useTemplate = context === "campaign" ? Boolean(design) : mailType === "template" && Boolean(design);
      const subjectText = context === "campaign" ? campaignSubject || (design ? templateSubject(design) : subject) : subject;
      const content =
        useTemplate && design
          ? [design.html, design.text]
          : mailType === "html"
            ? [html, plainTextFromHtml(html)]
            : [text];
      const personalization = personalizationContext(content, subjectText);
      const sample = sendableRows[0] ?? campaignRows[0] ?? { email: address };
      const fill = (value: string, asHtml = false) => personalization.personalize(value, sample, asHtml);
      const body = useTemplate && design
        ? {
            template: {
              templateId: design.templateId,
              templateValues: { ...personalization.valuesFor(sample), email: recipientEmail(sample) || address },
            },
          }
        : mailType === "html"
          ? { html: fill(html, true), text: fill(plainTextFromHtml(html)) }
          : { text: fill(text), html: "" };
      const res = await gateway("/panel/send", {
        headers: authHeaders(),
        body: {
          version: "1.0",
          includeFooter,
          requestType: "Single",
          message: {
            custRef: `test-${Date.now()}`,
            fromEmail,
            fromName: fill(fromName),
            replyTo,
            recipient: address,
            subject: `[Test] ${fill(subjectText)}`,
            attachments: composeAttachments(),
            ...body,
          },
        },
      });
      const data = res.data as { requestStatus?: string; statusDesc?: string; messageId?: string };
      setToast(
        data?.requestStatus === "success"
          ? `Test email accepted for ${address}${data.messageId ? ` · message ID ${data.messageId}` : ""}`
          : data?.statusDesc ?? "The test email could not be sent",
      );
      await refreshMessages();
    } finally {
      setTestBusy(false);
    }
  }

  function reuseCampaignContent(content: string, campaign: { id: string; name: string }, format = "jsonl") {
    const rows: RecipientRow[] = [];
    let firstSubject = "";
    let firstText = "";
    let firstHtml = "";
    let firstTemplate = "";
    const items: Record<string, unknown>[] = [];
    if (format === "csv") {
      for (const row of tableToRows(parseCsvText(content))) items.push(row);
    } else {
      for (const line of content.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          items.push(JSON.parse(line) as Record<string, unknown>);
        } catch {
          // ignore lines that are not JSON
        }
      }
    }
    for (const item of items) {
      const pickItem = (...names: string[]) => {
        const key = Object.keys(item).find((name) => names.includes(name.toLowerCase().replace(/[\s_-]+/g, "")));
        return key ? String(item[key] ?? "") : "";
      };
      const subjectValue = pickItem("subject");
      const textValue = pickItem("text", "msgplain");
      const htmlValue = pickItem("html", "msghtml");
      const templateValue = pickItem("templateid");
      if (!firstSubject && subjectValue) firstSubject = subjectValue;
      if (!firstText && textValue) firstText = textValue;
      if (!firstHtml && htmlValue) firstHtml = htmlValue;
      if (!firstTemplate && templateValue) firstTemplate = templateValue;
      const row: RecipientRow = {};
      if (format === "csv") {
        for (const [key, value] of Object.entries(item)) row[key] = String(value ?? "");
      }
      if (item.templateValues) {
        try {
          const values = JSON.parse(String(item.templateValues)) as Record<string, unknown>;
          for (const [key, value] of Object.entries(values)) {
            if (value != null && typeof value !== "object" && key !== "abVariant") row[key] = String(value);
          }
        } catch {
          // ignore unreadable values
        }
      }
      row.email = pickItem("toemail", "email", "recipient") || row.email || "";
      if (row.email) rows.push(row);
    }
    if (!rows.length) {
      setToast("This campaign's recipient list could not be read");
      return;
    }
    const unique = new Map<string, RecipientRow>();
    for (const row of rows) {
      const key = row.email!.toLowerCase();
      if (!unique.has(key)) {
        const clean = Object.fromEntries(Object.entries(row).filter(([name]) => !["text", "html", "subject", "templateid", "custref", "toemail"].includes(name.toLowerCase())));
        unique.set(key, clean);
      }
    }
    loadSavedRecipients([...unique.values()], `${campaign.name}.jsonl`, `Reused: ${campaign.name}`);
    if (firstSubject) {
      setSubject(firstSubject);
      setCampaignSubject(firstSubject);
    }
    if (firstTemplate) {
      setCampaignDesign(firstTemplate);
      setComposeDesign(firstTemplate);
      setMailType("template");
    } else if (firstHtml) {
      setHtml(firstHtml);
      setMailType("html");
    } else if (firstText) {
      setText(firstText);
      setMailType("text");
    }
    setCampaignSettings({ ...campaignSettings, name: `${campaign.name} (copy)`, scheduleEnabled: false });
    setCampaignKind("campaign");
    setCampaignParent("");
    setToast(`Loaded recipients and content from “${campaign.name}”. Review it before sending.`);
  }

  async function sendComposeList(selected: Template | undefined) {
    const content =
      mailType === "template" && selected
        ? [selected.html, selected.text]
        : mailType === "html"
          ? [html, plainTextFromHtml(html)]
          : [text];
    const personalization = personalizationContext(content, subject);
    if (!sendableRows.length) throw new Error("Every recipient in the list is on the suppression list.");
    const options = campaignRequestOptions();
    const built = buildCampaignCsv(applyAbVariants(sendableRows), {
      recipientAttachmentColumn: activeAttachmentColumn,
      copies,
      subject,
      html: mailType === "html" ? html : "",
      text: mailType === "text" ? text : mailType === "html" ? plainTextFromHtml(html) : "",
      templateId: mailType === "template" && selected ? selected.templateId : "",
      fromName,
      fromEmail,
      replyTo,
      includeFooter,
      attachments: composeAttachments(),
      ...personalization,
    });
    if (!built.count) throw new Error("The uploaded list has no email addresses.");
    const res = await gateway("/panel/batches", {
      headers: authHeaders(),
      body: {
        filename: `${(campaignFile || "compose-list").replace(/\.[^.]+$/, "")}.jsonl`,
        format: "jsonl",
        content: built.content,
        ...options,
      },
    });
    setCampaignRefresh((value) => value + 1);
    setResult(res.data);
    if (res.status !== 200) {
      setToast((res.data as { error?: string })?.error ?? "Sending to the list failed");
      return;
    }
    const batch = (res.data as { batch?: { accepted_rows?: number; failed_rows?: number; last_error?: string } })?.batch;
    const accepted = batch?.accepted_rows ?? built.count;
    const scheduledFor = (res.data as { scheduledAt?: string | null })?.scheduledAt;
    setToast(
      scheduledFor
        ? `Campaign scheduled for ${new Date(scheduledFor).toLocaleString()} with ${built.count} ${built.count === 1 ? "email" : "emails"}`
        : batch?.failed_rows
          ? `Personalized list: ${accepted} accepted, ${batch.failed_rows} failed${batch.last_error ? ` · ${batch.last_error}` : ""}`
          : `Campaign queued with ${built.count} ${built.count === 1 ? "email" : "emails"}. Follow its progress on the Campaigns page.`,
    );
    await refreshBatches();
    await refreshMessages();
    await refreshMe();
    await refreshAnalytics();
  }

  async function sendCompose() {
    await run(async () => {
      const stamp = Date.now();
      const selected = templates.find((item) => item.templateId === composeDesign);
      if (mailType === "template" && !selected) {
        setToast("Choose a template before sending");
        return;
      }
      if (campaignRows.some((row) => recipientEmail(row))) {
        await sendComposeList(selected);
        return;
      }
      await sendRepeated(
        copies,
        (copy, email) => {
          const common = {
            custRef: copies > 1 || recipient.includes(",") ? `${custRef}-${stamp}-${copy}-${email.replace(/[^a-zA-Z0-9]/g, "")}` : custRef,
            fromEmail,
            fromName,
            replyTo,
            recipient: email,
            subject,
            attachments: composeAttachments(),
          };
          const directValues = { name: templateName, email };
          if (mailType === "template" && selected) {
            const values: Record<string, string> = { name: templateName, email };
            for (const key of templatePlaceholders(selected.html, selected.text)) {
              values[key] =
                templateValues[key] ??
                (key === "email" ? email : key === "code" ? "123456" : key === "name" ? templateName : "");
            }
            if (templateValues.email !== undefined && templateValues.email !== recipient.split(/[,;\s]+/).map((item) => item.trim()).find(Boolean)) {
              values.email = templateValues.email;
            }
            return {
              ...common,
              subject: applyPersonalization(subject, values),
              fromName: applyPersonalization(fromName, values),
              html: "",
              text: "",
              template: {
                templateId: selected.templateId,
                templateValues: values,
                ...(templateGroupId.trim() ? { groupId: templateGroupId.trim() } : {}),
              },
            };
          }
          if (mailType === "text") {
            return {
              ...common,
              subject: applyPersonalization(subject, directValues),
              fromName: applyPersonalization(fromName, directValues),
              text: fillRecipient(text, email, templateName),
              html: "",
            };
          }
          return {
            ...common,
            subject: applyPersonalization(subject, directValues),
            fromName: applyPersonalization(fromName, directValues),
            html: fillRecipient(html, email, templateName),
            text: fillRecipient(plainTextFromHtml(html), email, templateName),
          };
        },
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
    if (target === "compose") {
      setMailType("template");
      setTemplateGroupId(template.groupId ?? "");
      setComposeDesign(template.templateId);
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
      setRecipientSource("");
      setRecipientAttachmentColumn("");
      setMappingOverrides({});
      setPreviewIndex(0);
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
        const campaignSubjectText = campaignSubject || (design ? templateSubject(design) : subject);
        const personalization = personalizationContext(
          design ? [design.html, design.text] : mailType === "html" ? [html, plainTextFromHtml(html)] : [text],
          campaignSubjectText,
        );
        if (!sendableRows.length) throw new Error("Every recipient in the list is on the suppression list.");
        const built = buildCampaignCsv(applyAbVariants(sendableRows), {
          recipientAttachmentColumn: activeAttachmentColumn,
          copies: campaignCopies,
          subject: campaignSubjectText,
          html: design ? "" : mailType === "html" ? html : "",
          text: design ? "" : mailType === "html" ? plainTextFromHtml(html) : text,
          templateId: design?.templateId ?? "",
          fromName,
          fromEmail,
          replyTo,
          includeFooter: designMeta?.includeFooter ?? includeFooter,
          attachments: composeAttachments(),
          ...personalization,
        });
        content = built.content;
        expected = built.count;
        filename = `${filename.replace(/\.[^.]+$/, "")}.jsonl`;
      }
      if (!content.trim()) throw new Error("Import an Excel or CSV list first.");
      const res = await gateway("/panel/batches", {
        headers: authHeaders(),
        body: { filename, format, content, ...campaignRequestOptions() },
      });
      setCampaignRefresh((value) => value + 1);
      setResult(res.data);
      if (res.status !== 200) {
        setToast((res.data as { error?: string })?.error ?? "Campaign upload failed");
        return;
      }
      const batch = (res.data as { batch?: { accepted_rows?: number; failed_rows?: number; last_error?: string } })?.batch;
      const accepted = batch?.accepted_rows ?? expected;
      const scheduledFor = (res.data as { scheduledAt?: string | null })?.scheduledAt;
      setToast(
        scheduledFor
          ? `Campaign scheduled for ${new Date(scheduledFor).toLocaleString()}`
          : batch?.failed_rows
            ? `Campaign: ${accepted} accepted, ${batch.failed_rows} failed${batch.last_error ? ` · ${batch.last_error}` : ""}`
            : "Campaign queued. Follow its progress below.",
      );
      await refreshBatches();
      await refreshMessages();
      await refreshMe();
    });
  }

  const campaignTemplate = templates.find((item) => item.templateId === campaignDesign);
  const campaignSubjectFallback = campaignTemplate ? templateSubject(campaignTemplate) : subject;
  const campaignContent =
    campaignTemplate
      ? `${campaignTemplate.html}\n${campaignTemplate.text}`
      : mailType === "html"
        ? html
        : text;
  const campaignVariables = findVariables(campaignSubject || campaignSubjectFallback, fromName, campaignContent);
  const campaignColumns = listColumns(campaignRows);
  const campaignColumnVariables = columnsAsVariables(campaignColumns);
  const campaignMappingKeys = [...campaignVariables];
  for (const item of campaignColumnVariables) {
    if (!campaignMappingKeys.some((variable) => variable.toLowerCase() === item.key.toLowerCase())) campaignMappingKeys.push(item.key);
  }
  const campaignMapping = resolveMapping(campaignMappingKeys, campaignColumns, mappingOverrides);
  const campaignPreviewRows = campaignRows.filter((row) => recipientEmail(row));
  const campaignPreviewRow = campaignPreviewRows[Math.min(previewIndex, Math.max(0, campaignPreviewRows.length - 1))];
  const campaignPreviewValues = campaignPreviewRow
    ? valuesForRow(campaignPreviewRow, campaignMappingKeys, campaignMapping, campaignColumnVariables)
    : {};

  const num = (key: string) => Number(analytics?.[key] ?? 0);
  const sent = num("sent");
  const delivered = num("messages") ? Math.round((num("deliveryRate") / 100) * num("messages")) : sent;
  const weekSeries = useMemo(
    () => (analytics?.daily?.length ? analytics.daily.slice(-8).map((point) => point.total) : dayCounts(messages, 8)),
    [messages, analytics],
  );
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

  if (!loggedIn || !profile) {
    return (
      <div className="cb relative isolate min-h-screen overflow-hidden" data-theme={theme} data-palette="mono">
        <div className="cb-mesh pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-10">
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EXPO }}>
            <div className="mb-6 inline-flex items-center rounded-2xl bg-[#0b0b0b] px-4 py-2.5 shadow-lg ring-1 ring-white/15">
              <img src="/unicorn-logo.webp" alt="Unicorn" className="h-7 w-auto object-contain" />
            </div>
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

      <div className="relative flex min-h-screen w-full lg:h-full">
        {mobileNavOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] lg:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        <aside
          aria-label="Sidebar navigation"
          className={cn(
            "cb-sidebar fixed inset-y-0 left-0 z-50 flex flex-col justify-between transition-[width,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:static lg:z-20 lg:translate-x-0",
            mobileNavOpen ? "translate-x-0" : "-translate-x-full",
            sidebarOpen ? "w-[264px]" : "w-[264px] lg:w-[78px]",
          )}
        >
          <div className={cn("flex items-center gap-2.5 border-b border-[var(--cb-line)] px-3.5 py-4", !sidebarOpen && "lg:flex-col lg:gap-3 lg:px-2")}>
            <button
              type="button"
              onClick={() => {
                setTab("dashboard");
                setMobileNavOpen(false);
              }}
              className={cn("flex min-w-0 flex-1 items-center rounded-xl text-left transition-opacity hover:opacity-85", !sidebarOpen && "lg:flex-none lg:justify-center")}
              title="Unicorn"
            >
              <span className={cn("flex flex-none items-center justify-center rounded-[13px] bg-[#0b0b0b] shadow-sm ring-1 ring-white/15", sidebarOpen ? "h-10 px-3.5" : "h-10 w-10 px-1.5")}>
                <img src="/unicorn-logo.webp" alt="Unicorn" className={cn("object-contain", sidebarOpen ? "h-5 w-auto max-w-[130px]" : "h-3.5 w-auto max-w-[30px]")} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              className="hidden h-9 w-9 flex-none place-items-center rounded-xl text-[var(--cb-muted)] transition-colors hover:bg-[var(--cb-well)] hover:text-[var(--cb-text)] lg:grid"
            >
              {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            </button>

            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close sidebar"
              className="grid h-9 w-9 flex-none place-items-center rounded-xl text-[var(--cb-muted)] transition-colors hover:bg-[var(--cb-well)] hover:text-[var(--cb-text)] lg:hidden"
            >
              <X size={18} />
            </button>
          </div>

          <div className="cb-scroll flex-1 overflow-y-auto px-3 py-4">
            <div className="grid gap-1">
              {sidebarOpen && (
                <p className="cb-faint mb-1 px-2.5 text-[11px] font-bold uppercase tracking-[0.08em]">
                  Workspace
                </p>
              )}
              {PRIMARY_NAV.filter((item) => getTrafficProfile(profile.trafficType).primaryTabs.includes(item.id)).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <SidebarBtn
                    key={item.id}
                    label={item.label}
                    active={active}
                    collapsed={!sidebarOpen}
                    onClick={() => {
                      setTab(item.id);
                      setMobileNavOpen(false);
                    }}
                  >
                    <Icon size={18} />
                  </SidebarBtn>
                );
              })}
            </div>

            <div className="my-4 h-px bg-[var(--cb-line)]" aria-hidden="true" />

            <div className="grid gap-1">
              {sidebarOpen && (
                <p className="cb-faint mb-1 px-2.5 text-[11px] font-bold uppercase tracking-[0.08em]">
                  Tools
                </p>
              )}
              {TOOL_NAV.filter((item) => getTrafficProfile(profile.trafficType).toolTabs.includes(item.id)).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <SidebarBtn
                    key={item.id}
                    label={item.label}
                    active={active}
                    collapsed={!sidebarOpen}
                    onClick={() => {
                      setTab(item.id);
                      setMobileNavOpen(false);
                    }}
                  >
                    <Icon size={18} />
                  </SidebarBtn>
                );
              })}
            </div>
          </div>

          <div className="grid gap-2 border-t border-[var(--cb-line)] p-3">
            <div
              className={cn(
                "flex items-center justify-between gap-2.5 rounded-2xl bg-[var(--cb-well)] px-3 py-2.5",
                !sidebarOpen && "lg:justify-center lg:p-2",
              )}
              title={`${profile.credits} credits`}
            >
              <div className={cn("min-w-0 flex-1 leading-tight", !sidebarOpen && "lg:hidden")}>
                <div className="text-[12.5px] font-semibold">{profile.credits} credits</div>
                <div className="cb-muted truncate text-[11px]">{getTrafficProfile(profile.trafficType).shortLabel} · {getTrafficProfile(profile.trafficType).priorityLabel}</div>
              </div>
              {!sidebarOpen && <span className="hidden text-[11px] font-semibold lg:inline">{profile.credits}</span>}
            </div>

            <div className={cn("grid gap-1", sidebarOpen ? "grid-cols-2" : "lg:grid-cols-1")}>
              <SidebarBtn
                label={theme === "dark" ? "Light" : "Dark"}
                collapsed={!sidebarOpen}
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              >
                {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              </SidebarBtn>
              <SidebarBtn
                label="Sign out"
                collapsed={!sidebarOpen}
                onClick={() => {
                  if (typeof window !== "undefined") sessionStorage.removeItem("unicorn_panel_token");
                  setToken("");
                  setProfile(null);
                  setResult(null);
                  setMobileNavOpen(false);
                }}
              >
                <LogOut size={17} />
              </SidebarBtn>
            </div>
          </div>
        </aside>

        <main className="cb-scroll min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:min-h-0 lg:overflow-y-auto lg:px-8 lg:py-7">
          <div className="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation"
                className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--cb-glass-2)] text-[var(--cb-text)] shadow-[inset_0_0_0_1px_var(--cb-line)] lg:hidden"
              >
                <Menu size={18} />
              </button>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] sm:text-[30px] lg:text-[34px]">{TITLES[tab]}</h1>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="cb-well inline-flex h-[34px] items-center rounded-full px-3 text-[12.5px] font-semibold lg:hidden">
                {profile.credits} credits
              </div>
              <div className="inline-flex h-[34px] items-center gap-2 rounded-full bg-[var(--cb-glass-2)] px-3.5 text-[13px] font-semibold text-[var(--cb-text)] shadow-[inset_0_0_0_1px_var(--cb-line)] backdrop-blur-md">
                <span className={cn("h-[7px] w-[7px] rounded-full", busy ? "bg-[var(--cb-warn)]" : "bg-[var(--cb-up)]")} />
                {busy ? "Working" : "Ready to send"}
              </div>
            </div>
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
                  <DashboardInsights analytics={analytics} />
                  {getTrafficProfile(profile.trafficType).showCodeSnippets && (
                    <ApiSnippetsCard fromEmail={fromEmail} trafficType={profile.trafficType} />
                  )}
                  <RecentMessages
                    messages={messages}
                    busy={busy}
                    onRefresh={() => void run(refreshMessages)}
                    onPick={(id) => {
                      setLookupId(id);
                      setTab("delivery");
                    }}
                  />
                </>
              )}

              {tab === "compose" && (
                <ComposePanel
                  fromAddresses={profile.fromAddresses}
                  replyAddresses={profile.replyTo}
                  fromEmail={fromEmail}
                  setFromEmail={setFromEmail}
                  replyTo={replyTo}
                  setReplyTo={setReplyTo}
                  fromName={fromName}
                  setFromName={setFromName}
                  recipient={recipient}
                  setRecipient={setRecipient}
                  subject={subject}
                  setSubject={setSubject}
                  text={text}
                  setText={setText}
                  html={html}
                  setHtml={setHtml}
                  includeFooter={includeFooter}
                  setIncludeFooter={setIncludeFooter}
                  copies={copies}
                  setCopies={setCopies}
                  designs={templates.map((item) => ({
                    templateId: item.templateId,
                    label: templateLabel(item),
                    html: item.html,
                    text: item.text,
                    groupId: item.groupId,
                    subject: templateSubject(item),
                  }))}
                  selectedDesign={composeDesign}
                  onSelectDesign={(id) => {
                    const selected = templates.find((item) => item.templateId === id);
                    if (selected) applyDesign(selected, "compose");
                    else setComposeDesign("");
                  }}
                  mailType={mailType}
                  setMailType={setMailType}
                  templateValues={templateValues}
                  setTemplateValues={setTemplateValues}
                  templateGroupId={templateGroupId}
                  setTemplateGroupId={setTemplateGroupId}
                  listRows={campaignRows}
                  listFile={campaignFile}
                  listError={campaignError}
                  onLoadList={(file) => void importCampaignFile(file)}
                  onClearList={() => {
                    setCampaignRows([]);
                    setCampaignFile("");
                    setCampaignError("");
                    setRecipientSource("");
                    setMappingOverrides({});
                    setPreviewIndex(0);
                  }}
                  mappingOverrides={mappingOverrides}
                  onMappingChange={(variable, column) =>
                    setMappingOverrides((current) => ({ ...current, [variable]: column }))
                  }
                  customVariables={customVariables}
                  onAddCustomVariable={(name) =>
                    setCustomVariables((current) => (current.includes(name) ? current : [...current, name]))
                  }
                  previewIndex={previewIndex}
                  onPreviewIndexChange={setPreviewIndex}
                  onCreateDesign={() => setTab("template")}
                  onImportList={() => setTab("campaigns")}
                  files={uploadedFiles}
                  uploadError={uploadError}
                  onAddFiles={(files, fromFolder) => void addLocalFiles(files, fromFolder)}
                  onRemoveFile={(id) => setUploadedFiles((current) => current.filter((item) => item.id !== id))}
                  onRemoveAllFiles={() => {
                    setUploadedFiles([]);
                    setUploadError("");
                  }}
                  busy={busy}
                  onSend={() => void sendCompose()}
                  recipientSources={
                    <div className="grid gap-4">
                      {recipientSourcesPanel()}
                      {campaignRows.length > 0 && listQualityPanel("compose")}
                      {campaignRows.length > 0 && campaignOptionsPanel("compose")}
                    </div>
                  }
                  previewRecipient="customer@example.com"
                  previewHtml={previewHtml(fillRecipient(html, recipient.split(/[,;\s]+/)[0] || "customer@example.com", templateName))}
                  footerText="You received this email from an authorized sender."
                />
              )}

              {tab === "template" && (
                <MailDesigner
                  token={token}
                  templates={templates}
                  trafficType={profile.trafficType}
                  onSaved={async () => {
                    const res = await gateway("/panel/templates", { headers: authHeaders() });
                    setTemplates(((res.data as { templates?: Template[] })?.templates ?? []) as Template[]);
                  }}
                  onUse={(template) => applyDesign(template, "compose")}
                  notify={setToast}
                  listRows={campaignRows}
                />
              )}

              {tab === "delivery" && (() => {
                const statusOf = (m: Record<string, unknown>) => String(m.deliveryStatus ?? m.status ?? "").toLowerCase();
                const deliveredCount = messages.filter((m) => ["delivered", "sent", "ok"].includes(statusOf(m))).length;
                const queuedCount = messages.filter((m) => ["queued", "pending", "accepted", "processing", "retrying", "soft", "sending"].includes(statusOf(m))).length;
                const failedCount = messages.filter((m) => ["hard", "failed", "bounced", "suppressed", "rejected", "error"].includes(statusOf(m))).length;
                const detailStatus = String(messageDetail?.deliveryStatus ?? messageDetail?.status ?? "");

                return (
                  <>
                    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                      <Kpi tone="sky" label="Recent Activity" value={messages.length} more="Refresh list" onMore={() => void run(refreshMessages)}>
                        <Mail size={16} />
                      </Kpi>
                      <Kpi tone="mint" label="Delivered" value={deliveredCount} more="Delivery rate" onMore={() => setTab("analytics")}>
                        <Check size={16} />
                      </Kpi>
                      <Kpi tone="lemon" label="In Queue" value={queuedCount} more="Send email" onMore={() => setTab("compose")}>
                        <Send size={16} />
                      </Kpi>
                      <Kpi tone="coral" label="Failed / Bounced" value={failedCount} more="Check webhooks" onMore={() => setTab("webhooks")}>
                        <ShieldCheck size={16} />
                      </Kpi>
                    </div>

                    <Pane title="Message Inspector">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="cb-muted text-sm">
                          Enter a <code>messageId</code> or click any row below to inspect its live delivery report and SMTP status.
                        </p>
                        <Button variant="ghost" onClick={() => void run(refreshMessages)}>
                          Refresh list
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          className="cb-input min-w-72 flex-1"
                          value={lookupId}
                          onChange={(e) => setLookupId(e.target.value)}
                          placeholder="Paste messageId (e.g. 179842381372939868)"
                        />
                        <Button
                          variant="ink"
                          disabled={!lookupId.trim() || busy}
                          onClick={() =>
                            void run(async () => {
                              const res = await gateway("/panel/dlr", { headers: authHeaders(), body: { messageId: lookupId } });
                              setMessageDetail((res.data ?? null) as Record<string, unknown> | null);
                              setToast((res.data as { deliveryStatus?: string })?.deliveryStatus ?? "DLR loaded");
                            })
                          }
                        >
                          Get DLR
                        </Button>
                        <Button
                          disabled={!lookupId.trim() || busy}
                          onClick={() =>
                            void run(async () => {
                              const res = await gateway(`/panel/messages/${lookupId}`, { headers: authHeaders() });
                              setMessageDetail((res.data ?? null) as Record<string, unknown> | null);
                            })
                          }
                        >
                          Full detail
                        </Button>
                        {lookupId.trim() && (
                          <Link href={`/client/delivery/${encodeURIComponent(lookupId.trim())}`} className="cb-btn">
                            Open live page
                          </Link>
                        )}
                      </div>

                      {messageDetail && (
                        <div className="mt-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)] p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cb-line)] pb-3">
                            <div className="min-w-0">
                              <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">Message ID</span>
                              <span className="font-mono text-sm font-semibold">{String(messageDetail.messageId ?? lookupId)}</span>
                            </div>
                            {detailStatus && (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cb-pill)] px-3 py-1 text-xs font-semibold capitalize text-[var(--cb-on-pill)]">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                {detailStatus}
                              </span>
                            )}
                          </div>

                          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {Boolean(messageDetail.recipient ?? messageDetail.toEmail) && (
                              <div>
                                <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">Recipient</span>
                                <span className="mt-0.5 block truncate text-sm font-medium">{String(messageDetail.recipient ?? messageDetail.toEmail)}</span>
                              </div>
                            )}
                            {Boolean(messageDetail.fromEmail) && (
                              <div>
                                <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">From</span>
                                <span className="mt-0.5 block truncate text-sm font-medium">{String(messageDetail.fromEmail)}</span>
                              </div>
                            )}
                            {Boolean(messageDetail.subject) && (
                              <div>
                                <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">Subject</span>
                                <span className="mt-0.5 block truncate text-sm font-medium">{String(messageDetail.subject)}</span>
                              </div>
                            )}
                            {Boolean(messageDetail.custRef) && (
                              <div>
                                <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">Customer Ref</span>
                                <span className="mt-0.5 block truncate font-mono text-xs">{String(messageDetail.custRef)}</span>
                              </div>
                            )}
                            {Boolean(messageDetail.updatedAt ?? messageDetail.sentAt ?? messageDetail.createdAt) && (
                              <div>
                                <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">Timestamp</span>
                                <span className="mt-0.5 block text-sm">{String(messageDetail.updatedAt ?? messageDetail.sentAt ?? messageDetail.createdAt)}</span>
                              </div>
                            )}
                            {Boolean(messageDetail.deliveryDesc ?? messageDetail.statusDesc ?? messageDetail.error) && (
                              <div className="sm:col-span-2 lg:col-span-3">
                                <span className="cb-muted block text-[11px] font-semibold uppercase tracking-[0.08em]">Gateway Note</span>
                                <span className="mt-0.5 block text-sm">{String(messageDetail.deliveryDesc ?? messageDetail.statusDesc ?? messageDetail.error)}</span>
                              </div>
                            )}
                          </div>

                          <details className="mt-3 border-t border-[var(--cb-line)] pt-2.5">
                            <summary className="cb-muted cursor-pointer text-xs font-medium hover:text-[var(--cb-text)]">
                              View raw JSON payload
                            </summary>
                            <pre className="cb-result mt-2">{JSON.stringify(messageDetail, null, 2)}</pre>
                          </details>
                        </div>
                      )}
                    </Pane>

                    <RecentMessages
                      messages={messages}
                      busy={busy}
                      onRefresh={() => void run(refreshMessages)}
                      onPick={(id) => router.push(`/client/delivery/${encodeURIComponent(id)}`)}
                    />
                  </>
                );
              })()}

              {tab === "campaigns" && (() => {
                const validRecipientCount = campaignRows.filter((row) => recipientEmail(row)).length;
                const selectedTemplateObj = templates.find((item) => item.templateId === campaignDesign);

                return (
                  <>
                    <div className="grid gap-4">
                      {/* Step 1: Recipients */}
                      <Pane title="1. Who is receiving?">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="cb-muted text-sm">
                            Upload an Excel (<code>.xlsx</code>) or CSV file with an <code>email</code> column, or choose a saved list below.
                          </p>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <label className="cb-btn cb-btn-ink cursor-pointer">
                              Upload Excel / CSV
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
                              className="cb-btn cb-btn-ghost text-xs"
                              href={sampleCsvHref("recipient", 100)}
                              download="recipient-list-sample.csv"
                            >
                              Download sample CSV (100 rows)
                            </a>
                          </div>
                        </div>

                        {campaignFile && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cb-line)] bg-[var(--cb-well)] px-3.5 py-2.5 text-sm">
                            <div>
                              <span className="font-semibold">{campaignFile}</span>
                              <span className="cb-muted ml-2">
                                · {validRecipientCount} {validRecipientCount === 1 ? "recipient" : "recipients"} ready
                                {campaignRows.length > 200 ? " (showing first 200)" : ""}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="text-xs font-semibold text-[var(--cb-muted)] hover:text-[var(--cb-text)]"
                              onClick={() => {
                                setCampaignRows([]);
                                setCampaignFile("");
                                setCampaignError("");
                                setMappingOverrides({});
                                setPreviewIndex(0);
                              }}
                            >
                              Clear list
                            </button>
                          </div>
                        )}
                        {campaignError && <p className="mt-3 text-sm text-[var(--cb-down)]">{campaignError}</p>}

                        <div className="mt-4">{recipientSourcesPanel()}</div>
                        {campaignRows.length > 0 && <div className="mt-4">{listQualityPanel("campaign")}</div>}

                        <details className="mt-4 border-t border-[var(--cb-line)] pt-3">
                          <summary className="cb-muted cursor-pointer text-xs font-semibold hover:text-[var(--cb-text)]">
                            Or paste a CSV / JSONL list directly
                          </summary>
                          <div className="mt-3 grid gap-3">
                            <Field label="Format">
                              <select className="cb-input" value={pasteFormat} onChange={(e) => setPasteFormat(e.target.value === "jsonl" ? "jsonl" : "csv")}>
                                <option value="csv">CSV</option>
                                <option value="jsonl">JSONL</option>
                              </select>
                            </Field>
                            <Field label="Paste rows">
                              <textarea className="cb-input min-h-32" rows={5} value={batchCsv} onChange={(e) => setBatchCsv(e.target.value)} />
                            </Field>
                            <Button className="justify-self-start" onClick={loadPastedList}>
                              Load pasted list
                            </Button>
                          </div>
                        </details>
                      </Pane>

                      {/* Step 2: Email & Subject */}
                      <Pane title="2. What are you sending?">
                        <div className="grid gap-4 md:grid-cols-2">
                          <Field label="Template">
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
                          <Field label="Subject line">
                            <input
                              className="cb-input"
                              value={campaignSubject}
                              onChange={(e) => setCampaignSubject(e.target.value)}
                              placeholder={subject}
                            />
                          </Field>
                        </div>

                        <details className="mt-4 border-t border-[var(--cb-line)] pt-3">
                          <summary className="cb-muted cursor-pointer text-xs font-semibold hover:text-[var(--cb-text)]">
                            Personalize variables &amp; repeat copies ({clampCopies(campaignCopies)}× per recipient)
                          </summary>
                          <div className="mt-4 grid gap-4">
                            <Field label={`Repeat copies per recipient (1–${MAX_COPIES})`}>
                              <input
                                className="cb-input max-w-44"
                                type="number"
                                min={1}
                                max={MAX_COPIES}
                                value={campaignCopies}
                                onChange={(e) => setCampaignCopies(clampCopies(e.target.value))}
                              />
                            </Field>
                            <PersonalizationPanel
                              rows={campaignRows}
                              fileName={campaignFile}
                              error={campaignError}
                              onLoad={(file) => void importCampaignFile(file)}
                              onClear={() => {
                                setCampaignRows([]);
                                setCampaignFile("");
                                setCampaignError("");
                                setMappingOverrides({});
                                setPreviewIndex(0);
                              }}
                              variables={campaignVariables}
                              mapping={campaignMapping}
                              onMappingChange={(variable, column) =>
                                setMappingOverrides((current) => ({ ...current, [variable]: column }))
                              }
                              customVariables={customVariables}
                              onAddCustomVariable={(name) =>
                                setCustomVariables((current) => (current.includes(name) ? current : [...current, name]))
                              }
                              onInsert={(token) => {
                                if (campaignInsertTarget === "subject") {
                                  setCampaignSubject((current) => `${current || campaignSubjectFallback}${token}`);
                                } else if (campaignInsertTarget === "fromName") {
                                  setFromName((current) => `${current}${token}`);
                                } else if (campaignTemplate) {
                                  setCampaignSubject((current) => `${current || campaignSubjectFallback}${token}`);
                                } else if (mailType === "html") {
                                  setHtml((current) => `${current}${token}`);
                                } else {
                                  setText((current) => `${current}${token}`);
                                }
                              }}
                              insertTarget={campaignInsertTarget}
                              onInsertTargetChange={setCampaignInsertTarget}
                              previewIndex={previewIndex}
                              onPreviewIndexChange={setPreviewIndex}
                              previewValues={campaignPreviewValues}
                              showFromName
                            />
                          </div>
                        </details>
                      </Pane>

                      {/* Step 3: Review & Send */}
                      <Pane title="3. Review & Send">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded-full bg-[var(--cb-well)] px-3 py-1.5 font-semibold">
                              {validRecipientCount} {validRecipientCount === 1 ? "Recipient" : "Recipients"}
                            </span>
                            <span className="rounded-full bg-[var(--cb-well)] px-3 py-1.5 font-semibold">
                              {selectedTemplateObj ? templateLabel(selectedTemplateObj) : "Compose Message"}
                            </span>
                            <span className="rounded-full bg-[var(--cb-well)] px-3 py-1.5 font-semibold">
                              {clampCopies(campaignCopies)}× copies
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button variant="ghost" onClick={() => setTab("template")}>
                              Edit templates
                            </Button>
                            <Button onClick={() => void run(refreshBatches)}>Refresh batches</Button>
                            <Button
                              variant="ink"
                              disabled={busy || (!campaignJsonl && validRecipientCount === 0)}
                              onClick={() => void sendCampaign()}
                            >
                              {busy ? "Sending..." : "Send Campaign"}
                            </Button>
                          </div>
                        </div>

                        <details className="mt-4 border-t border-[var(--cb-line)] pt-3">
                          <summary className="cb-muted cursor-pointer text-xs font-semibold hover:text-[var(--cb-text)]">
                            Advanced campaign options
                          </summary>
                          <div className="mt-3">{campaignOptionsPanel("campaign")}</div>
                        </details>
                      </Pane>
                    </div>

                    <CampaignProgress
                      token={token}
                      refreshKey={campaignRefresh}
                      notify={setToast}
                      onFollowUp={(recipients, campaign) => {
                        loadSavedRecipients(recipients, `follow-up-${campaign.name}.jsonl`, `Follow-up: ${campaign.name}`);
                        setCampaignKind("followup");
                        setCampaignParent(campaign.id);
                        setCampaignSettings({
                          ...defaultCampaignSettings,
                          name: `Follow-up: ${campaign.name}`,
                        });
                        const base = campaignSubject || subject;
                        setCampaignSubject(base.toLowerCase().startsWith("reminder") ? base : `Reminder: ${base}`);
                        setToast(`${recipients.length} recipients who did not open “${campaign.name}” are loaded. Write the follow-up message, then send.`);
                      }}
                      onReuse={reuseCampaignContent}
                    />
                  </>
                );
              })()}

              {tab === "contacts" && (
                <ContactsPanel
                  token={token}
                  section={contactsSection}
                  notify={setToast}
                  pendingSave={pendingListSave}
                  onPendingSaveHandled={() => setPendingListSave(null)}
                  onUseList={(rows, name, segmentName) => {
                    loadSavedRecipients(rows, `${name}.csv`, segmentName ? `${name} · ${segmentName}` : name);
                    setTab("compose");
                    setToast(segmentName ? `Loaded “${segmentName}” from ${name}` : `Loaded saved list “${name}”`);
                  }}
                />
              )}

              {tab === "tracking" && (
                <TrackingPanel
                  token={token}
                  messages={messages}
                  opens={num("opens")}
                  clicks={num("clicks")}
                  unsubscribes={num("unsubscribes")}
                  initialMessageId={lookupId}
                />
              )}

              {tab === "webhooks" && (
                <WebhooksPanel
                  url={webhookUrl}
                  setUrl={setWebhookUrl}
                  format={webhookFormat}
                  setFormat={setWebhookFormat}
                  reporting={profile.reporting}
                  busy={busy}
                  onSave={() =>
                    void run(async () => {
                      const res = await gateway("/panel/webhook", {
                        headers: authHeaders(),
                        method: "PUT",
                        body: { url: webhookUrl, format: webhookFormat },
                      });
                      setResult(res.data);
                      if (res.status !== 200 || (res.data as { ok?: boolean })?.ok === false) {
                        setToast((res.data as { error?: string })?.error ?? "Could not save the webhook");
                        return;
                      }
                      await refreshMe();
                      setToast("Webhook saved");
                    })
                  }
                />
              )}

              {tab === "roles" && (
                <RolesPanel token={token} notify={setToast} />
              )}

              {tab === "consent" && (
                <ConsentPanel
                  email={consentEmail}
                  setEmail={setConsentEmail}
                  list={consentList}
                  trafficType={profile.trafficType}
                  busy={busy}
                  confirmUrl={consentConfirmUrl}
                  onSingle={() =>
                    void run(async () => {
                      const res = await gateway("/panel/consent", {
                        headers: authHeaders(),
                        body: { email: consentEmail, mode: "single" },
                      });
                      setResult(res.data);
                      if ((res.data as { ok?: boolean })?.ok === false) {
                        setToast((res.data as { error?: string })?.error ?? "Could not save consent");
                        return;
                      }
                      setConsentConfirmUrl("");
                      await refreshConsent();
                      setToast(`Consent saved for ${consentEmail.trim()}`);
                      setConsentEmail("");
                    })
                  }
                  onDouble={() =>
                    void run(async () => {
                      const res = await gateway("/panel/consent", {
                        headers: authHeaders(),
                        body: { email: consentEmail, mode: "double" },
                      });
                      setResult(res.data);
                      const data = res.data as { ok?: boolean; error?: string; confirmUrl?: string };
                      if (data?.ok === false) {
                        setToast(data.error ?? "Could not start double opt-in");
                        return;
                      }
                      setConsentConfirmUrl(data?.confirmUrl ?? "");
                      setToast(`Confirmation requested for ${consentEmail.trim()}`);
                    })
                  }
                  onRefresh={() => void run(refreshConsent)}
                />
              )}

              {tab === "bulk" && (
                <BulkSendPanel
                  token={token}
                  templates={templates}
                  fromEmail={fromEmail}
                  fromName={fromName}
                  replyTo={replyTo}
                  notify={setToast}
                  onSent={() => {
                    void refreshMessages();
                    void refreshBatches();
                    void refreshMe();
                    setTab("delivery");
                  }}
                />
              )}

              {tab === "automations" && (
                <AutomationsPanel token={token} templates={templates} notify={setToast} />
              )}

              {tab === "analytics" && (
                <AnalyticsInsights
                  analytics={analytics}
                  credits={profile.credits}
                  busy={busy}
                  onRefresh={() => void run(refreshAnalytics)}
                />
              )}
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
              <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-[var(--cb-on-pill)] text-[var(--cb-pill)]">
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

function SidebarBtn({
  label,
  active,
  collapsed,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  collapsed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      onClick={onClick}
      className={cn(
        "group relative flex h-10 w-full items-center gap-3 rounded-xl px-3 text-[13.5px] font-semibold transition-all duration-150",
        collapsed && "lg:justify-center lg:px-0",
        active
          ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)] shadow-sm"
          : "text-[var(--cb-muted)] hover:bg-[var(--cb-well)] hover:text-[var(--cb-text)]",
      )}
    >
      <span className="flex-none">{children}</span>
      <span className={cn("truncate", collapsed && "lg:hidden")}>{label}</span>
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
