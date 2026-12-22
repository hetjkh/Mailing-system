"use client";

import { useId, type ReactNode } from "react";
import { motion } from "motion/react";
import { BarChart3, RefreshCw } from "lucide-react";

type DailyPoint = { day: string; total: number; sent: number; failed: number; suppressed: number };
type NamedCount = { label: string; value: number };

export type AnalyticsData = Record<string, unknown> & {
  daily?: DailyPoint[];
  hourly?: number[];
  contentTypes?: { kind: string; total: number }[];
  sources?: { source: string; total: number }[];
  trafficTypes?: { type: string; total: number }[];
  topSubjects?: { subject: string; total: number; sent: number }[];
  topTemplates?: { templateId: string; total: number }[];
  batches?: { count: number; accepted: number; failed: number };
};

const SHADES = ["var(--cb-c1)", "var(--cb-c3)", "var(--cb-c2)", "var(--cb-c4)", "var(--cb-line-2)"];
const PATTERNS = ["solid", "diagonal", "dots", "horizontal", "solid"];

function n(data: AnalyticsData | null, key: string) {
  return Number(data?.[key] ?? 0);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat().format(Math.round(value));
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}

function percent(part: number, whole: number) {
  return whole ? `${((part / whole) * 100).toFixed(1)}%` : "0%";
}

function dayLabel(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

const STATUS_LABELS: Record<string, string> = {
  sent: "Sent",
  suppressed: "Suppressed",
  hard: "Failed permanently",
  soft: "Failed temporarily",
  accepted: "Queued",
  sending: "Sending",
};

const TYPE_LABELS: Record<string, string> = {
  text: "Plain text",
  html: "HTML",
  template: "Template",
};

const SOURCE_LABELS: Record<string, string> = {
  json: "JSON API and dashboard",
  query: "Query string API",
  sftp: "SFTP upload",
  ftp: "FTP upload",
  smtp: "SMTP",
};

const TRAFFIC_LABELS: Record<string, string> = {
  pure_trans: "Pure transactional",
  semi_trans: "Semi-transactional",
  promotional: "Promotional",
};

function Card({
  title,
  hint,
  children,
  action,
  className = "",
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`cb-pane grid content-start gap-4 p-5 ${className}`} aria-label={title}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {hint && <p className="cb-muted mt-0.5 text-xs">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function PatternDefs({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={`${id}-diagonal`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--cb-hatch-bg, var(--cb-well))" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="var(--cb-c3)" strokeWidth="2" />
      </pattern>
      <pattern id={`${id}-dots`} width="5" height="5" patternUnits="userSpaceOnUse">
        <rect width="5" height="5" fill="var(--cb-well)" />
        <circle cx="2.5" cy="2.5" r="1.2" fill="var(--cb-c3)" />
      </pattern>
      <pattern id={`${id}-horizontal`} width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="var(--cb-well)" />
        <line x1="0" y1="3" x2="6" y2="3" stroke="var(--cb-c2)" strokeWidth="2" />
      </pattern>
    </defs>
  );
}

function fillFor(id: string, index: number) {
  const pattern = PATTERNS[index % PATTERNS.length];
  if (pattern === "solid") return SHADES[index % SHADES.length];
  return `url(#${id}-${pattern})`;
}

function Donut({ items, centerLabel, centerValue }: { items: NamedCount[]; centerLabel: string; centerValue: string }) {
  const id = useId().replace(/:/g, "");
  const visible = items.filter((item) => item.value > 0);
  const total = visible.reduce((sum, item) => sum + item.value, 0);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="grid items-center gap-5 sm:grid-cols-[160px_minmax(0,1fr)]">
      <div className="relative mx-auto h-40 w-40">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label={centerLabel}>
          <PatternDefs id={id} />
          <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--cb-well)" strokeWidth="18" />
          {visible.map((item, index) => {
            const length = total ? (item.value / total) * circumference : 0;
            const dashOffset = -offset;
            offset += length;
            return (
              <motion.circle
                key={item.label}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={fillFor(id, index)}
                strokeWidth="18"
                strokeDasharray={`${Math.max(0, length - 2)} ${circumference}`}
                initial={{ strokeDashoffset: circumference, opacity: 0 }}
                animate={{ strokeDashoffset: dashOffset, opacity: 1 }}
                transition={{ duration: 0.9, delay: index * 0.08 }}
              >
                <title>{`${item.label}: ${formatNumber(item.value)}`}</title>
              </motion.circle>
            );
          })}
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          <b className="text-[24px] font-semibold tracking-[-0.03em]">{centerValue}</b>
          <span className="cb-muted text-[11px]">{centerLabel}</span>
        </div>
      </div>
      <ul className="grid gap-2">
        {(visible.length ? visible : items).map((item, index) => (
          <li key={item.label} className="flex items-center gap-2.5 text-sm">
            <svg width="12" height="12" aria-hidden="true">
              <PatternDefs id={`${id}-legend-${index}`} />
              <rect width="12" height="12" rx="3" fill={fillFor(`${id}-legend-${index}`, index)} stroke="var(--cb-line-2)" />
            </svg>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <span className="font-semibold tabular-nums">{formatNumber(item.value)}</span>
            <span className="cb-muted w-14 text-right text-xs tabular-nums">{percent(item.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrendChart({ points }: { points: DailyPoint[] }) {
  const id = useId().replace(/:/g, "");
  const width = 640;
  const height = 220;
  const pad = { top: 16, right: 12, bottom: 30, left: 42 };
  const max = Math.max(1, ...points.map((point) => point.total));
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const step = points.length ? innerWidth / points.length : innerWidth;
  const barWidth = Math.max(6, step * 0.58);
  const y = (value: number) => pad.top + innerHeight - (value / max) * innerHeight;
  const ticks = [0, 0.5, 1].map((share) => Math.round(max * share));
  const sentLine = points
    .map((point, index) => `${index ? "L" : "M"}${(pad.left + step * index + step / 2).toFixed(1)} ${y(point.sent).toFixed(1)}`)
    .join(" ");

  if (!points.some((point) => point.total > 0)) {
    return <p className="cb-muted grid h-52 place-items-center text-sm">No messages in the last 14 days.</p>;
  }

  return (
    <div className="grid gap-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Messages per day over the last 14 days">
        <PatternDefs id={id} />
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--cb-line)" strokeDasharray="3 4" />
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--cb-muted, #777)">{formatNumber(tick)}</text>
          </g>
        ))}
        {points.map((point, index) => {
          const x = pad.left + step * index + (step - barWidth) / 2;
          const top = y(point.total);
          return (
            <motion.rect
              key={point.day}
              x={x}
              width={barWidth}
              rx="5"
              fill={index === points.length - 1 ? "var(--cb-c1)" : `url(#${id}-diagonal)`}
              initial={{ y: pad.top + innerHeight, height: 0 }}
              animate={{ y: top, height: Math.max(point.total ? 3 : 0, pad.top + innerHeight - top) }}
              transition={{ duration: 0.7, delay: index * 0.03 }}
            >
              <title>{`${dayLabel(point.day)}: ${point.total} messages, ${point.sent} sent, ${point.failed} failed, ${point.suppressed} suppressed`}</title>
            </motion.rect>
          );
        })}
        <motion.path
          d={sentLine}
          fill="none"
          stroke="var(--cb-c1)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.1 }}
        />
        {points.map((point, index) =>
          index % 2 === 1 || index === points.length - 1 ? (
            <text key={point.day} x={pad.left + step * index + step / 2} y={height - 8} textAnchor="middle" fontSize="11" fill="var(--cb-muted, #777)">
              {index === points.length - 1 ? "Today" : dayLabel(point.day)}
            </text>
          ) : null,
        )}
      </svg>
      <div className="cb-muted flex flex-wrap gap-4 text-xs">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-[var(--cb-line-2)]" style={{ background: "repeating-linear-gradient(45deg, var(--cb-c3) 0 2px, var(--cb-well) 2px 5px)" }} /> All messages</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--cb-c1)]" /> Sent</span>
      </div>
    </div>
  );
}

function HorizontalBars({ items, empty }: { items: (NamedCount & { detail?: string })[]; empty: string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (!items.length) return <p className="cb-muted text-sm">{empty}</p>;
  return (
    <ul className="grid gap-3">
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`} className="grid gap-1.5">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium" title={item.label}>{item.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-semibold">{formatNumber(item.value)}</span>
              <span className="cb-muted ml-2 text-xs">{item.detail ?? percent(item.value, total)}</span>
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-[var(--cb-well)]">
            <motion.div
              className="h-full rounded-full"
              style={{
                background:
                  index === 0
                    ? "var(--cb-c1)"
                    : "repeating-linear-gradient(-45deg, var(--cb-c3) 0 3px, transparent 3px 6px), var(--cb-well)",
              }}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(2, (item.value / max) * 100)}%` }}
              transition={{ duration: 0.8, delay: index * 0.06 }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Funnel({ steps }: { steps: NamedCount[] }) {
  const max = Math.max(1, ...steps.map((step) => step.value));
  return (
    <ol className="grid gap-2">
      {steps.map((step, index) => {
        const width = Math.max(8, (step.value / max) * 100);
        const base = steps[0]?.value ?? 0;
        return (
          <li key={step.label} className="grid grid-cols-[92px_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className="cb-muted text-xs font-semibold">{step.label}</span>
            <div className="flex justify-center">
              <motion.div
                className="flex h-10 items-center justify-center rounded-xl text-xs font-semibold"
                style={{
                  background: index === 0 ? "var(--cb-c1)" : index === steps.length - 1 ? "var(--cb-c3)" : "var(--cb-well)",
                  color: index === 0 || index === steps.length - 1 ? "var(--cb-surface)" : "inherit",
                  border: "1px solid var(--cb-line)",
                }}
                initial={{ width: "8%" }}
                animate={{ width: `${width}%` }}
                transition={{ duration: 0.8, delay: index * 0.08 }}
              >
                {formatNumber(step.value)}
              </motion.div>
            </div>
            <span className="cb-muted w-14 text-right text-xs tabular-nums">{index === 0 ? "100%" : percent(step.value, base)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function HourChart({ values }: { values: number[] }) {
  const series = values.length === 24 ? values : Array.from({ length: 24 }, () => 0);
  const max = Math.max(1, ...series);
  const busiest = series.indexOf(Math.max(...series));
  return (
    <div className="grid gap-2">
      <div className="grid h-36 grid-cols-[repeat(24,minmax(0,1fr))] items-end gap-1">
        {series.map((value, hour) => (
          <div key={hour} className="relative h-full" title={`${String(hour).padStart(2, "0")}:00 UTC · ${formatNumber(value)} messages`}>
            <motion.div
              className="absolute inset-x-0 bottom-0 rounded-t-md"
              style={{ background: hour === busiest && value > 0 ? "var(--cb-c1)" : "var(--cb-c2)" }}
              initial={{ height: 0 }}
              animate={{ height: `${value ? Math.max(4, (value / max) * 100) : 2}%` }}
              transition={{ duration: 0.7, delay: hour * 0.02 }}
            />
          </div>
        ))}
      </div>
      <div className="cb-faint flex justify-between text-[11px]">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00 UTC</span>
      </div>
      {series.some((value) => value > 0) && (
        <p className="cb-muted text-xs">Busiest hour: {String(busiest).padStart(2, "0")}:00 UTC with {formatNumber(series[busiest] ?? 0)} messages.</p>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="cb-well grid gap-1 rounded-[18px] p-4">
      <span className="cb-muted text-xs font-semibold">{label}</span>
      <span className="text-[24px] font-semibold tracking-[-0.03em] tabular-nums">{value}</span>
      {hint && <span className="cb-faint text-xs">{hint}</span>}
    </div>
  );
}

function statusItems(data: AnalyticsData | null): NamedCount[] {
  return [
    { label: STATUS_LABELS.sent!, value: n(data, "sent") },
    { label: STATUS_LABELS.suppressed!, value: n(data, "suppressed") },
    { label: STATUS_LABELS.hard!, value: n(data, "hard") },
    { label: STATUS_LABELS.soft!, value: n(data, "soft") },
    { label: STATUS_LABELS.accepted!, value: n(data, "accepted") },
    { label: STATUS_LABELS.sending!, value: n(data, "sending") },
  ];
}

function contentItems(data: AnalyticsData | null): NamedCount[] {
  const rows = data?.contentTypes ?? [];
  return ["text", "html", "template"].map((kind) => ({
    label: TYPE_LABELS[kind]!,
    value: Number(rows.find((row) => row.kind === kind)?.total ?? 0),
  }));
}

export function DashboardInsights({ analytics }: { analytics: AnalyticsData | null }) {
  const messages = n(analytics, "messages");
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Delivery outcomes" hint="How all messages ended up">
          <Donut items={statusItems(analytics)} centerLabel="messages" centerValue={formatNumber(messages)} />
        </Card>
        <Card title="Email types" hint="Plain text, HTML, and template messages">
          <Donut
            items={contentItems(analytics)}
            centerLabel="email types"
            centerValue={String(contentItems(analytics).filter((item) => item.value > 0).length)}
          />
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <Card title="Engagement" hint="From messages sent to opens, clicks, and unsubscribes">
          <Funnel
            steps={[
              { label: "Sent", value: n(analytics, "sent") },
              { label: "Opened", value: n(analytics, "opens") },
              { label: "Clicked", value: n(analytics, "clicks") },
              { label: "Unsubscribed", value: n(analytics, "unsubscribes") },
            ]}
          />
        </Card>
        <Card title="How messages were submitted" hint="The channel each message came through">
          <HorizontalBars
            items={(analytics?.sources ?? []).map((row) => ({ label: SOURCE_LABELS[row.source] ?? row.source, value: Number(row.total) }))}
            empty="No messages yet."
          />
        </Card>
      </div>
    </div>
  );
}

export function AnalyticsInsights({
  analytics,
  credits,
  busy,
  onRefresh,
}: {
  analytics: AnalyticsData | null;
  credits: number;
  busy: boolean;
  onRefresh: () => void;
}) {
  const messages = n(analytics, "messages");
  const sent = n(analytics, "sent");
  return (
    <div className="grid gap-4">
      <section className="cb-pane flex flex-wrap items-center justify-between gap-3 p-5" aria-label="Analytics overview">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--cb-well)]">
            <BarChart3 size={19} />
          </span>
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Analytics</h2>
            <p className="cb-muted text-sm">Delivery, engagement, email types, and sending activity across all messages.</p>
          </div>
        </div>
        <button type="button" className="cb-btn cb-btn-ink" disabled={busy} onClick={onRefresh}>
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
          Refresh analytics
        </button>
      </section>

      <section aria-label="Analytics figures" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Messages" value={formatNumber(messages)} hint={`${formatNumber(n(analytics, "recipients"))} recipients`} />
        <Stat label="Sent" value={formatNumber(sent)} hint={`${n(analytics, "deliveryRate").toFixed(1)}% of all messages`} />
        <Stat label="Open rate" value={`${n(analytics, "openRate").toFixed(1)}%`} hint={`${formatNumber(n(analytics, "opens"))} opens`} />
        <Stat label="Click rate" value={`${n(analytics, "clickRate").toFixed(1)}%`} hint={`${formatNumber(n(analytics, "clicks"))} clicks`} />
        <Stat label="Credits left" value={formatNumber(credits)} hint={`${formatNumber(n(analytics, "creditsUsed"))} used`} />
        <Stat label="Average delivery time" value={formatDuration(n(analytics, "avgLatencyMs"))} hint="From acceptance to delivery report" />
      </section>

      <Card title="Messages over time" hint="Daily messages and sent messages for the last 14 days">
        <TrendChart points={analytics?.daily ?? []} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Delivery outcomes" hint="Status of every message">
          <Donut items={statusItems(analytics)} centerLabel="messages" centerValue={formatNumber(messages)} />
        </Card>
        <Card title="Engagement funnel" hint="Each step shows its share of all messages">
          <Funnel
            steps={[
              { label: "All messages", value: messages },
              { label: "Sent", value: sent },
              { label: "Opened", value: n(analytics, "opens") },
              { label: "Clicked", value: n(analytics, "clicks") },
              { label: "Unsubscribed", value: n(analytics, "unsubscribes") },
            ]}
          />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Email types" hint="Plain text, HTML, and template">
          <HorizontalBars items={contentItems(analytics)} empty="No messages yet." />
        </Card>
        <Card title="Submission channels" hint="Where messages came from">
          <HorizontalBars
            items={(analytics?.sources ?? []).map((row) => ({ label: SOURCE_LABELS[row.source] ?? row.source, value: Number(row.total) }))}
            empty="No messages yet."
          />
        </Card>
        <Card title="Traffic types" hint="Transactional and promotional mail">
          <HorizontalBars
            items={(analytics?.trafficTypes ?? []).map((row) => ({ label: TRAFFIC_LABELS[row.type] ?? row.type, value: Number(row.total) }))}
            empty="No messages yet."
          />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Card title="Sending by hour" hint="When messages were created, in UTC">
          <HourChart values={analytics?.hourly ?? []} />
        </Card>
        <Card title="Campaign uploads" hint="Recipient lists uploaded for campaigns">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Uploads" value={formatNumber(analytics?.batches?.count ?? 0)} />
            <Stat label="Accepted rows" value={formatNumber(analytics?.batches?.accepted ?? 0)} />
            <Stat label="Failed rows" value={formatNumber(analytics?.batches?.failed ?? 0)} />
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold">Most used templates</p>
            <HorizontalBars
              items={(analytics?.topTemplates ?? []).map((row) => ({ label: row.templateId, value: Number(row.total) }))}
              empty="No template messages yet."
            />
          </div>
        </Card>
      </div>

      <Card title="Top subjects" hint="Subjects used most often, with how many were sent">
        <HorizontalBars
          items={(analytics?.topSubjects ?? []).map((row) => ({
            label: row.subject,
            value: Number(row.total),
            detail: `${formatNumber(Number(row.sent))} sent`,
          }))}
          empty="No messages yet."
        />
      </Card>
    </div>
  );
}
