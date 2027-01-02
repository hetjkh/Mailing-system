"use client";

import { useEffect, useState } from "react";
import {
  CalendarClock,
  Check,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { templateLabel, type SavedTemplate } from "@/components/mail-designer";

type AutomationKind = "event" | "behavior" | "drip" | "schedule";
type DelayUnit = "minutes" | "hours" | "days";

type DripStep = {
  delayValue: number;
  delayUnit: DelayUnit;
  templateId: string;
  subject: string;
  message: string;
};

type ScheduleCfg = {
  frequency: "once" | "daily" | "weekly" | "monthly";
  dayOfWeek: number;
  time: string;
  date: string;
};

type Automation = {
  id: string;
  name: string;
  kind: AutomationKind;
  enabled: boolean;
  trigger: string;
  delayValue: number;
  delayUnit: DelayUnit;
  target: "recipient" | "team";
  teamEmail: string;
  templateId: string;
  subject: string;
  message: string;
  steps: DripStep[];
  schedule: ScheduleCfg;
  runsCount: number;
  lastRunAt: string | null;
};

const KIND_CARDS: Array<{
  id: AutomationKind;
  title: string;
  subtitle: string;
  example: string;
  icon: typeof Zap;
}> = [
  {
    id: "event",
    title: "Event-Triggered",
    subtitle: "Instant send when something happens",
    example: "Signup → Welcome email · Click → Alert team",
    icon: Zap,
  },
  {
    id: "behavior",
    title: "Follow-Up (Behavior)",
    subtitle: "React if opened, clicked, or ignored",
    example: "Not opened after 2 days → Reminder email",
    icon: GitBranch,
  },
  {
    id: "drip",
    title: "Drip Sequence",
    subtitle: "Multi-step series spaced over days",
    example: "Day 0 Welcome · Day 2 Guide · Day 5 Offer",
    icon: Layers,
  },
  {
    id: "schedule",
    title: "Date / Recurring",
    subtitle: "Fixed date, daily, weekly, or monthly",
    example: "Every Monday 9:00 AM → Weekly digest",
    icon: CalendarClock,
  },
];

const TRIGGERS: Record<AutomationKind, Array<{ id: string; label: string }>> = {
  event: [
    { id: "signup", label: "User signs up" },
    { id: "click", label: "User clicks a link / button" },
    { id: "bounce", label: "Email fails / bounces" },
    { id: "unsubscribe", label: "User unsubscribes" },
  ],
  behavior: [
    { id: "unopened", label: "Email not opened" },
    { id: "click", label: "User clicked a specific link" },
    { id: "open", label: "User opened the email" },
  ],
  drip: [
    { id: "signup", label: "Contact joins a list" },
    { id: "first_order", label: "First order completed" },
  ],
  schedule: [
    { id: "recurring", label: "Repeating schedule" },
    { id: "date", label: "Specific date (e.g. renewal / birthday)" },
  ],
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function AutomationsPanel({
  token,
  templates,
  notify,
}: {
  token: string;
  templates: SavedTemplate[];
  notify: (msg: string) => void;
}) {
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testEmail, setTestEmail] = useState("hetjani818@gmail.com");

  // Builder state
  const [kind, setKind] = useState<AutomationKind>("event");
  const [name, setName] = useState("Welcome on Signup");
  const [trigger, setTrigger] = useState("signup");
  const [delayValue, setDelayValue] = useState(0);
  const [delayUnit, setDelayUnit] = useState<DelayUnit>("hours");
  const [target, setTarget] = useState<"recipient" | "team">("recipient");
  const [teamEmail, setTeamEmail] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("Welcome aboard!");
  const [message, setMessage] = useState("Hi {{name}}, thanks for joining us!");
  const [steps, setSteps] = useState<DripStep[]>([
    { delayValue: 0, delayUnit: "days", templateId: "", subject: "Day 0: Welcome!", message: "Welcome aboard!" },
    { delayValue: 2, delayUnit: "days", templateId: "", subject: "Day 2: Quick start guide", message: "Here is how to get started." },
    { delayValue: 5, delayUnit: "days", templateId: "", subject: "Day 5: Special offer", message: "Enjoy 20% off your upgrade." },
  ]);
  const [schedule, setSchedule] = useState<ScheduleCfg>({
    frequency: "weekly",
    dayOfWeek: 1,
    time: "09:00",
    date: "",
  });

  async function load() {
    if (!token) return;
    setLoading(true);
    const res = await gateway("/panel/automations", { headers: { authorization: `Bearer ${token}` } });
    setLoading(false);
    if (res.status === 200) {
      setAutomations(((res.data as { automations?: Automation[] })?.automations ?? []) as Automation[]);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function selectKind(next: AutomationKind) {
    setKind(next);
    setTrigger(TRIGGERS[next][0]!.id);
    if (next === "event") {
      setName("Welcome on Signup");
      setDelayValue(0);
      setTarget("recipient");
      setSubject("Welcome aboard!");
      setMessage("Hi {{name}}, thanks for joining us!");
    } else if (next === "behavior") {
      setName("Reminder if Unopened");
      setDelayValue(2);
      setDelayUnit("days");
      setTarget("recipient");
      setSubject("Did you miss this?");
      setMessage("Hi {{name}}, just checking in on our last email.");
    } else if (next === "drip") {
      setName("Onboarding Drip Series");
      setTarget("recipient");
      setSubject("Day 0: Welcome!");
    } else {
      setName("Weekly Monday Digest");
      setTarget("recipient");
      setSubject("Your Weekly Summary");
      setMessage("Here are this week's highlights.");
    }
  }

  async function create() {
    if (!name.trim()) return;
    setSaving(true);
    const res = await gateway("/panel/automations", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: {
        name: name.trim(),
        kind,
        trigger,
        delayValue,
        delayUnit,
        target,
        teamEmail: target === "team" ? teamEmail.trim() : "",
        templateId,
        subject: subject.trim() || name.trim(),
        message,
        steps: kind === "drip" ? steps : [],
        schedule: kind === "schedule" ? schedule : {},
      },
    });
    setSaving(false);
    if (res.status === 200) {
      notify(`Created automation “${name.trim()}”`);
      void load();
    } else {
      notify("Could not save automation.");
    }
  }

  async function toggle(item: Automation) {
    const res = await gateway(`/panel/automations/${item.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}` },
      body: { enabled: !item.enabled },
    });
    if (res.status === 200) {
      setAutomations((cur) => cur.map((a) => (a.id === item.id ? { ...a, enabled: !item.enabled } : a)));
      notify(`${item.name} turned ${item.enabled ? "OFF" : "ON"}`);
    }
  }

  async function remove(item: Automation) {
    const res = await gateway(`/panel/automations/${item.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    if (res.status === 200) {
      setAutomations((cur) => cur.filter((a) => a.id !== item.id));
      notify(`Deleted “${item.name}”`);
    }
  }

  async function runTest(item: Automation) {
    const res = await gateway(`/panel/automations/${item.id}/test`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: { recipient: testEmail },
    });
    if (res.status === 200) {
      const data = res.data as { recipient?: string; messageId?: string };
      notify(`Test sent to ${data.recipient} (ID ${data.messageId})`);
      void load();
    } else {
      notify((res.data as { error?: string })?.error ?? "Test failed");
    }
  }

  return (
    <div className="grid gap-5">
      {/* 1. Choose Automation Type */}
      <section className="cb-pane grid gap-4 p-5 sm:p-6">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em]">Choose an automation type</h2>
          <p className="cb-muted mt-1 text-sm">Pick how and when emails should go out automatically. You can customize every detail below.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {KIND_CARDS.map((card) => {
            const Icon = card.icon;
            const active = kind === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => selectKind(card.id)}
                className={cn(
                  "flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition",
                  active
                    ? "border-[var(--cb-pill)] bg-[var(--cb-pill)] text-[var(--cb-on-pill)] shadow-sm"
                    : "border-[var(--cb-line)] bg-[var(--cb-surface)] hover:bg-[var(--cb-well)]/60",
                )}
              >
                <span className={cn("grid h-9 w-9 place-items-center rounded-xl", active ? "bg-white/15" : "bg-[var(--cb-well)]")}>
                  <Icon size={18} />
                </span>
                <div>
                  <p className="text-[15px] font-semibold">{card.title}</p>
                  <p className={cn("mt-0.5 text-xs", active ? "text-white/80" : "cb-muted")}>{card.subtitle}</p>
                </div>
                <p className={cn("mt-auto pt-1 text-[11px]", active ? "text-white/70" : "cb-faint")}>{card.example}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Simple Rule Builder */}
      <section className="cb-pane grid gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-semibold tracking-[-0.01em]">Customize your automation</h2>
          <span className="cb-well rounded-full px-3 py-1 text-xs font-semibold">
            {KIND_CARDS.find((k) => k.id === kind)?.title}
          </span>
        </div>

        <div className="grid gap-3.5 md:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold">Automation name</span>
            <input className="cb-input h-11 text-[14.5px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Welcome Email" />
          </label>
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold">When should it run?</span>
            <select className="cb-input h-11 text-[14.5px]" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
              {TRIGGERS[kind].map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Delay / Schedule Controls */}
        {(kind === "event" || kind === "behavior") && (
          <div className="grid gap-3.5 md:grid-cols-2">
            <div className="grid gap-1.5">
              <span className="text-sm font-semibold">Wait before sending</span>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  className="cb-input h-11 w-28 text-[14.5px]"
                  value={delayValue}
                  onChange={(e) => setDelayValue(Math.max(0, Number(e.target.value) || 0))}
                />
                <select className="cb-input h-11 flex-1 text-[14.5px]" value={delayUnit} onChange={(e) => setDelayUnit(e.target.value as DelayUnit)}>
                  <option value="minutes">Minutes (0 = immediately)</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
              </div>
            </div>

            <div className="grid gap-1.5">
              <span className="text-sm font-semibold">Who receives this email?</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTarget("recipient")}
                  className={cn(
                    "h-11 rounded-xl border text-sm font-semibold transition",
                    target === "recipient" ? "border-[var(--cb-pill)] bg-[var(--cb-well)]" : "border-[var(--cb-line)]",
                  )}
                >
                  The Customer
                </button>
                <button
                  type="button"
                  onClick={() => setTarget("team")}
                  className={cn(
                    "h-11 rounded-xl border text-sm font-semibold transition",
                    target === "team" ? "border-[var(--cb-pill)] bg-[var(--cb-well)]" : "border-[var(--cb-line)]",
                  )}
                >
                  My Team Email
                </button>
              </div>
            </div>
          </div>
        )}

        {target === "team" && (kind === "event" || kind === "behavior") && (
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold">Team email address</span>
            <input
              className="cb-input h-11 text-[14.5px]"
              value={teamEmail}
              onChange={(e) => setTeamEmail(e.target.value)}
              placeholder="sales@yourcompany.com"
            />
          </label>
        )}

        {kind === "schedule" && (
          <div className="grid gap-3.5 sm:grid-cols-3">
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold">Repeat frequency</span>
              <select
                className="cb-input h-11 text-[14.5px]"
                value={schedule.frequency}
                onChange={(e) => setSchedule((s) => ({ ...s, frequency: e.target.value as ScheduleCfg["frequency"] }))}
              >
                <option value="once">Once on a date</option>
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
              </select>
            </label>
            {schedule.frequency === "weekly" && (
              <label className="grid gap-1.5">
                <span className="text-sm font-semibold">Day of week</span>
                <select
                  className="cb-input h-11 text-[14.5px]"
                  value={schedule.dayOfWeek}
                  onChange={(e) => setSchedule((s) => ({ ...s, dayOfWeek: Number(e.target.value) }))}
                >
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {schedule.frequency === "once" && (
              <label className="grid gap-1.5">
                <span className="text-sm font-semibold">Date</span>
                <input
                  type="date"
                  className="cb-input h-11 text-[14.5px]"
                  value={schedule.date}
                  onChange={(e) => setSchedule((s) => ({ ...s, date: e.target.value }))}
                />
              </label>
            )}
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold">Time</span>
              <input
                type="time"
                className="cb-input h-11 text-[14.5px]"
                value={schedule.time}
                onChange={(e) => setSchedule((s) => ({ ...s, time: e.target.value }))}
              />
            </label>
          </div>
        )}

        {/* Template & Content (or Drip Multi-Steps) */}
        {kind === "drip" ? (
          <div className="grid gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Sequence steps ({steps.length})</span>
              <button
                type="button"
                onClick={() =>
                  setSteps((cur) => [
                    ...cur,
                    { delayValue: cur.length * 2 + 1, delayUnit: "days", templateId: "", subject: `Step ${cur.length + 1}`, message: "" },
                  ])
                }
                className="cb-btn h-8 px-3 text-xs"
              >
                <Plus size={14} />
                Add step
              </button>
            </div>
            {steps.map((step, idx) => (
              <div key={idx} className="grid gap-2.5 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)]/50 p-3.5 md:grid-cols-[120px_110px_1fr_1fr_auto]">
                <input
                  type="number"
                  min={0}
                  className="cb-input h-9 text-xs"
                  value={step.delayValue}
                  onChange={(e) => setSteps((cur) => cur.map((s, i) => (i === idx ? { ...s, delayValue: Number(e.target.value) || 0 } : s)))}
                  aria-label="Delay value"
                />
                <select
                  className="cb-input h-9 text-xs"
                  value={step.delayUnit}
                  onChange={(e) => setSteps((cur) => cur.map((s, i) => (i === idx ? { ...s, delayUnit: e.target.value as DelayUnit } : s)))}
                >
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
                <select
                  className="cb-input h-9 text-xs"
                  value={step.templateId}
                  onChange={(e) => setSteps((cur) => cur.map((s, i) => (i === idx ? { ...s, templateId: e.target.value } : s)))}
                >
                  <option value="">Custom message</option>
                  {templates.map((tpl) => (
                    <option key={tpl.templateId} value={tpl.templateId}>
                      {templateLabel(tpl)}
                    </option>
                  ))}
                </select>
                <input
                  className="cb-input h-9 text-xs"
                  value={step.subject}
                  onChange={(e) => setSteps((cur) => cur.map((s, i) => (i === idx ? { ...s, subject: e.target.value } : s)))}
                  placeholder="Step subject"
                />
                {steps.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSteps((cur) => cur.filter((_, i) => i !== idx))}
                    className="grid h-9 w-9 place-items-center rounded-xl text-[var(--cb-muted)] hover:bg-[var(--cb-surface)] hover:text-[var(--cb-down)]"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold">Email template</span>
              <select className="cb-input h-11 text-[14.5px]" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                <option value="">Custom message (no template)</option>
                {templates.map((tpl) => (
                  <option key={tpl.templateId} value={tpl.templateId}>
                    {templateLabel(tpl)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold">Subject line</span>
              <input className="cb-input h-11 text-[14.5px]" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject..." />
            </label>
            {!templateId && (
              <label className="grid gap-1.5 md:col-span-2">
                <span className="text-sm font-semibold">Message body</span>
                <textarea
                  className="cb-input min-h-[100px] text-[14.5px]"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write the message to send automatically..."
                />
              </label>
            )}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <Button variant="ink" disabled={saving || !name.trim()} onClick={() => void create()}>
            <Check size={16} />
            {saving ? "Saving..." : "Save automation"}
          </Button>
        </div>
      </section>

      {/* 3. Active Automations List */}
      <section className="cb-pane grid gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold">Your automations ({automations.length})</h2>
            <p className="cb-muted text-xs">Turn rules ON/OFF anytime, or send a live test email.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="cb-input h-9 w-56 text-xs"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="Test recipient email"
            />
            <button type="button" onClick={() => void load()} className="cb-btn h-9 px-3 text-xs">
              <RefreshCw size={13} className={cn(loading && "animate-spin")} />
              Refresh
            </button>
          </div>
        </div>

        {automations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--cb-line-2)] p-8 text-center">
            <p className="text-sm font-semibold">No automations yet</p>
            <p className="cb-muted mt-1 text-xs">Pick a type above and save your first automated email rule.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {automations.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)]/40 px-4 py-3.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-semibold">{item.name}</p>
                    <span className="rounded-full bg-[var(--cb-surface)] px-2.5 py-0.5 text-[11px] font-semibold capitalize">
                      {item.kind}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                        item.enabled ? "bg-emerald-500/15 text-emerald-700" : "bg-zinc-500/15 text-zinc-600",
                      )}
                    >
                      {item.enabled ? "Active" : "Paused"}
                    </span>
                  </div>
                  <p className="cb-muted mt-1 text-xs">
                    Trigger: <strong>{item.trigger}</strong>
                    {item.kind === "drip"
                      ? ` · ${item.steps.length} steps`
                      : item.kind === "schedule"
                        ? ` · ${item.schedule.frequency} at ${item.schedule.time || "09:00"}`
                        : item.delayValue > 0
                          ? ` · Wait ${item.delayValue} ${item.delayUnit}`
                          : " · Instant"}
                    {" · "}To: <strong>{item.target === "team" ? item.teamEmail || "Team" : "Customer"}</strong>
                    {" · "}Sent: <strong>{item.runsCount}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void runTest(item)} className="cb-btn h-8 px-3 text-xs">
                    <Play size={13} />
                    Test send
                  </button>
                  <button type="button" onClick={() => void toggle(item)} className="cb-btn h-8 px-3 text-xs">
                    {item.enabled ? "Pause" : "Turn ON"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(item)}
                    className="grid h-8 w-8 place-items-center rounded-xl text-[var(--cb-muted)] hover:bg-[var(--cb-surface)] hover:text-[var(--cb-down)]"
                    aria-label={`Delete ${item.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
