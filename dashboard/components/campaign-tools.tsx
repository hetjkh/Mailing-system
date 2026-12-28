"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarClock,
  Check,
  Copy,
  Eye,
  FileText,
  FlaskConical,
  MailCheck,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Split,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { RecipientRow } from "@/lib/recipient-list";

export type CampaignSettings = {
  name: string;
  scheduleEnabled: boolean;
  scheduledAt: string;
  abEnabled: boolean;
  abSplit: number;
  subjectB: string;
  contentB: string;
};

export const defaultCampaignSettings: CampaignSettings = {
  name: "",
  scheduleEnabled: false,
  scheduledAt: "",
  abEnabled: false,
  abSplit: 50,
  subjectB: "",
  contentB: "",
};

export type Draft = {
  id: string;
  name: string;
  content: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

type Campaign = {
  id: string;
  filename: string;
  name?: string | null;
  kind?: string;
  status: string;
  total_rows: number;
  processed_rows: number;
  accepted_rows: number;
  failed_rows: number;
  last_error?: string | null;
  scheduled_at?: string | null;
  created_at: string;
  parent_batch_id?: string | null;
  delivery: Record<string, number>;
  opens: number;
  clicks: number;
  unsubscribes: number;
  pendingDelivery: number;
  ab: Record<string, { total: number; sent: number; failed: number; opens: number; clicks: number }> | null;
};

function headers(token: string) {
  return { authorization: `Bearer ${token}` };
}

function errorOf(data: unknown, fallback: string) {
  return (data as { error?: string } | null)?.error ?? fallback;
}

function when(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const STATUS_LABEL: Record<string, string> = {
  queued: "Queued",
  processing: "Sending",
  scheduled: "Scheduled",
  paused: "Paused",
  cancelled: "Cancelled",
  done: "Finished",
  failed: "Failed",
};

const KIND_LABEL: Record<string, string> = {
  campaign: "Campaign",
  ab: "A/B test",
  followup: "Follow-up",
  resend: "Resend of failed",
};

export function CampaignOptionsPanel({
  settings,
  onChange,
  recipientCount,
  testEmail,
  onTestEmailChange,
  onSendTest,
  testBusy,
  drafts,
  onSaveDraft,
  onLoadDraft,
  onDeleteDraft,
  draftName,
  onDraftNameChange,
  subjectA,
}: {
  settings: CampaignSettings;
  onChange: (settings: CampaignSettings) => void;
  recipientCount: number;
  testEmail: string;
  onTestEmailChange: (value: string) => void;
  onSendTest: () => void;
  testBusy: boolean;
  drafts: Draft[];
  onSaveDraft: () => void;
  onLoadDraft: (draft: Draft) => void;
  onDeleteDraft: (draft: Draft) => void;
  draftName: string;
  onDraftNameChange: (value: string) => void;
  subjectA: string;
}) {
  const update = (patch: Partial<CampaignSettings>) => onChange({ ...settings, ...patch });
  const countB = settings.abEnabled ? Math.round((recipientCount * (100 - settings.abSplit)) / 100) : 0;
  const countA = recipientCount - countB;
  const minTime = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

  return (
    <section className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4" aria-label="Campaign options">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
          <Send size={18} />
        </span>
        <div>
          <h3 className="text-[15px] font-semibold">Campaign options</h3>
          <p className="cb-muted text-[12.5px]">Name the campaign, schedule it, run an A/B test, send a test email, or save a draft.</p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="grid content-start gap-3 rounded-xl bg-[var(--cb-well)] p-3">
          <label className="grid gap-1.5 text-sm">
            <span className="font-semibold">Campaign name</span>
            <input className="cb-input" value={settings.name} onChange={(event) => update({ name: event.target.value })} placeholder="e.g. December newsletter" />
          </label>
          <div className="grid gap-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => update({ scheduleEnabled: false })}
                className={cn("flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold", !settings.scheduleEnabled ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)] bg-[var(--cb-surface)]")}
              >
                <Send size={15} />
                Send now
              </button>
              <button
                type="button"
                onClick={() => update({ scheduleEnabled: true })}
                className={cn("flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold", settings.scheduleEnabled ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)] bg-[var(--cb-surface)]")}
              >
                <CalendarClock size={15} />
                Schedule
              </button>
            </div>
            {settings.scheduleEnabled && (
              <label className="grid gap-1.5 text-sm">
                <span className="font-semibold">Send on</span>
                <input
                  type="datetime-local"
                  className="cb-input"
                  min={minTime}
                  value={settings.scheduledAt}
                  onChange={(event) => update({ scheduledAt: event.target.value })}
                />
                <span className="cb-muted text-xs">Uses your computer&apos;s time zone. You can cancel a scheduled campaign before it starts.</span>
              </label>
            )}
          </div>
        </div>

        <div className="grid content-start gap-3 rounded-xl bg-[var(--cb-well)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <MailCheck size={15} />
              Send a test email
            </span>
          </div>
          <p className="cb-muted text-xs">Sends one copy to this address with the first recipient&apos;s personalization, so you can check it before sending to the list.</p>
          <div className="flex flex-wrap gap-2">
            <input
              className="cb-input h-10 min-w-48 flex-1"
              type="email"
              value={testEmail}
              onChange={(event) => onTestEmailChange(event.target.value)}
              placeholder="you@example.com"
              aria-label="Test email address"
            />
            <button type="button" className="cb-btn cb-btn-ink" onClick={onSendTest} disabled={testBusy || !testEmail.trim()}>
              <FlaskConical size={14} />
              {testBusy ? "Sending…" : "Send test"}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-3 rounded-xl border border-[var(--cb-line)] p-3">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Split size={15} />
            A/B test
          </span>
          <span className="flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={settings.abEnabled} onChange={(event) => update({ abEnabled: event.target.checked })} />
            {settings.abEnabled ? "On" : "Off"}
          </span>
        </label>
        {settings.abEnabled && (
          <div className="grid gap-3">
            <p className="cb-muted text-xs">Recipients are split between two versions. Compare opens and clicks in the campaign progress below.</p>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="grid content-start gap-2 rounded-xl border border-[var(--cb-line)] p-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[var(--cb-pill)] px-2.5 py-0.5 text-xs font-bold text-[var(--cb-on-pill)]">Version A</span>
                  <span className="text-xs font-semibold">{countA} recipients</span>
                </div>
                <p className="truncate text-sm">
                  <span className="cb-muted">Subject: </span>
                  {subjectA || "(current subject)"}
                </p>
                <p className="cb-muted text-xs">Uses the message written above.</p>
              </div>
              <div className="grid gap-2 rounded-xl border border-[var(--cb-line)] p-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-full border border-[var(--cb-line-2)] px-2.5 py-0.5 text-xs font-bold">Version B</span>
                  <span className="text-xs font-semibold">{countB} recipients</span>
                </div>
                <input className="cb-input h-9 text-sm" value={settings.subjectB} onChange={(event) => update({ subjectB: event.target.value })} placeholder="Subject for version B" aria-label="Subject for version B" />
                <textarea className="cb-input min-h-20 text-sm" value={settings.contentB} onChange={(event) => update({ contentB: event.target.value })} placeholder="Message for version B. Leave empty to use the same message as version A." aria-label="Message for version B" />
              </div>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="flex justify-between">
                <span className="font-semibold">Split</span>
                <span className="cb-muted">
                  A {settings.abSplit}% · B {100 - settings.abSplit}%
                </span>
              </span>
              <input type="range" min={10} max={90} step={5} value={settings.abSplit} onChange={(event) => update({ abSplit: Number(event.target.value) })} aria-label="A/B split" />
            </label>
            <div className="flex h-2 overflow-hidden rounded-full bg-[var(--cb-well)]">
              <span className="h-full bg-[var(--cb-pill)]" style={{ width: `${settings.abSplit}%` }} />
              <span className="h-full bg-[var(--cb-line-2)]" style={{ width: `${100 - settings.abSplit}%` }} />
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-3 rounded-xl border border-[var(--cb-line)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <FileText size={15} />
            Drafts
          </span>
          <div className="flex flex-wrap gap-2">
            <input className="cb-input h-9 w-52 text-sm" value={draftName} onChange={(event) => onDraftNameChange(event.target.value)} placeholder="Draft name" aria-label="Draft name" />
            <button type="button" className="cb-btn" onClick={onSaveDraft} disabled={!draftName.trim()}>
              <Save size={14} />
              Save draft
            </button>
          </div>
        </div>
        {drafts.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex items-center gap-2 rounded-xl bg-[var(--cb-well)] px-3 py-2">
                <FileText size={15} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{draft.name}</span>
                  <span className="cb-muted block text-xs">Saved {when(draft.updatedAt)}</span>
                </span>
                <button type="button" className="cb-btn h-8" onClick={() => onLoadDraft(draft)}>
                  Open
                </button>
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-surface)]" aria-label={`Delete draft ${draft.name}`} onClick={() => onDeleteDraft(draft)}>
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cb-muted text-xs">No drafts saved. Save the current message and recipient list to continue later.</p>
        )}
      </div>
    </section>
  );
}

export function CampaignProgress({
  token,
  refreshKey,
  onFollowUp,
  onReuse,
  notify,
}: {
  token: string;
  refreshKey: number;
  onFollowUp: (recipients: RecipientRow[], campaign: { id: string; name: string }) => void;
    onReuse: (content: string, campaign: { id: string; name: string }, format: string) => void;
  notify: (message: string) => void;
}) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState("");
  const [working, setWorking] = useState("");
  const [filter, setFilter] = useState("all");

  async function load() {
    const res = await gateway("/panel/campaigns", { headers: headers(token) });
    if (res.status === 200) setCampaigns(((res.data as { campaigns?: Campaign[] }).campaigns ?? []) as Campaign[]);
  }

  useEffect(() => {
    if (!token) return;
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, refreshKey]);

  async function action(campaign: Campaign, name: "pause" | "resume" | "cancel" | "resend-failed") {
    setWorking(campaign.id + name);
    const res = await gateway(`/panel/campaigns/${campaign.id}/${name}`, { method: "POST", headers: headers(token), body: {} });
    setWorking("");
    if (res.status !== 200) {
      notify(errorOf(res.data, "The action could not be completed"));
      return;
    }
    const data = res.data as { campaigns?: Campaign[]; count?: number };
    if (data.campaigns) setCampaigns(data.campaigns);
    const label = campaign.name || campaign.filename;
    notify(
      name === "pause"
        ? `Paused “${label}”`
        : name === "resume"
          ? `Resumed “${label}”`
          : name === "cancel"
            ? `Cancelled “${label}”`
            : `Queued ${data.count ?? 0} failed messages to resend. Follow its progress below.`,
    );
  }

  async function followUp(campaign: Campaign) {
    setWorking(campaign.id + "follow");
    const res = await gateway(`/panel/campaigns/${campaign.id}/unopened`, { headers: headers(token) });
    setWorking("");
    if (res.status !== 200) {
      notify(errorOf(res.data, "Could not load recipients"));
      return;
    }
    const recipients = ((res.data as { recipients?: RecipientRow[] }).recipients ?? []) as RecipientRow[];
    if (!recipients.length) {
      notify("Every delivered recipient of this campaign has opened it, or none were delivered.");
      return;
    }
    onFollowUp(recipients, { id: campaign.id, name: campaign.name || campaign.filename });
  }

  async function reuse(campaign: Campaign) {
    const res = await gateway(`/panel/campaigns/${campaign.id}/content`, { headers: headers(token) });
    if (res.status !== 200) {
      notify(errorOf(res.data, "Could not load the campaign"));
      return;
    }
    const data = res.data as { content?: string; format?: string };
    onReuse(String(data.content ?? ""), { id: campaign.id, name: campaign.name || campaign.filename }, String(data.format ?? "jsonl"));
  }

  const visible = useMemo(
    () =>
      campaigns.filter((campaign) => {
        if (filter === "all") return true;
        if (filter === "active") return ["queued", "processing", "scheduled", "paused"].includes(campaign.status);
        return campaign.status === filter;
      }),
    [campaigns, filter],
  );

  const active = campaigns.filter((campaign) => ["queued", "processing", "scheduled", "paused"].includes(campaign.status)).length;

  return (
    <section className="cb-pane grid gap-4 p-5" aria-label="Campaign progress">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">Campaign progress</h2>
          <p className="cb-muted text-[12.5px]">
            Updates every few seconds. {active ? `${active} ${active === 1 ? "campaign is" : "campaigns are"} active.` : "No campaigns are active."}
          </p>
        </div>
        <button
          type="button"
          className="cb-btn"
          onClick={() => {
            setLoading(true);
            void load().finally(() => setLoading(false));
          }}
        >
          <RefreshCw size={14} className={cn(loading && "animate-spin")} />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          ["all", "All"],
          ["active", "Active"],
          ["done", "Finished"],
          ["cancelled", "Cancelled"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id!)}
            className={cn("rounded-full px-3 py-1.5 text-xs font-semibold", filter === id ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border border-[var(--cb-line)] hover:bg-[var(--cb-well)]")}
          >
            {label}
          </button>
        ))}
      </div>

      {!visible.length ? (
        <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-[var(--cb-line-2)] px-4 py-10 text-center">
          <Send size={20} />
          <p className="text-sm font-semibold">No campaigns here yet</p>
          <p className="cb-muted text-sm">Send to a recipient list and its progress will appear here.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {visible.map((campaign) => {
            const total = Number(campaign.total_rows) || 0;
            const processed = Number(campaign.processed_rows) || 0;
            const percent = total ? Math.min(100, Math.round((processed / total) * 100)) : 0;
            const sent = campaign.delivery.sent ?? 0;
            const failedDelivery = (campaign.delivery.hard ?? 0) + (campaign.delivery.soft ?? 0);
            const failedTotal = failedDelivery + Number(campaign.failed_rows || 0);
            const suppressed = campaign.delivery.suppressed ?? 0;
            const cancelled = campaign.delivery.cancelled ?? 0;
            const waiting = (campaign.delivery.accepted ?? 0) + (campaign.delivery.sending ?? 0);
            const deliveredBase = sent + failedDelivery + suppressed;
            const deliveryTotal = Math.max(Number(campaign.accepted_rows) || 0, deliveredBase + waiting);
            const deliveryPercent = total ? Math.min(100, Math.round((deliveredBase / Math.max(1, deliveryTotal)) * 100)) : 0;
            const canPause = ["queued", "processing", "scheduled"].includes(campaign.status);
            const canCancel = canPause || campaign.status === "paused" || campaign.pendingDelivery > 0;
            const label = campaign.name || campaign.filename;
            return (
              <article key={campaign.id} className="grid gap-3 rounded-2xl border border-[var(--cb-line)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold">{label}</p>
                    <p className="cb-muted text-xs">
                      {KIND_LABEL[campaign.kind ?? "campaign"] ?? "Campaign"} · Created {when(campaign.created_at)}
                      {campaign.status === "scheduled" && campaign.scheduled_at ? ` · Sends ${when(campaign.scheduled_at)}` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
                      campaign.status === "done"
                        ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"
                        : campaign.status === "failed" || campaign.status === "cancelled"
                          ? "border border-[var(--cb-line-2)]"
                          : "bg-[var(--cb-well)]",
                    )}
                  >
                    {campaign.status === "scheduled" && <CalendarClock size={12} />}
                    {campaign.status === "paused" && <Pause size={12} />}
                    {campaign.status === "done" && <Check size={12} />}
                    {campaign.status === "cancelled" && <X size={12} />}
                    {STATUS_LABEL[campaign.status] ?? campaign.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/client/campaigns/${encodeURIComponent(campaign.id)}`}
                    className="text-xs font-semibold underline underline-offset-4 hover:opacity-80"
                  >
                    Open live progress page →
                  </Link>
                </div>

                <div className="grid gap-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold">Preparing messages</span>
                    <span className="cb-muted tabular-nums">
                      {processed.toLocaleString()} of {total.toLocaleString()} · {percent}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--cb-well)]">
                    <div className="h-full rounded-full bg-[var(--cb-pill)] transition-all" style={{ width: `${percent}%` }} />
                  </div>
                  {campaign.accepted_rows > 0 && (
                    <>
                      <div className="mt-1 flex justify-between text-xs">
                        <span className="font-semibold">Delivery</span>
                        <span className="cb-muted tabular-nums">
                          {deliveredBase.toLocaleString()} of {deliveryTotal.toLocaleString()} finished · {deliveryPercent}%
                        </span>
                      </div>
                      <div className="flex h-2 overflow-hidden rounded-full bg-[var(--cb-well)]">
                        <span className="h-full bg-[var(--cb-pill)]" style={{ width: `${(sent / Math.max(1, deliveryTotal)) * 100}%` }} title="Sent" />
                        <span className="h-full bg-[var(--cb-down)]" style={{ width: `${(failedDelivery / Math.max(1, deliveryTotal)) * 100}%` }} title="Failed" />
                        <span className="h-full bg-[var(--cb-line-2)]" style={{ width: `${((suppressed + cancelled) / Math.max(1, deliveryTotal)) * 100}%` }} title="Suppressed or cancelled" />
                      </div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {[
                    ["Sent", sent],
                    ["Failed", failedTotal],
                    ["Waiting", waiting],
                    ["Suppressed", suppressed],
                    ["Opened", campaign.opens],
                    ["Clicked", campaign.clicks],
                  ].map(([name, value]) => (
                    <div key={String(name)} className="rounded-xl bg-[var(--cb-well)] px-2 py-2 text-center">
                      <p className="text-base font-semibold tabular-nums">{Number(value).toLocaleString()}</p>
                      <p className="cb-muted text-[11px]">{name}</p>
                    </div>
                  ))}
                </div>

                {campaign.ab && (
                  <div className="grid gap-2 rounded-xl border border-[var(--cb-line)] p-3 sm:grid-cols-2">
                    {Object.entries(campaign.ab)
                      .sort(([a], [b]) => a.localeCompare(b))
                      .map(([variant, data]) => {
                        const openRate = data.sent ? (data.opens / data.sent) * 100 : 0;
                        return (
                          <div key={variant} className="grid gap-1.5">
                            <div className="flex items-center justify-between text-sm">
                              <span className="font-semibold">Version {variant}</span>
                              <span className="cb-muted text-xs">{data.total} recipients</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--cb-well)]">
                              <div className="h-full rounded-full bg-[var(--cb-pill)]" style={{ width: `${Math.min(100, openRate)}%` }} />
                            </div>
                            <p className="cb-muted text-xs">
                              {data.sent} sent · {data.opens} opened ({openRate.toFixed(1)}%) · {data.clicks} clicked
                            </p>
                          </div>
                        );
                      })}
                  </div>
                )}

                {campaign.last_error && campaign.status !== "done" && <p className="text-xs text-[var(--cb-down)]">{campaign.last_error}</p>}
                {campaign.status === "done" && campaign.last_error && failedTotal > 0 && <p className="text-xs text-[var(--cb-down)]">Last error: {campaign.last_error}</p>}

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--cb-line)] pt-3">
                  {canPause && (
                    <button type="button" className="cb-btn" disabled={working === campaign.id + "pause"} onClick={() => void action(campaign, "pause")}>
                      <Pause size={14} />
                      Pause
                    </button>
                  )}
                  {campaign.status === "paused" && (
                    <button type="button" className="cb-btn cb-btn-ink" disabled={working === campaign.id + "resume"} onClick={() => void action(campaign, "resume")}>
                      <Play size={14} />
                      Resume
                    </button>
                  )}
                  {canCancel &&
                    campaign.status !== "cancelled" &&
                    (confirmCancel === campaign.id ? (
                      <>
                        <button type="button" className="cb-btn text-[var(--cb-down)]" onClick={() => void action(campaign, "cancel").then(() => setConfirmCancel(""))}>
                          <XCircle size={14} />
                          Confirm cancel
                        </button>
                        <button type="button" className="cb-btn" onClick={() => setConfirmCancel("")}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button type="button" className="cb-btn" onClick={() => setConfirmCancel(campaign.id)}>
                        <XCircle size={14} />
                        Cancel
                      </button>
                    ))}
                  {failedTotal > 0 && (
                    <button type="button" className="cb-btn" disabled={working === campaign.id + "resend-failed"} onClick={() => void action(campaign, "resend-failed")}>
                      <RotateCcw size={14} />
                      Resend {failedTotal} failed
                    </button>
                  )}
                  {sent > 0 && (
                    <button type="button" className="cb-btn" disabled={working === campaign.id + "follow"} onClick={() => void followUp(campaign)}>
                      <Eye size={14} />
                      Follow up with non-openers
                    </button>
                  )}
                  <button type="button" className="cb-btn ml-auto" onClick={() => void reuse(campaign)}>
                    <Copy size={14} />
                    Reuse
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
