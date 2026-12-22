"use client";

import { useMemo, useState } from "react";
import {
  Ban,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Mail,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Message = Record<string, unknown>;

const STATUS: Record<string, { label: string; icon: typeof Check; className: string }> = {
  sent: { label: "Sent", icon: Check, className: "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" },
  hard: { label: "Failed", icon: X, className: "border border-[var(--cb-down)] text-[var(--cb-down)]" },
  soft: { label: "Retrying", icon: Clock3, className: "border border-[var(--cb-line-2)]" },
  suppressed: { label: "Suppressed", icon: Ban, className: "bg-[var(--cb-well)]" },
  accepted: { label: "Queued", icon: Clock3, className: "bg-[var(--cb-well)]" },
  sending: { label: "Sending", icon: Send, className: "border border-[var(--cb-line-2)]" },
};

const FILTERS = [
  { id: "all", label: "All" },
  { id: "sent", label: "Sent" },
  { id: "hard", label: "Failed" },
  { id: "suppressed", label: "Suppressed" },
  { id: "pending", label: "In progress" },
];

const SOURCE: Record<string, string> = {
  json: "Dashboard / API",
  query: "Query API",
  sftp: "List upload",
  ftp: "FTP upload",
  smtp: "SMTP",
  panel: "Dashboard",
};

const PAGE_SIZE = 10;

function statusInfo(status: unknown) {
  const key = String(status ?? "");
  return STATUS[key] ?? { label: key || "Unknown", icon: Mail, className: "bg-[var(--cb-well)]" };
}

function matchesFilter(status: string, filter: string) {
  if (filter === "all") return true;
  if (filter === "pending") return ["accepted", "sending", "soft"].includes(status);
  return status === filter;
}

function formatWhen(value: unknown) {
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return { date: String(value ?? ""), time: "" };
  return {
    date: date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }),
    time: date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
  };
}

function relativeWhen(value: unknown) {
  const time = new Date(String(value ?? "")).getTime();
  if (Number.isNaN(time)) return "";
  const diff = Math.max(0, Date.now() - time);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return "";
}

function initials(value: string) {
  const name = value.split("@")[0] ?? value;
  const parts = name.split(/[._\-\s]+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : name.slice(0, 2)).toUpperCase() || "?";
}

function friendlyReason(row: Message) {
  const status = String(row.status ?? "");
  if (status !== "hard" && status !== "soft" && status !== "suppressed") return "";
  const reason = String(row.failure_reason ?? "");
  const description = String(row.status_desc ?? "");
  if (status === "suppressed") return description || "Address is on the suppression list";
  if (/ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|ENOTFOUND/i.test(reason)) return "Could not connect to the mail server";
  return description || reason;
}

export function RecentMessages({
  messages,
  onPick,
  onRefresh,
  busy,
  title = "Recent messages",
}: {
  messages: Message[];
  onPick: (id: string) => void;
  onRefresh?: () => void;
  busy?: boolean;
  title?: string;
}) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [copied, setCopied] = useState("");

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: messages.length };
    for (const item of FILTERS) {
      if (item.id === "all") continue;
      result[item.id] = messages.filter((row) => matchesFilter(String(row.status ?? ""), item.id)).length;
    }
    return result;
  }, [messages]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return messages.filter((row) => {
      if (!matchesFilter(String(row.status ?? ""), filter)) return false;
      if (!query) return true;
      return [row.recipient, row.subject, row.message_id, row.cust_ref, row.status]
        .some((value) => String(value ?? "").toLowerCase().includes(query));
    });
  }, [messages, filter, search]);

  const visible = filtered.slice(0, limit);
  const total = messages.length || 1;
  const distribution = [
    { id: "sent", label: "Sent", className: "bg-[var(--cb-pill)]" },
    { id: "hard", label: "Failed", className: "bg-[var(--cb-down)]" },
    { id: "suppressed", label: "Suppressed", className: "bg-[var(--cb-line-2)]" },
    { id: "pending", label: "In progress", className: "bg-[var(--cb-c3,var(--cb-line))]" },
  ].map((item) => ({ ...item, count: counts[item.id] ?? 0 }));

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(id);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  return (
    <section className="cb-pane overflow-hidden" aria-label={title}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pb-4 pt-5">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
            <Mail size={18} />
          </span>
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
            <p className="cb-muted text-[12.5px]">
              Latest {messages.length} {messages.length === 1 ? "message" : "messages"}. Select a message to see its delivery details.
            </p>
          </div>
        </div>
        {onRefresh && (
          <button type="button" className="cb-btn" onClick={onRefresh} disabled={busy}>
            <RefreshCw size={14} className={cn(busy && "animate-spin")} />
            Refresh
          </button>
        )}
      </header>

      {messages.length > 0 && (
        <div className="grid gap-3 px-5 pb-4">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--cb-well)]" aria-label="Status distribution">
            {distribution
              .filter((item) => item.count > 0)
              .map((item) => (
                <span
                  key={item.id}
                  title={`${item.label}: ${item.count}`}
                  className={cn("h-full", item.className)}
                  style={{ width: `${(item.count / total) * 100}%` }}
                />
              ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {distribution.map((item) => (
              <span key={item.id} className="inline-flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", item.className)} />
                <span className="cb-muted">{item.label}</span>
                <span className="font-semibold tabular-nums">{item.count}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--cb-line)] bg-[var(--cb-surface-2)] px-5 py-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => {
                setFilter(item.id);
                setLimit(PAGE_SIZE);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                filter === item.id
                  ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"
                  : "border border-[var(--cb-line)] bg-[var(--cb-surface)] hover:bg-[var(--cb-well)]",
              )}
            >
              {item.label}
              <span className="tabular-nums opacity-65">{counts[item.id] ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="relative min-w-52 flex-1 sm:max-w-72">
          <Search size={14} className="cb-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="cb-input h-9 pl-8 text-sm"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(PAGE_SIZE);
            }}
            placeholder="Search recipient, subject, or ID"
            aria-label="Search recent messages"
          />
        </label>
      </div>

      {!messages.length ? (
        <div className="grid justify-items-center gap-2 px-5 py-12 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--cb-well)]">
            <Mail size={20} />
          </span>
          <p className="text-sm font-semibold">No messages yet</p>
          <p className="cb-muted text-sm">Send one from Compose and it will appear here.</p>
        </div>
      ) : !visible.length ? (
        <p className="cb-muted px-5 py-10 text-center text-sm">No messages match this filter or search.</p>
      ) : (
        <ul className="divide-y divide-[var(--cb-line)]">
          {visible.map((row) => {
            const id = String(row.message_id);
            const recipient = String(row.recipient ?? "") || "Unknown recipient";
            const subject = String(row.subject ?? "") || "(No subject)";
            const info = statusInfo(row.status);
            const Icon = info.icon;
            const when = formatWhen(row.created_at);
            const relative = relativeWhen(row.created_at);
            const reason = friendlyReason(row);
            const source = SOURCE[String(row.ingress ?? "")] ?? String(row.ingress ?? "");
            return (
              <li key={id}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onPick(id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onPick(id);
                    }
                  }}
                  className="group grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--cb-well)] sm:grid-cols-[auto_minmax(0,1.3fr)_minmax(0,1fr)_auto_auto]"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--cb-well)] text-xs font-bold group-hover:bg-[var(--cb-surface)]">
                    {initials(recipient)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{recipient}</p>
                    <p className="cb-muted truncate text-[13px]">{subject}</p>
                    {reason && <p className="mt-0.5 truncate text-xs text-[var(--cb-down)]">{reason}</p>}
                  </div>
                  <div className="hidden min-w-0 sm:block">
                    <p className="flex items-center gap-1 font-mono text-[11.5px]">
                      <span className="cb-muted">ID</span>
                      <span className="truncate">{id}</span>
                      <button
                        type="button"
                        className="grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-[var(--cb-surface)]"
                        aria-label={`Copy message ID ${id}`}
                        title={copied === id ? "Copied" : "Copy message ID"}
                        onClick={(event) => {
                          event.stopPropagation();
                          void copyId(id);
                        }}
                      >
                        {copied === id ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </p>
                    <p className="cb-muted truncate text-xs">
                      {source}
                      {row.cust_ref ? ` · ${String(row.cust_ref)}` : ""}
                    </p>
                  </div>
                  <div className="grid justify-items-end gap-1">
                    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", info.className)}>
                      <Icon size={12} />
                      {info.label}
                    </span>
                    <span className="cb-muted whitespace-nowrap text-[11.5px]" title={`${when.date} ${when.time}`}>
                      {relative || `${when.date}, ${when.time}`}
                    </span>
                  </div>
                  <ChevronRight size={16} className="cb-muted hidden transition-transform group-hover:translate-x-0.5 sm:block" />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {filtered.length > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cb-line)] px-5 py-3 text-sm">
          <span className="cb-muted text-xs">
            Showing {visible.length} of {filtered.length}
          </span>
          <div className="flex gap-2">
            {visible.length > PAGE_SIZE && (
              <button type="button" className="cb-btn" onClick={() => setLimit(PAGE_SIZE)}>
                Show fewer
              </button>
            )}
            {visible.length < filtered.length && (
              <button type="button" className="cb-btn cb-btn-ink" onClick={() => setLimit((current) => current + PAGE_SIZE)}>
                Show more
              </button>
            )}
          </div>
        </footer>
      )}
    </section>
  );
}
