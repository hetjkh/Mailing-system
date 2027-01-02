"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Monitor,
  Plus,
  Send,
  Smartphone,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { LAYOUTS, presetDesign, previewHtml, renderDesign, templateLabel, templateSubject, type SavedTemplate } from "@/components/mail-designer";
import { readRecipientFile, recipientEmail, type RecipientRow } from "@/lib/recipient-list";
import { sampleCsvHref } from "@/lib/sample-csv";
import {
  applyPersonalization,
  findVariables,
  listColumns,
  type VariableMapping,
} from "@/lib/personalization";

type BulkMode = "standard" | "automation";
type AutoKind = "event" | "behavior" | "drip" | "schedule";
type Step = 1 | 2 | 3 | 4;

const AUTO_OPTIONS: Array<{ id: AutoKind; label: string; hint: string; icon: typeof Zap }> = [
  { id: "event", label: "Event-Triggered", hint: "Instant send on signup/click/bounce", icon: Zap },
  { id: "behavior", label: "Follow-Up (Behavior)", hint: "Wait & resend if unopened/clicked", icon: GitBranch },
  { id: "drip", label: "Drip Sequence", hint: "Multi-step series (Day 0, 2, 5...)", icon: Layers },
  { id: "schedule", label: "Date / Recurring", hint: "Send on date, daily, or weekly", icon: CalendarClock },
];

export function BulkSendPanel({
  token,
  templates,
  fromEmail,
  fromName,
  replyTo,
  notify,
  onSent,
}: {
  token: string;
  templates: SavedTemplate[];
  fromEmail: string;
  fromName: string;
  replyTo: string;
  notify: (msg: string) => void;
  onSent: () => void;
}) {
  const [step, setStep] = useState<Step>(1);

  // Step 1: Content & Mode
  const [mode, setMode] = useState<BulkMode>("standard");
  const [autoKind, setAutoKind] = useState<AutoKind>("event");
  const [autoDelayValue, setAutoDelayValue] = useState(0);
  const [autoDelayUnit, setAutoDelayUnit] = useState<"minutes" | "hours" | "days">("hours");
  const [autoScheduleDate, setAutoScheduleDate] = useState("");
  const [autoScheduleTime, setAutoScheduleTime] = useState("09:00");
  const [autoFrequency, setAutoFrequency] = useState<"once" | "daily" | "weekly" | "monthly">("weekly");
  const [templateId, setTemplateId] = useState(templates[0]?.templateId ?? "");
  const [subject, setSubject] = useState(templates[0] ? templateSubject(templates[0]) : "Hello {{name}}");
  const [customBody, setCustomBody] = useState("Hi {{name}},\n\nYour code is {{code}}.\n\nThanks!");
  const [useCustom, setUseCustom] = useState(templates.length === 0);

  // Step 2: Import List
  const [rows, setRows] = useState<RecipientRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [tablePage, setTablePage] = useState(1);

  // Step 3: Mapping
  const [mapping, setMapping] = useState<VariableMapping>({});

  // Step 4: Live Preview & Send
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [sending, setSending] = useState(false);

  const selectedTemplate = templates.find((t) => t.templateId === templateId);
  const columns = useMemo(() => listColumns(rows), [rows]);

  // Detect all {{variables}} in subject + selected template or custom body
  const detectedVars = useMemo(() => {
    const sources = useCustom
      ? [subject, customBody]
      : [subject, selectedTemplate?.html ?? "", selectedTemplate?.text ?? ""];
    const found = new Set<string>(["name"]);
    for (const s of sources) {
      for (const v of findVariables(s)) found.add(v);
    }
    return Array.from(found);
  }, [useCustom, subject, customBody, selectedTemplate]);

  // Build resolved mapping (explicit override or auto-match column name)
  const resolvedMapping = useMemo(() => {
    const out: Record<string, string> = {};
    for (const v of detectedVars) {
      if (mapping[v]) {
        out[v] = mapping[v]!;
        continue;
      }
      const norm = v.toLowerCase().replace(/[^a-z0-9]/g, "");
      const match = columns.find((col) => col.toLowerCase().replace(/[^a-z0-9]/g, "") === norm);
      out[v] = match ?? "";
    }
    return out;
  }, [detectedVars, mapping, columns]);

  const validRows = useMemo(() => rows.filter((r) => Boolean(recipientEmail(r))), [rows]);
  const safeIdx = Math.min(previewIdx, Math.max(0, validRows.length - 1));
  const activeRow = validRows[safeIdx];

  const activeValues = useMemo(() => {
    const vals: Record<string, string> = {};
    if (!activeRow) {
      for (const v of detectedVars) vals[v] = `{{${v}}}`;
      return vals;
    }
    for (const v of detectedVars) {
      const col = resolvedMapping[v];
      vals[v] = col ? String(activeRow[col] ?? "") : String(activeRow[v] ?? "");
    }
    if (!vals.email) vals.email = recipientEmail(activeRow);
    return vals;
  }, [activeRow, detectedVars, resolvedMapping]);

  const renderedSubject = applyPersonalization(subject, activeValues);
  const isPreset = templateId.startsWith("preset_");
  const presetLayoutId = isPreset ? (templateId.replace("preset_", "") as (typeof LAYOUTS)[number]["id"]) : null;
  const presetRendered = useMemo(
    () => (presetLayoutId ? renderDesign(presetDesign(presetLayoutId), { preview: true }) : null),
    [presetLayoutId],
  );

  const renderedHtml = useMemo(() => {
    if (!useCustom && selectedTemplate) {
      return applyPersonalization(previewHtml(selectedTemplate.html, selectedTemplate.text), activeValues);
    }
    if (!useCustom && presetRendered) {
      return applyPersonalization(presetRendered.html, activeValues);
    }
    const text = applyPersonalization(customBody, activeValues);
    return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;padding:28px;color:#18181b;line-height:1.6;font-size:15px;">${text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\n", "<br>")}</div>`;
  }, [useCustom, selectedTemplate, presetRendered, customBody, activeValues]);

  async function handleFile(file: File) {
    setFileError("");
    try {
      const parsed = await readRecipientFile(file);
      if (!parsed.rows.length) {
        setFileError("No valid rows found in this file. Make sure it has an 'email' column.");
        return;
      }
      setRows(parsed.rows);
      setFileName(file.name);
      setTablePage(1);
      setPreviewIdx(0);
      notify(`Loaded ${parsed.rows.length} recipients from ${file.name}`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Could not read file.");
    }
  }

  async function sendBulk() {
    if (!validRows.length) {
      notify("Import a recipient list first.");
      return;
    }
    setSending(true);
    try {
      const lines = validRows.map((row, rowIdx) => {
        const toEmail = recipientEmail(row);
        const templateValues: Record<string, string> = {};
        for (const v of detectedVars) {
          const col = resolvedMapping[v];
          templateValues[v] = col ? String(row[col] ?? "") : String(row[v] ?? "");
        }
        if (!templateValues.email) templateValues.email = toEmail;
        const safeFromEmail = fromEmail || "alerts@dessinfoundry.com";
        const safeReplyTo = replyTo || safeFromEmail;
        const safeSubject = applyPersonalization(subject, templateValues) || "Message from Unicorn";

        if (!useCustom && selectedTemplate) {
          return JSON.stringify({
            custRef: `bulk-${Date.now()}-${rowIdx + 1}`,
            toEmail,
            fromEmail: safeFromEmail,
            fromName: fromName || "Unicorn",
            replyTo: safeReplyTo,
            includeFooter: "no",
            subject: safeSubject,
            templateId: selectedTemplate.templateId,
            templateValues,
          });
        }

        if (!useCustom && presetRendered) {
          return JSON.stringify({
            custRef: `bulk-${Date.now()}-${rowIdx + 1}`,
            toEmail,
            fromEmail: safeFromEmail,
            fromName: fromName || "Unicorn",
            replyTo: safeReplyTo,
            includeFooter: "no",
            subject: safeSubject,
            html: applyPersonalization(presetRendered.html, templateValues),
            text: applyPersonalization(presetRendered.text, templateValues),
          });
        }

        return JSON.stringify({
          custRef: `bulk-${Date.now()}-${rowIdx + 1}`,
          toEmail,
          fromEmail: safeFromEmail,
          fromName: fromName || "Unicorn",
          replyTo: safeReplyTo,
          includeFooter: "no",
          subject: safeSubject,
          text: applyPersonalization(customBody, templateValues) || "Hello",
        });
      });

      let scheduledAt: string | null = null;
      if (mode === "automation" && autoKind === "schedule" && autoScheduleDate) {
        const dt = new Date(`${autoScheduleDate}T${autoScheduleTime || "09:00"}:00`);
        if (!Number.isNaN(dt.getTime()) && dt.getTime() > Date.now()) scheduledAt = dt.toISOString();
      }

      const res = await gateway("/panel/batches", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          filename: `${(fileName || "bulk-send").replace(/\.[^.]+$/, "")}.jsonl`,
          format: "jsonl",
          name: `Bulk · ${!useCustom && selectedTemplate ? templateLabel(selectedTemplate) : subject.slice(0, 32)}`,
          background: true,
          scheduledAt,
          content: lines.join("\n"),
        },
      });

      if (res.status === 200) {
        notify(
          scheduledAt
            ? `Bulk campaign scheduled for ${validRows.length} recipients!`
            : `Bulk send queued for ${validRows.length} recipients!`,
        );
        onSent();
      } else {
        notify((res.data as { error?: string })?.error ?? "Bulk send failed.");
      }
    } finally {
      setSending(false);
    }
  }

  const pageSize = 8;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(tablePage, totalPages);
  const pagedRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const STEPS: Array<{ id: Step; label: string }> = [
    { id: 1, label: "1. Template & Mode" },
    { id: 2, label: "2. Import List" },
    { id: 3, label: "3. Map Values" },
    { id: 4, label: "4. Preview & Send" },
  ];

  return (
    <div className="grid gap-5">
      {/* Stepper Header */}
      <section className="cb-pane p-4">
        <div className="grid gap-2 sm:grid-cols-4">
          {STEPS.map((item) => {
            const active = step === item.id;
            const done = step > item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStep(item.id)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold transition",
                  active
                    ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)] shadow-sm"
                    : done
                      ? "bg-emerald-500/15 text-emerald-700"
                      : "bg-[var(--cb-well)] cb-muted hover:text-[var(--cb-text)]",
                )}
              >
                {done && <Check size={15} />}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* STEP 1: Template / Standard vs Automation */}
      {step === 1 && (
        <section className="cb-pane grid gap-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-semibold tracking-[-0.02em]">Choose what you want to send</h2>
              <p className="cb-muted mt-1 text-sm">Pick a standard template/message or set up one of the 4 automation modes.</p>
            </div>
            <div className="inline-flex rounded-full bg-[var(--cb-well)] p-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => setMode("standard")}
                className={cn("rounded-full px-4 py-1.5 transition", mode === "standard" ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted")}
              >
                Standard / Template
              </button>
              <button
                type="button"
                onClick={() => setMode("automation")}
                className={cn("rounded-full px-4 py-1.5 transition", mode === "automation" ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted")}
              >
                Automation (4 options)
              </button>
            </div>
          </div>

          {mode === "automation" && (
            <div className="grid gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)]/40 p-4">
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {AUTO_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = autoKind === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAutoKind(opt.id)}
                      className={cn(
                        "rounded-xl border p-3.5 text-left transition",
                        active ? "border-[var(--cb-pill)] bg-[var(--cb-surface)] shadow-sm" : "border-[var(--cb-line)] hover:bg-[var(--cb-surface)]/70",
                      )}
                    >
                      <Icon size={17} className="mb-1.5" />
                      <p className="text-sm font-semibold">{opt.label}</p>
                      <p className="cb-muted mt-0.5 text-xs">{opt.hint}</p>
                    </button>
                  );
                })}
              </div>

              {(autoKind === "event" || autoKind === "behavior") && (
                <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
                  <span className="font-semibold">Wait before sending:</span>
                  <div className="grid grid-cols-[110px_160px] gap-2">
                    <input
                      type="number"
                      min={0}
                      className="cb-input h-9 text-xs"
                      value={autoDelayValue}
                      onChange={(e) => setAutoDelayValue(Math.max(0, Number(e.target.value) || 0))}
                    />
                    <select className="cb-input h-9 text-xs" value={autoDelayUnit} onChange={(e) => setAutoDelayUnit(e.target.value as "minutes" | "hours" | "days")}>
                      <option value="minutes">Minutes</option>
                      <option value="hours">Hours</option>
                      <option value="days">Days</option>
                    </select>
                  </div>
                </div>
              )}

              {autoKind === "schedule" && (
                <div className="grid gap-3 pt-1 sm:grid-cols-3">
                  <select className="cb-input h-9 text-xs" value={autoFrequency} onChange={(e) => setAutoFrequency(e.target.value as "once" | "daily" | "weekly" | "monthly")}>
                    <option value="once">Once on date</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                  <input type="date" className="cb-input h-9 text-xs" value={autoScheduleDate} onChange={(e) => setAutoScheduleDate(e.target.value)} />
                  <input type="time" className="cb-input h-9 text-xs" value={autoScheduleTime} onChange={(e) => setAutoScheduleTime(e.target.value)} />
                </div>
              )}
            </div>
          )}

          {/* Real Visual Template Gallery */}
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">Pick a template design</span>
              <button
                type="button"
                onClick={() => setUseCustom((v) => !v)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold transition",
                  useCustom ? "border-[var(--cb-pill)] bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)] bg-[var(--cb-well)]",
                )}
              >
                {useCustom ? "✓ Using custom message" : "Or write custom message"}
              </button>
            </div>

            {!useCustom && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {templates.map((tpl) => {
                  const selected = templateId === tpl.templateId;
                  return (
                    <button
                      key={tpl.templateId}
                      type="button"
                      onClick={() => {
                        setUseCustom(false);
                        setTemplateId(tpl.templateId);
                        setSubject(templateSubject(tpl));
                      }}
                      className={cn(
                        "group overflow-hidden rounded-2xl border bg-[var(--cb-surface)] text-left transition hover:-translate-y-0.5 hover:shadow-md",
                        selected ? "border-[var(--cb-pill)] ring-2 ring-[var(--cb-pill)]" : "border-[var(--cb-line)]",
                      )}
                    >
                      <span className="relative block h-40 overflow-hidden border-b border-[var(--cb-line)] bg-[#f4f4f5]">
                        <iframe
                          title={templateLabel(tpl)}
                          tabIndex={-1}
                          sandbox=""
                          srcDoc={previewHtml(tpl.html, tpl.text)}
                          className="pointer-events-none absolute left-1/2 top-0 h-[720px] w-[640px] origin-top border-0"
                          style={{ transform: "translateX(-50%) scale(0.4)" }}
                        />
                        {selected && (
                          <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-[var(--cb-pill)] text-[var(--cb-on-pill)] shadow">
                            <Check size={13} />
                          </span>
                        )}
                      </span>
                      <span className="block px-3 py-2.5">
                        <span className="block truncate text-xs font-semibold">{templateLabel(tpl)}</span>
                        <span className="cb-muted block truncate text-[11px]">{templateSubject(tpl)}</span>
                      </span>
                    </button>
                  );
                })}

                {LAYOUTS.slice(0, Math.max(0, 4 - templates.length)).map((layout) => {
                  const preset = presetDesign(layout.id);
                  const rendered = renderDesign(preset, { preview: true }).html;
                  const id = `preset_${layout.id}`;
                  const selected = templateId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setUseCustom(false);
                        setTemplateId(id);
                        setSubject(preset.subject);
                        setCustomBody(preset.body);
                      }}
                      className={cn(
                        "group overflow-hidden rounded-2xl border bg-[var(--cb-surface)] text-left transition hover:-translate-y-0.5 hover:shadow-md",
                        selected ? "border-[var(--cb-pill)] ring-2 ring-[var(--cb-pill)]" : "border-[var(--cb-line)]",
                      )}
                    >
                      <span className="relative block h-40 overflow-hidden border-b border-[var(--cb-line)] bg-[#f4f4f5]">
                        <iframe
                          title={layout.label}
                          tabIndex={-1}
                          sandbox=""
                          srcDoc={rendered}
                          className="pointer-events-none absolute left-1/2 top-0 h-[720px] w-[640px] origin-top border-0"
                          style={{ transform: "translateX(-50%) scale(0.4)" }}
                        />
                      </span>
                      <span className="block px-3 py-2.5">
                        <span className="block truncate text-xs font-semibold">{layout.label}</span>
                        <span className="cb-muted block truncate text-[11px]">Starter template</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <label className="grid gap-1.5 pt-1">
              <span className="text-sm font-semibold">Subject line</span>
              <input className="cb-input h-11 text-[14.5px]" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Hello {{name}}" />
            </label>
          </div>

          {useCustom && (
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold">Message body (use {"{{name}}"}, {"{{code}}"}, etc.)</span>
              <textarea
                className="cb-input min-h-[150px] text-[14.5px]"
                value={customBody}
                onChange={(e) => setCustomBody(e.target.value)}
              />
            </label>
          )}

          <div className="flex justify-end">
            <Button variant="ink" onClick={() => setStep(2)}>
              Next: Import List
              <ChevronRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 2: Import Recipient List */}
      {step === 2 && (
        <section className="cb-pane grid gap-4 p-5 sm:p-6">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em]">Import your recipient list</h2>
            <p className="cb-muted mt-1 text-sm">Upload an Excel (.xlsx) or CSV file with an <code>email</code> column and any custom columns like <code>name</code> or <code>code</code>.</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-[var(--cb-line-2)] bg-[var(--cb-well)]/50 p-5">
            <div className="flex items-center gap-3.5">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">
                <FileSpreadsheet size={22} />
              </span>
              <div>
                <p className="text-[15px] font-semibold">{fileName || "No file uploaded yet"}</p>
                <p className="cb-muted text-xs">
                  {rows.length > 0 ? `${validRows.length} valid recipients · ${columns.length} columns detected` : "Supports .xlsx and .csv files"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="cb-btn cb-btn-ink cursor-pointer">
                <Upload size={15} />
                {fileName ? "Change file" : "Upload Excel / CSV"}
                <input
                  type="file"
                  accept=".xlsx,.csv,.jsonl,.txt"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <a href={sampleCsvHref("personalized", 100)} download="bulk-sample-100.csv" className="cb-btn">
                Sample CSV (100 rows)
              </a>
            </div>
          </div>

          {fileError && <p className="text-sm text-[var(--cb-down)]">{fileError}</p>}

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="cb-muted">Click any cell below to edit values directly. Changes update Live Preview automatically.</span>
                <button
                  type="button"
                  onClick={() => {
                    const empty: RecipientRow = {};
                    for (const col of columns) empty[col] = "";
                    setRows((cur) => [...cur, empty]);
                    const nextPage = Math.ceil((rows.length + 1) / pageSize);
                    setTablePage(nextPage);
                  }}
                  className="cb-btn h-8 px-3 text-xs"
                >
                  <Plus size={13} />
                  Add row
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[var(--cb-line)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--cb-well)] text-[var(--cb-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">#</th>
                      {columns.slice(0, 6).map((c) => (
                        <th key={c} className="px-3 py-2 font-semibold">{c}</th>
                      ))}
                      <th className="w-10 px-2 py-2" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cb-line)]">
                    {pagedRows.map((row, idx) => {
                      const globalIndex = (safePage - 1) * pageSize + idx;
                      return (
                        <tr key={globalIndex} className="hover:bg-[var(--cb-well)]/30">
                          <td className="cb-muted px-3 py-1.5 tabular-nums">{globalIndex + 1}</td>
                          {columns.slice(0, 6).map((c) => (
                            <td key={c} className="min-w-[140px] px-1.5 py-1">
                              <input
                                type="text"
                                value={String(row[c] ?? "")}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setRows((cur) =>
                                    cur.map((r, rIdx) => (rIdx === globalIndex ? { ...r, [c]: nextVal } : r)),
                                  );
                                }}
                                className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-xs outline-none transition hover:border-[var(--cb-line)] focus:border-[var(--cb-pill)] focus:bg-[var(--cb-surface)]"
                              />
                            </td>
                          ))}
                          <td className="px-2 py-1 text-center">
                            <button
                              type="button"
                              onClick={() => setRows((cur) => cur.filter((_, rIdx) => rIdx !== globalIndex))}
                              className="grid h-7 w-7 place-items-center rounded-lg text-[var(--cb-muted)] hover:bg-[var(--cb-well)] hover:text-[var(--cb-down)]"
                              title="Remove row"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between text-xs">
                  <span className="cb-muted">Page {safePage} of {totalPages}</span>
                  <div className="flex gap-1.5">
                    <Button disabled={safePage <= 1} onClick={() => setTablePage((p) => p - 1)}>Prev</Button>
                    <Button disabled={safePage >= totalPages} onClick={() => setTablePage((p) => p + 1)}>Next</Button>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="flex justify-between pt-2">
            <Button onClick={() => setStep(1)}>
              <ChevronLeft size={16} /> Back
            </Button>
            <Button variant="ink" disabled={validRows.length === 0} onClick={() => setStep(3)}>
              Next: Map Values
              <ChevronRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 3: Map Values */}
      {step === 3 && (
        <section className="cb-pane grid gap-4 p-5 sm:p-6">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em]">Map your Excel columns to template values</h2>
            <p className="cb-muted mt-1 text-sm">Match each placeholder like <code>{"{{name}}"}</code> or <code>{"{{code}}"}</code> to the right column from your uploaded list.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {detectedVars.map((v) => (
              <div key={v} className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)]/40 px-4 py-3">
                <span className="rounded-lg bg-[var(--cb-surface)] px-2.5 py-1 font-mono text-xs font-bold">{`{{${v}}}`}</span>
                <select
                  className="cb-input h-9 max-w-[200px] text-xs"
                  value={resolvedMapping[v] ?? ""}
                  onChange={(e) => setMapping((cur) => ({ ...cur, [v]: e.target.value }))}
                >
                  <option value="">(Not mapped)</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-between pt-2">
            <Button onClick={() => setStep(2)}>
              <ChevronLeft size={16} /> Back
            </Button>
            <Button variant="ink" onClick={() => setStep(4)}>
              Next: Live Preview &amp; Send
              <ChevronRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 4: Live Preview & Send */}
      {step === 4 && (
        <section className="cb-pane grid gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-semibold tracking-[-0.02em]">Live preview before sending</h2>
              <p className="cb-muted mt-1 text-sm">
                Showing recipient {safeIdx + 1} of {validRows.length}: <strong>{activeRow ? recipientEmail(activeRow) : "—"}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full bg-[var(--cb-well)] p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice("desktop")}
                  className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold", previewDevice === "desktop" ? "bg-[var(--cb-surface)] shadow-sm" : "cb-muted")}
                >
                  <Monitor size={13} /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice("mobile")}
                  className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold", previewDevice === "mobile" ? "bg-[var(--cb-surface)] shadow-sm" : "cb-muted")}
                >
                  <Smartphone size={13} /> Mobile
                </button>
              </div>
              <Button disabled={safeIdx <= 0} onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}>
                <ChevronLeft size={14} /> Prev
              </Button>
              <Button disabled={safeIdx >= validRows.length - 1} onClick={() => setPreviewIdx((i) => Math.min(validRows.length - 1, i + 1))}>
                Next <ChevronRight size={14} />
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)]/50 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span><strong>Subject:</strong> {renderedSubject}</span>
              <span className="cb-muted"><strong>From:</strong> {fromName || "Unicorn"} &lt;{fromEmail}&gt;</span>
            </div>
            <div className="flex justify-center">
              <iframe
                title="Bulk Send Live Preview"
                sandbox=""
                srcDoc={renderedHtml}
                className={cn(
                  "h-[460px] rounded-2xl border border-[var(--cb-line)] bg-white shadow-md transition-all",
                  previewDevice === "mobile" ? "w-[375px] max-w-full" : "w-full",
                )}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button onClick={() => setStep(3)}>
              <ChevronLeft size={16} /> Back to Map Values
            </Button>
            <Button variant="ink" disabled={sending || validRows.length === 0} onClick={() => void sendBulk()}>
              <Send size={15} />
              {sending ? "Queueing..." : `Send to ${validRows.length} Recipients`}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
