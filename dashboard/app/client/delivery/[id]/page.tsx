"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, Clock3, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import "@/components/ui/corbel-theme.css";

type DeliveryReport = {
  id: string;
  to_email: string;
  status: string;
  event_code: string;
  status_desc: string;
  esp_reason: string;
  attempt: number;
  route: string;
  processed_at: string;
};

type MessageDetail = {
  messageId: string;
  custRef: string;
  status: string;
  creditUnits: number;
  createdAt: string;
  trafficType: string;
  ingress: string;
  reports: DeliveryReport[];
  events: Array<{ id: string; kind: string; recipient: string; created_at: string }>;
  webhooks: Array<{ id: string; status: string; attempts: number; last_error?: string }>;
};

export default function DeliveryDetailPage() {
  const params = useParams<{ id: string }>();
  const messageId = decodeURIComponent(String(params?.id ?? ""));
  const [token, setToken] = useState("");
  const [detail, setDetail] = useState<MessageDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(true);
  const [filter, setFilter] = useState<"all" | "sent" | "hard" | "pending">("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(50);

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
    setDetail(res.data as MessageDetail);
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

  return (
    <div className="cb min-h-screen px-4 py-6 sm:px-8" data-theme="light" data-palette="mono">
      <div className="mx-auto grid max-w-6xl gap-5">
        <header className="cb-pane flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <Link href="/client" className="cb-btn cb-btn-ghost">
              <ArrowLeft size={16} />
              Back to Portal
            </Link>
            <span className="inline-flex h-9 items-center rounded-xl bg-[#0b0b0b] px-3">
              <img src="/unicorn-logo.webp" alt="Unicorn" className="h-4 w-auto object-contain" />
            </span>
            <div>
              <h1 className="text-lg font-bold tracking-[-0.02em]">Live Delivery Progress</h1>
              <p className="cb-muted font-mono text-xs">{messageId}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLive((v) => !v)}
              className={cn("cb-btn text-xs", live && "cb-btn-ink")}
            >
              <span className={cn("h-2 w-2 rounded-full", live ? "animate-pulse bg-emerald-400" : "bg-zinc-400")} />
              {live ? "Live polling (2.5s)" : "Auto-refresh paused"}
            </button>
            <button type="button" className="cb-btn text-xs" onClick={() => void load(token)}>
              <RefreshCw size={14} className={cn(loading && "animate-spin")} />
              Refresh
            </button>
          </div>
        </header>

        {error && (
          <div className="cb-pane p-6 text-center">
            <p className="text-sm font-medium text-[var(--cb-down)]">{error}</p>
            <Link href="/client" className="cb-btn cb-btn-ink mt-4 inline-flex">
              Go to Client Portal
            </Link>
          </div>
        )}

        {detail && (
          <>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Total Recipients</span>
                <div className="mt-1.5 text-3xl font-bold tracking-[-0.03em]">{stats.total}</div>
                <div className="cb-muted mt-1 text-xs">
                  {detail.creditUnits} credits · {detail.trafficType}
                </div>
              </div>
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Sent / Queued to MTA</span>
                <div className="mt-1.5 flex items-center gap-2 text-3xl font-bold tracking-[-0.03em]">
                  {stats.sent}
                  <Check size={18} className="text-emerald-600" />
                </div>
                <div className="cb-muted mt-1 text-xs">
                  {stats.total ? Math.round((stats.sent / stats.total) * 100) : 0}% delivered
                </div>
              </div>
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Failed / Rate-Limited</span>
                <div className="mt-1.5 flex items-center gap-2 text-3xl font-bold tracking-[-0.03em]">
                  {stats.failed}
                  {stats.failed > 0 && <X size={18} className="text-[var(--cb-down)]" />}
                </div>
                <div className="cb-muted mt-1 text-xs">
                  {stats.total ? Math.round((stats.failed / stats.total) * 100) : 0}% failed
                </div>
              </div>
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Completion</span>
                <div className="mt-1.5 flex items-center gap-2 text-3xl font-bold tracking-[-0.03em]">
                  {stats.pct}%
                  <Clock3 size={18} className="cb-muted" />
                </div>
                <div className="cb-muted mt-1 text-xs">
                  {stats.pending} in progress · {detail.events.length} engagement events
                </div>
              </div>
            </div>

            <section className="cb-pane p-5">
              <div className="mb-2 flex items-center justify-between text-sm font-semibold">
                <span>Delivery Progress Bar</span>
                <span>
                  {stats.sent} sent · {stats.failed} failed · {stats.pending} pending
                </span>
              </div>
              <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[var(--cb-well)]">
                {stats.sent > 0 && (
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${(stats.sent / (stats.total || 1)) * 100}%` }}
                  />
                )}
                {stats.failed > 0 && (
                  <div
                    className="h-full bg-[var(--cb-down)] transition-all"
                    style={{ width: `${(stats.failed / (stats.total || 1)) * 100}%` }}
                  />
                )}
              </div>

              {stats.reasons.length > 0 && (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {stats.reasons.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start justify-between gap-3 rounded-xl border border-[var(--cb-line)] bg-[var(--cb-well)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <ShieldAlert size={13} />
                          <span className="uppercase">{item.status}</span>
                          <span>· {item.desc}</span>
                        </div>
                        <p className="cb-muted mt-0.5 break-all">{item.reason || "No extra SMTP message"}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--cb-pill)] px-2.5 py-0.5 font-bold text-[var(--cb-on-pill)]">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="cb-pane overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cb-line)] px-5 py-4">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "all", label: `All (${stats.total})` },
                      { id: "sent", label: `Sent (${stats.sent})` },
                      { id: "hard", label: `Failed (${stats.failed})` },
                      { id: "pending", label: `Pending (${stats.pending})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilter(item.id)}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-xs font-semibold transition",
                        filter === item.id
                          ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"
                          : "bg-[var(--cb-well)] text-[var(--cb-muted)] hover:text-[var(--cb-text)]",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="relative min-w-60">
                  <Search size={14} className="cb-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    className="cb-input pl-8 text-xs"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter by email or SMTP reason..."
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--cb-line)] bg-[var(--cb-well)]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Recipient</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Code</th>
                      <th className="px-4 py-2.5 font-semibold">SMTP Response</th>
                      <th className="px-4 py-2.5 font-semibold">Processed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cb-line)]">
                    {filteredReports.slice(0, limit).map((r) => (
                      <tr key={r.id} className="hover:bg-[var(--cb-well)]">
                        <td className="px-4 py-2.5 font-medium">{r.to_email}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 font-semibold",
                              r.status === "sent"
                                ? "bg-emerald-500/15 text-emerald-700"
                                : r.status === "hard"
                                  ? "bg-red-500/15 text-red-700"
                                  : "bg-zinc-500/15 text-zinc-700",
                            )}
                          >
                            {r.status === "sent" ? "Sent" : r.status === "hard" ? "Failed" : r.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono">{r.event_code || "—"}</td>
                        <td className="px-4 py-2.5 cb-muted max-w-md truncate" title={r.esp_reason || r.status_desc}>
                          {r.esp_reason || r.status_desc}
                        </td>
                        <td className="px-4 py-2.5 cb-muted whitespace-nowrap">
                          {new Date(r.processed_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {filteredReports.length === 0 && (
                      <tr>
                        <td colSpan={5} className="cb-muted px-4 py-8 text-center">
                          No matching delivery reports yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {filteredReports.length > limit && (
                <div className="border-t border-[var(--cb-line)] p-3 text-center">
                  <button type="button" className="cb-btn text-xs" onClick={() => setLimit((n) => n + 100)}>
                    Show 100 more ({filteredReports.length - limit} remaining)
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
