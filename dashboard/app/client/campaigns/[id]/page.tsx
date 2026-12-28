"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, Pause, Play, RefreshCw, RotateCcw, X } from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import "@/components/ui/corbel-theme.css";

type CampaignItem = {
  id: string;
  name?: string;
  filename?: string;
  kind?: string;
  status: string;
  total_rows?: number;
  accepted_rows?: number;
  failed_rows?: number;
  totalRows?: number;
  acceptedRows?: number;
  failedRows?: number;
  sent?: number;
  hard?: number;
  soft?: number;
  opened?: number;
  clicked?: number;
  unsubscribed?: number;
  scheduled_at?: string | null;
  last_error?: string | null;
  lastError?: string | null;
  created_at?: string;
};

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const batchId = decodeURIComponent(String(params?.id ?? ""));
  const [token, setToken] = useState("");
  const [campaign, setCampaign] = useState<CampaignItem | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(true);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const saved = typeof window !== "undefined" ? sessionStorage.getItem("unicorn_panel_token") ?? "" : "";
    setToken(saved);
    if (!saved) {
      setLoading(false);
      setError("Please sign in on the Client Portal first to view live campaign progress.");
    }
  }, []);

  async function load(authToken: string) {
    if (!authToken || !batchId) return;
    const res = await gateway("/panel/campaigns", { headers: { authorization: `Bearer ${authToken}` } });
    setLoading(false);
    if (res.status !== 200) {
      setError((res.data as { error?: string })?.error ?? "Could not load campaign.");
      return;
    }
    const list = ((res.data as { campaigns?: CampaignItem[] })?.campaigns ?? []) as CampaignItem[];
    const found = list.find((c) => c.id === batchId) ?? null;
    if (!found) setError("Campaign not found.");
    else setError("");
    setCampaign(found);
  }

  useEffect(() => {
    if (!token || !batchId) return;
    void load(token);
    if (!live) return;
    const timer = setInterval(() => void load(token), 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, batchId, live]);

  async function runAction(action: "pause" | "resume" | "cancel" | "resend-failed") {
    if (!token || !campaign) return;
    const res = await gateway(`/panel/campaigns/${campaign.id}/${action}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: {},
    });
    if (res.status === 200) {
      setToast(`Action "${action}" completed.`);
      void load(token);
    }
  }

  const totalRows = campaign?.total_rows ?? campaign?.totalRows ?? 0;
  const acceptedRows = campaign?.accepted_rows ?? campaign?.acceptedRows ?? 0;
  const sentCount = campaign?.sent ?? 0;
  const hardCount = campaign?.hard ?? 0;
  const softCount = campaign?.soft ?? 0;
  const openedCount = campaign?.opened ?? 0;
  const clickedCount = campaign?.clicked ?? 0;
  const lastErr = campaign?.last_error ?? campaign?.lastError ?? null;
  const total = totalRows || 1;
  const completed = sentCount + hardCount;
  const pct = Math.min(100, Math.round((completed / total) * 100));

  return (
    <div className="cb min-h-screen px-4 py-6 sm:px-8" data-theme="light" data-palette="mono">
      <div className="mx-auto grid max-w-5xl gap-5">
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
              <h1 className="text-lg font-bold tracking-[-0.02em]">{campaign?.name || "Live Campaign Progress"}</h1>
              <p className="cb-muted font-mono text-xs">{batchId}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setLive((v) => !v)} className={cn("cb-btn text-xs", live && "cb-btn-ink")}>
              <span className={cn("h-2 w-2 rounded-full", live ? "animate-pulse bg-emerald-400" : "bg-zinc-400")} />
              {live ? "Live polling (2.5s)" : "Auto-refresh paused"}
            </button>
            <button type="button" className="cb-btn text-xs" onClick={() => void load(token)}>
              <RefreshCw size={14} className={cn(loading && "animate-spin")} />
              Refresh
            </button>
          </div>
        </header>

        {toast && <div className="cb-pane px-4 py-2.5 text-sm font-medium">{toast}</div>}
        {error && (
          <div className="cb-pane p-6 text-center">
            <p className="text-sm font-medium text-[var(--cb-down)]">{error}</p>
            <Link href="/client" className="cb-btn cb-btn-ink mt-4 inline-flex">
              Go to Client Portal
            </Link>
          </div>
        )}

        {campaign && (
          <>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Total Recipients</span>
                <div className="mt-1.5 text-3xl font-bold tracking-[-0.03em]">{totalRows}</div>
                <div className="cb-muted mt-1 text-xs">Status: {campaign.status}</div>
              </div>
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Sent</span>
                <div className="mt-1.5 flex items-center gap-2 text-3xl font-bold tracking-[-0.03em]">
                  {sentCount}
                  <Check size={18} className="text-emerald-600" />
                </div>
                <div className="cb-muted mt-1 text-xs">{openedCount} opened · {clickedCount} clicked</div>
              </div>
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Failed</span>
                <div className="mt-1.5 flex items-center gap-2 text-3xl font-bold tracking-[-0.03em]">
                  {hardCount}
                  {hardCount > 0 && <X size={18} className="text-[var(--cb-down)]" />}
                </div>
                <div className="cb-muted mt-1 text-xs">{softCount} retrying</div>
              </div>
              <div className="cb-pane p-4">
                <span className="cb-muted text-xs font-semibold uppercase tracking-[0.06em]">Completed</span>
                <div className="mt-1.5 text-3xl font-bold tracking-[-0.03em]">{pct}%</div>
                <div className="cb-muted mt-1 text-xs">{acceptedRows} accepted</div>
              </div>
            </div>

            <section className="cb-pane p-5">
              <div className="mb-2 flex items-center justify-between text-sm font-semibold">
                <span>Live Send Progress</span>
                <span>{completed} / {totalRows} processed</span>
              </div>
              <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[var(--cb-well)]">
                {sentCount > 0 && (
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${(sentCount / total) * 100}%` }} />
                )}
                {hardCount > 0 && (
                  <div className="h-full bg-[var(--cb-down)] transition-all" style={{ width: `${(hardCount / total) * 100}%` }} />
                )}
              </div>

              {lastErr && (
                <p className="mt-3 text-xs text-[var(--cb-down)]">Last error: {lastErr}</p>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {campaign.status === "paused" ? (
                  <button type="button" className="cb-btn cb-btn-ink text-xs" onClick={() => void runAction("resume")}>
                    <Play size={14} /> Resume
                  </button>
                ) : (
                  ["queued", "processing", "scheduled"].includes(campaign.status) && (
                    <button type="button" className="cb-btn text-xs" onClick={() => void runAction("pause")}>
                      <Pause size={14} /> Pause
                    </button>
                  )
                )}
                {hardCount > 0 && (
                  <button type="button" className="cb-btn cb-btn-ink text-xs" onClick={() => void runAction("resend-failed")}>
                    <RotateCcw size={14} /> Resend Failed ({hardCount})
                  </button>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
