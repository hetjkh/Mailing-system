"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Clock3,
  Inbox,
  Mail,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Smartphone,
  X,
} from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import "@/components/ui/corbel-theme.css";

type DeliveryReport = {
  id: string;
  to_email: string;
  from_email?: string;
  subject?: string;
  status: string;
  event_code: string;
  status_desc: string;
  esp_reason: string;
  attempt: number;
  route: string;
  processed_at: string;
};

type MessagePreview = {
  subject: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  html: string;
  text: string;
};

type MessageDetail = {
  messageId: string;
  custRef: string;
  status: string;
  creditUnits: number;
  createdAt: string;
  trafficType: string;
  ingress: string;
  preview?: MessagePreview | null;
  reports: DeliveryReport[];
  events: Array<{ id: string; kind: string; recipient: string; created_at: string }>;
  webhooks: Array<{ id: string; status: string; attempts: number; last_error?: string }>;
};

export default function DeliveryDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const messageId = decodeURIComponent(String(params?.id ?? ""));
  const [resending, setResending] = useState(false);
  const [token, setToken] = useState("");
  const [detail, setDetail] = useState<MessageDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(true);
  const [filter, setFilter] = useState<"all" | "sent" | "hard" | "pending">("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(50);
  const [selectedReport, setSelectedReport] = useState<DeliveryReport | null>(null);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");

  useEffect(() => {
    const saved = typeof window !== "undefined" ? sessionStorage.getItem("unicorn_panel_token") ?? "" : "";
    setToken(saved);
    if (!saved) {
      setLoading(false);
      setError("Please sign in on the Client Portal first to view live delivery details.");
    }
  }, []);

  async function load(authToken: string) {
    if (!authToken || !messageId) return;
    const res = await gateway(`/panel/messages/${encodeURIComponent(messageId)}`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    setLoading(false);
    if (res.status !== 200) {
      setError((res.data as { error?: string })?.error ?? "Could not load delivery details.");
      return;
    }
    setError("");
    const data = res.data as MessageDetail;
    setDetail(data);
    setSelectedReport((prev) => {
      if (!prev && data.reports.length > 0) return data.reports[0]!;
      if (prev) return data.reports.find((r) => r.id === prev.id) ?? prev;
      return null;
    });
  }

  useEffect(() => {
    if (!token || !messageId) return;
    void load(token);
    if (!live) return;
    const timer = setInterval(() => void load(token), 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, messageId, live]);

  const stats = useMemo(() => {
    const reports = detail?.reports ?? [];
    const sent = reports.filter((r) => r.status === "sent").length;
    const failed = reports.filter((r) => r.status === "hard").length;
    const pending = reports.filter((r) => !["sent", "hard"].includes(r.status)).length;
    const total = reports.length || (detail ? 1 : 0);
    const pct = total ? Math.round(((sent + failed) / total) * 100) : 0;

    const reasons = new Map<string, { status: string; desc: string; reason: string; count: number }>();
    for (const r of reports) {
      const key = `${r.status}|${r.esp_reason || r.status_desc}`;
      const existing = reasons.get(key);
      if (existing) existing.count += 1;
      else reasons.set(key, { status: r.status, desc: r.status_desc, reason: r.esp_reason, count: 1 });
    }

    return {
      total,
      sent,
      failed,
      pending,
      pct,
      reasons: Array.from(reasons.values()).sort((a, b) => b.count - a.count),
    };
  }, [detail]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (detail?.reports ?? []).filter((r) => {
      if (filter === "sent" && r.status !== "sent") return false;
      if (filter === "hard" && r.status !== "hard") return false;
      if (filter === "pending" && ["sent", "hard"].includes(r.status)) return false;
      if (!q) return true;
      return [r.to_email, r.status, r.status_desc, r.esp_reason, r.event_code].some((v) =>
        String(v ?? "").toLowerCase().includes(q),
      );
    });
  }, [detail, filter, search]);

  const subjectLine = selectedReport?.subject || detail?.preview?.subject || "(No subject)";
  const fromName = detail?.preview?.fromName || "Unicorn Gateway";
  const fromEmail = selectedReport?.from_email || detail?.preview?.fromEmail || "alerts@dessinfoundry.com";

  async function resendFailed() {
    if (!token || !messageId || resending) return;
    setResending(true);
    const res = await gateway(`/panel/messages/${encodeURIComponent(messageId)}/resend-failed`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: {},
    });
    setResending(false);
    if (res.status === 200) {
      const nextId = (res.data as { newMessageId?: string })?.newMessageId;
      if (nextId) router.push(`/client/delivery/${encodeURIComponent(nextId)}`);
    } else {
      setError((res.data as { error?: string })?.error ?? "Could not resend failed recipients.");
    }
  }

  return (
    <div className="cb min-h-screen w-full bg-[#f6f8fc] text-[#1f1f1f]" data-theme="light" data-palette="mono">
      {/* Full-width Gmail Top Bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-[#e0e3eb] bg-[#f6f8fc]/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3.5">
          <Link
            href="/client"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-[#1f1f1f] shadow-sm ring-1 ring-[#e0e3eb] transition hover:bg-[#eaf1fb]"
          >
            <ArrowLeft size={16} />
            Back
          </Link>
          <span className="inline-flex h-10 items-center rounded-xl bg-[#0b0b0b] px-3.5 shadow-sm">
            <img src="/unicorn-logo.webp" alt="Unicorn" className="h-5 w-auto object-contain" />
          </span>
          <div className="hidden md:block">
            <div className="text-[15px] font-bold leading-tight text-[#1f1f1f]">Delivery Inbox</div>
            <div className="font-mono text-xs text-[#5e5e5e]">ID: {messageId}</div>
          </div>
        </div>

        {/* Wide Gmail Search Bar */}
        <div className="flex flex-1 items-center gap-3 rounded-full bg-[#eaf1fb] px-5 py-2.5 transition focus-within:bg-white focus-within:shadow-md sm:max-w-xl">
          <Search size={18} className="shrink-0 text-[#444746]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipients, SMTP codes, or delivery errors..."
            className="w-full bg-transparent text-[15px] text-[#1f1f1f] outline-none placeholder:text-[#5e5e5e]"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} className="text-[#5e5e5e] hover:text-[#1f1f1f]">
              <X size={16} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {stats.failed > 0 && (
            <button
              type="button"
              disabled={resending}
              onClick={() => void resendFailed()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-red-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-60"
            >
              <RotateCcw size={15} className={cn(resending && "animate-spin")} />
              {resending ? "Resending..." : `Resend Failed (${stats.failed})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setLive((v) => !v)}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition",
              live ? "bg-[#0b0b0b] text-white shadow-sm" : "bg-[#e8ecf4] text-[#444746]",
            )}
          >
            <span className={cn("h-2.5 w-2.5 rounded-full", live ? "animate-pulse bg-emerald-400" : "bg-zinc-400")} />
            {live ? "Live 2.5s" : "Paused"}
          </button>
          <button
            type="button"
            onClick={() => void load(token)}
            className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#444746] shadow-sm ring-1 ring-[#e0e3eb] transition hover:bg-[#eaf1fb]"
            title="Refresh now"
          >
            <RefreshCw size={17} className={cn(loading && "animate-spin")} />
          </button>
        </div>
      </header>

      <main className="w-full px-3 py-4 sm:px-5">
        {error && (
          <div className="rounded-2xl border border-[#e0e3eb] bg-white p-10 text-center shadow-sm">
            <p className="text-base font-medium text-red-600">{error}</p>
            <Link href="/client" className="mt-4 inline-flex rounded-full bg-[#0b0b0b] px-6 py-2.5 text-sm font-semibold text-white">
              Go to Client Portal
            </Link>
          </div>
        )}

        {detail && (
          <div className="grid gap-4">
            {/* Full-Width Bold KPI + Progress Summary */}
            <section className="grid gap-3.5 rounded-2xl border border-[#e0e3eb] bg-white p-4 shadow-sm sm:p-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[#f8fafd] px-4 py-3 ring-1 ring-[#e0e3eb]/70">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#5e5e5e]">Total Recipients</span>
                  <div className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[#1f1f1f]">{stats.total.toLocaleString()}</div>
                  <div className="mt-0.5 text-xs text-[#5e5e5e]">{detail.creditUnits.toLocaleString()} credits · {detail.trafficType}</div>
                </div>
                <div className="rounded-xl bg-emerald-50/70 px-4 py-3 ring-1 ring-emerald-200/80">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-emerald-800">Sent / Queued to MTA</span>
                  <div className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-[-0.02em] text-emerald-900">
                    {stats.sent.toLocaleString()}
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">
                      {stats.total ? Math.round((stats.sent / stats.total) * 100) : 0}%
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-emerald-700">Accepted by destination server</div>
                </div>
                <div className="rounded-xl bg-red-50/70 px-4 py-3 ring-1 ring-red-200/80">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-red-800">Failed / Rate-Limited</span>
                  <div className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-[-0.02em] text-red-900">
                    {stats.failed.toLocaleString()}
                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                      {stats.total ? Math.round((stats.failed / stats.total) * 100) : 0}%
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-red-700">Rejected or throttled by SMTP</div>
                </div>
                <div className="rounded-xl bg-[#0b0b0b] px-4 py-3 text-white">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-400">Completion</span>
                  <div className="mt-1 text-2xl font-bold tracking-[-0.02em]">{stats.pct}%</div>
                  <div className="mt-0.5 text-xs text-zinc-300">{stats.pending} pending · {detail.events.length} opens/clicks</div>
                </div>
              </div>

              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#eaf1fb]">
                {stats.sent > 0 && (
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${(stats.sent / (stats.total || 1)) * 100}%` }} />
                )}
                {stats.failed > 0 && (
                  <div className="h-full bg-red-500 transition-all" style={{ width: `${(stats.failed / (stats.total || 1)) * 100}%` }} />
                )}
              </div>

              {stats.reasons.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {stats.reasons.map((item, idx) => (
                    <div
                      key={idx}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#e0e3eb] bg-[#f8fafd] px-3 py-1.5 text-xs text-[#444746]"
                    >
                      <ShieldAlert size={14} className={item.status === "sent" ? "text-emerald-600" : "text-red-600"} />
                      <span className="font-bold uppercase">{item.status}</span>
                      <span className="max-w-md truncate">{item.reason || item.desc}</span>
                      <span className="rounded-full bg-[#0b0b0b] px-2 py-0.5 text-[11px] font-bold text-white">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Full-Width Gmail Split Workspace */}
            <section className="grid min-h-[680px] overflow-hidden rounded-2xl border border-[#e0e3eb] bg-white shadow-sm lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {/* Left Column: Gmail Category Tabs + Airy Rows */}
              <div className="flex min-w-0 flex-col border-b border-[#e0e3eb] lg:border-b-0 lg:border-r">
                <div className="grid grid-cols-4 border-b border-[#e0e3eb] bg-white">
                  {(
                    [
                      { id: "all", label: "Primary", count: stats.total, icon: Inbox },
                      { id: "sent", label: "Sent", count: stats.sent, icon: Check },
                      { id: "hard", label: "Failed", count: stats.failed, icon: ShieldAlert },
                      { id: "pending", label: "Pending", count: stats.pending, icon: Clock3 },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = filter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={cn(
                          "relative flex items-center justify-center gap-2 px-3 py-4 text-[13.5px] font-semibold transition hover:bg-[#f6f8fc]",
                          active ? "text-[#0b57d0]" : "text-[#444746]",
                        )}
                      >
                        <Icon size={16} />
                        <span>{tab.label}</span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-bold",
                            active ? "bg-[#0b57d0] text-white" : "bg-[#eaf1fb] text-[#444746]",
                          )}
                        >
                          {tab.count}
                        </span>
                        {active && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-[#0b57d0]" />}
                      </button>
                    );
                  })}
                </div>

                <div className="max-h-[680px] divide-y divide-[#eff2f7] overflow-y-auto">
                  {filteredReports.slice(0, limit).map((r) => {
                    const isSelected = selectedReport?.id === r.id;
                    const initial = (r.to_email || "?").slice(0, 1).toUpperCase();
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedReport(r)}
                        className={cn(
                          "flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.15)]",
                          isSelected ? "bg-[#d3e3fd]/55" : "bg-white hover:bg-[#f5f7fb]",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white",
                            r.status === "sent" ? "bg-emerald-600" : r.status === "hard" ? "bg-red-600" : "bg-amber-500",
                          )}
                        >
                          {initial}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[14px] font-semibold text-[#1f1f1f]">{r.to_email}</span>
                            <span className="shrink-0 text-xs font-medium text-[#5e5e5e]">
                              {new Date(r.processed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[13px] text-[#444746]">
                            <span className="font-medium text-[#1f1f1f]">{r.subject || subjectLine}</span>
                            <span className="mx-1.5 text-[#80868b]">—</span>
                            <span className={r.status === "hard" ? "text-red-600" : "text-[#5e5e5e]"}>
                              {r.esp_reason || r.status_desc}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {filteredReports.length === 0 && (
                    <div className="px-6 py-16 text-center text-sm text-[#5e5e5e]">
                      No recipients match this filter.
                    </div>
                  )}

                  {filteredReports.length > limit && (
                    <div className="bg-[#f8fafd] p-4 text-center">
                      <button
                        type="button"
                        onClick={() => setLimit((n) => n + 100)}
                        className="rounded-full border border-[#dadce0] bg-white px-5 py-2 text-xs font-semibold text-[#1f1f1f] shadow-sm hover:bg-[#f1f3f4]"
                      >
                        Load 100 more ({filteredReports.length - limit} remaining)
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Gmail Email Reader Pane (Viewer Perspective) */}
              <div className="flex min-w-0 flex-col bg-white">
                {selectedReport ? (
                  <div className="flex h-full flex-col">
                    {/* Reader Subject Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eff2f7] px-6 py-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="text-xl font-semibold tracking-[-0.01em] text-[#1f1f1f]">{subjectLine}</h2>
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                              selectedReport.status === "sent"
                                ? "bg-emerald-100 text-emerald-800"
                                : selectedReport.status === "hard"
                                  ? "bg-red-100 text-red-800"
                                  : "bg-amber-100 text-amber-800",
                            )}
                          >
                            {selectedReport.status === "sent" ? "Delivered to MTA" : selectedReport.status === "hard" ? "Failed" : selectedReport.status}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-full bg-[#f1f3f4] p-1">
                        <button
                          type="button"
                          onClick={() => setPreviewMode("desktop")}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition",
                            previewMode === "desktop" ? "bg-white text-[#1f1f1f] shadow-sm" : "text-[#5e5e5e]",
                          )}
                        >
                          <Monitor size={13} /> Desktop
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewMode("mobile")}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition",
                            previewMode === "mobile" ? "bg-white text-[#1f1f1f] shadow-sm" : "text-[#5e5e5e]",
                          )}
                        >
                          <Smartphone size={13} /> Mobile
                        </button>
                      </div>
                    </div>

                    {/* Gmail Sender / Recipient Card */}
                    <div className="flex items-start gap-3.5 px-6 py-4">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0b57d0] text-base font-bold text-white shadow-sm">
                        {(fromName || fromEmail).slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="truncate text-[15px]">
                            <span className="font-semibold text-[#1f1f1f]">{fromName}</span>{" "}
                            <span className="text-[13px] text-[#5e5e5e]">&lt;{fromEmail}&gt;</span>
                          </div>
                          <span className="text-xs font-medium text-[#5e5e5e]">
                            {new Date(selectedReport.processed_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[13px] text-[#5e5e5e]">
                          to <span className="font-semibold text-[#1f1f1f]">{selectedReport.to_email}</span>
                          <span className="mx-2">·</span>
                          <span className="font-mono text-xs">Code {selectedReport.event_code || "—"}</span>
                        </div>
                        <div className="mt-2.5 rounded-xl border border-[#e0e3eb] bg-[#f8fafd] px-3.5 py-2 text-[13px] text-[#444746]">
                          <strong>SMTP Response:</strong> {selectedReport.esp_reason || selectedReport.status_desc}
                        </div>
                      </div>
                    </div>

                    {/* Real Viewer Email Render */}
                    <div className="flex flex-1 justify-center border-t border-[#eff2f7] bg-[#f1f4f9] p-4 sm:p-6">
                      {detail.preview?.html ? (
                        <iframe
                          title="Viewer Email Preview"
                          sandbox=""
                          srcDoc={detail.preview.html}
                          className={cn(
                            "h-[480px] rounded-2xl border border-[#dadce0] bg-white shadow-md transition-all",
                            previewMode === "mobile" ? "w-[375px] max-w-full" : "w-full",
                          )}
                        />
                      ) : detail.preview?.text ? (
                        <div
                          className={cn(
                            "rounded-2xl border border-[#dadce0] bg-white p-6 text-[15px] leading-relaxed text-[#1f1f1f] shadow-md transition-all",
                            previewMode === "mobile" ? "w-[375px] max-w-full" : "w-full",
                          )}
                        >
                          <pre className="whitespace-pre-wrap font-sans">{detail.preview.text}</pre>
                        </div>
                      ) : (
                        <div className="grid h-56 w-full place-items-center rounded-2xl border border-dashed border-[#dadce0] bg-white text-center text-sm text-[#5e5e5e]">
                          <div>
                            <Mail size={24} className="mx-auto mb-2 text-[#80868b]" />
                            No HTML/text body stored for this message.
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid h-full min-h-[450px] place-items-center p-8 text-center text-sm text-[#5e5e5e]">
                    <div>
                      <Inbox size={32} className="mx-auto mb-2 text-[#80868b]" />
                      Click any recipient row on the left to preview the email and delivery trace.
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
