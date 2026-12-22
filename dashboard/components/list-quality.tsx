"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, GitBranch, Plus, ShieldAlert, Wand2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { recipientEmail, type RecipientRow } from "@/lib/recipient-list";
import {
  checkRecipientList,
  findVariables,
  listColumns,
  resolveMapping,
  type VariableMapping,
} from "@/lib/personalization";

export function ListQuality({
  rows,
  content,
  mappingOverrides,
  fallbacks,
  onFallbackChange,
  removeInvalid,
  removeDuplicates,
  onRemoveInvalidChange,
  onRemoveDuplicatesChange,
  suppressedEmails,
  onInsert,
  columnsOverride,
}: {
  rows: RecipientRow[];
  content: string[];
  mappingOverrides: VariableMapping;
  fallbacks: Record<string, string>;
  onFallbackChange: (variable: string, value: string) => void;
  removeInvalid: boolean;
  removeDuplicates: boolean;
  onRemoveInvalidChange: (value: boolean) => void;
  onRemoveDuplicatesChange: (value: boolean) => void;
  suppressedEmails?: Set<string>;
  onInsert?: (text: string) => void;
  columnsOverride?: string[];
}) {
  const [conditionField, setConditionField] = useState("");
  const [conditionOperator, setConditionOperator] = useState("==");
  const [conditionValue, setConditionValue] = useState("");
  const [conditionText, setConditionText] = useState("");
  const [conditionElse, setConditionElse] = useState("");

  const check = useMemo(() => checkRecipientList(rows), [rows]);
  const columns = useMemo(() => columnsOverride ?? listColumns(rows), [rows, columnsOverride]);
  const used = useMemo(() => findVariables(...content), [content]);
  const mapping = useMemo(() => resolveMapping(used, columns, mappingOverrides), [used, columns, mappingOverrides]);
  const unmatched = rows.length ? used.filter((variable) => !mapping[variable] && !fallbacks[variable]) : [];
  const suppressed = suppressedEmails
    ? rows.filter((row) => suppressedEmails.has(recipientEmail(row).trim().toLowerCase())).length
    : 0;

  const emptyCounts = used
    .filter((variable) => mapping[variable])
    .map((variable) => ({
      variable,
      empty: rows.filter((row) => !(row[mapping[variable]!] ?? "").trim()).length,
    }))
    .filter((item) => item.empty > 0);

  const field = conditionField || columns.find((column) => /type|city|company/i.test(column)) || columns[0] || "customer_type";
  const condition = `{{#if ${field}${conditionOperator === "exists" ? "" : ` ${conditionOperator} ${conditionValue}`}}}${conditionText || "Content for matching recipients"}${
    conditionElse ? `{{else}}${conditionElse}` : ""
  }{{/if}}`;

  if (!rows.length && !used.length) return null;

  const issues = check.invalid.length + check.duplicates.length + unmatched.length;

  return (
    <section className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4" aria-label="List checks and personalization options">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
            {issues ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
          </span>
          <div>
            <h3 className="text-[15px] font-semibold">Check the list before sending</h3>
            <p className="cb-muted text-[12.5px]">Invalid addresses, duplicates, unmatched variables, fallback values, and conditional content.</p>
          </div>
        </div>
        <span
          className={cn(
            "rounded-full px-3 py-1 text-xs font-semibold",
            issues ? "border border-[var(--cb-down)] text-[var(--cb-down)]" : "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]",
          )}
        >
          {issues ? `${issues} ${issues === 1 ? "issue" : "issues"} to review` : "Ready to send"}
        </span>
      </div>

      {rows.length > 0 && (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {[
              { label: "Rows", value: check.total },
              { label: "Valid", value: check.valid },
              { label: "Invalid", value: check.invalid.length, warn: check.invalid.length > 0 },
              { label: "Duplicates", value: check.duplicates.length, warn: check.duplicates.length > 0 },
              { label: "Suppressed", value: suppressed },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-[var(--cb-well)] px-3 py-2.5 text-center">
                <p className={cn("text-xl font-semibold tabular-nums", item.warn && "text-[var(--cb-down)]")}>{item.value}</p>
                <p className="cb-muted text-[11.5px]">{item.label}</p>
              </div>
            ))}
          </div>

          {(check.invalid.length > 0 || check.duplicates.length > 0) && (
            <div className="grid gap-3 md:grid-cols-2">
              {check.invalid.length > 0 && (
                <div className="grid gap-2 rounded-xl border border-[var(--cb-line)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <XCircle size={14} className="text-[var(--cb-down)]" />
                      Invalid addresses
                    </p>
                    <label className="flex items-center gap-1.5 text-xs font-semibold">
                      <input type="checkbox" checked={removeInvalid} onChange={(event) => onRemoveInvalidChange(event.target.checked)} />
                      Skip them
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {check.invalid.slice(0, 8).map((item) => (
                      <span key={`${item.row}-${item.value}`} className="rounded-full border border-dashed border-[var(--cb-line-2)] px-2.5 py-1 text-xs">
                        Row {item.row}: {item.value}
                      </span>
                    ))}
                    {check.invalid.length > 8 && <span className="cb-muted self-center text-xs">+{check.invalid.length - 8} more</span>}
                  </div>
                </div>
              )}
              {check.duplicates.length > 0 && (
                <div className="grid gap-2 rounded-xl border border-[var(--cb-line)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Copy size={14} />
                      Duplicate addresses
                    </p>
                    <label className="flex items-center gap-1.5 text-xs font-semibold">
                      <input type="checkbox" checked={removeDuplicates} onChange={(event) => onRemoveDuplicatesChange(event.target.checked)} />
                      Send once
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {check.duplicates.slice(0, 8).map((item) => (
                      <span key={`${item.row}-${item.value}`} className="rounded-full border border-dashed border-[var(--cb-line-2)] px-2.5 py-1 text-xs">
                        Row {item.row}: {item.value}
                      </span>
                    ))}
                    {check.duplicates.length > 8 && <span className="cb-muted self-center text-xs">+{check.duplicates.length - 8} more</span>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {unmatched.length > 0 && (
        <div className="grid gap-2 rounded-xl border border-[var(--cb-down)] p-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--cb-down)]">
            <ShieldAlert size={15} />
            {unmatched.length === 1 ? "A variable has" : `${unmatched.length} variables have`} no matching column in the list
          </p>
          <div className="flex flex-wrap gap-1.5">
            {unmatched.map((variable) => (
              <span key={variable} className="rounded-full bg-[var(--cb-well)] px-2.5 py-1 font-mono text-xs">{`{{${variable}}}`}</span>
            ))}
          </div>
          <p className="cb-muted text-xs">Match each one to a column in the mapping table, or set a fallback value below. Otherwise the variable text stays in the email.</p>
        </div>
      )}

      {(used.length > 0 || Object.keys(fallbacks).length > 0) && (
        <div className="grid gap-2">
          <div className="flex items-center gap-2">
            <Wand2 size={15} />
            <p className="text-sm font-semibold">Fallback values</p>
          </div>
          <p className="cb-muted text-xs">
            Used when a recipient&apos;s value is empty. You can also write a fallback directly, for example <code className="font-mono">{`{{name|Customer}}`}</code>.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[...new Set([...used, ...Object.keys(fallbacks)])].map((variable) => {
              const empty = emptyCounts.find((item) => item.variable === variable)?.empty ?? 0;
              return (
                <label key={variable} className="flex items-center gap-2 rounded-xl bg-[var(--cb-well)] px-3 py-2">
                  <span className="w-32 shrink-0 truncate font-mono text-xs font-semibold">{`{{${variable}}}`}</span>
                  <input
                    className="cb-input h-8 min-w-0 flex-1 py-0 text-sm"
                    value={fallbacks[variable] ?? ""}
                    onChange={(event) => onFallbackChange(variable, event.target.value)}
                    placeholder={variable === "name" ? "Customer" : "Fallback value"}
                    aria-label={`Fallback for ${variable}`}
                  />
                  {empty > 0 && <span className="cb-muted shrink-0 text-[11px]">{empty} empty</span>}
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-3 rounded-xl border border-[var(--cb-line)] p-3">
        <div className="flex items-center gap-2">
          <GitBranch size={15} />
          <p className="text-sm font-semibold">Conditional content</p>
        </div>
        <p className="cb-muted text-xs">Show different text depending on a recipient&apos;s details, such as customer type.</p>
        <div className="grid gap-2 md:grid-cols-[1.1fr_0.9fr_1fr]">
          <select className="cb-input h-9 py-0 text-sm" value={field} onChange={(event) => setConditionField(event.target.value)} aria-label="Condition field">
            {[...new Set([...columns, ...used, field])].map((column) => (
              <option key={column} value={column}>
                {column}
              </option>
            ))}
          </select>
          <select className="cb-input h-9 py-0 text-sm" value={conditionOperator} onChange={(event) => setConditionOperator(event.target.value)} aria-label="Condition">
            <option value="==">is</option>
            <option value="!=">is not</option>
            <option value="contains">contains</option>
            <option value="exists">has a value</option>
          </select>
          <input
            className="cb-input h-9 py-0 text-sm"
            value={conditionValue}
            disabled={conditionOperator === "exists"}
            onChange={(event) => setConditionValue(event.target.value)}
            placeholder="Value, e.g. Business"
            aria-label="Condition value"
            list="condition-values"
          />
          <datalist id="condition-values">
            {[...new Set(rows.map((row) => row[field] ?? "").filter(Boolean))].slice(0, 30).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <input className="cb-input h-9 py-0 text-sm" value={conditionText} onChange={(event) => setConditionText(event.target.value)} placeholder="Text when the condition matches" aria-label="Text when condition matches" />
          <input className="cb-input h-9 py-0 text-sm" value={conditionElse} onChange={(event) => setConditionElse(event.target.value)} placeholder="Text otherwise (optional)" aria-label="Text otherwise" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-[var(--cb-well)] px-3 py-2 font-mono text-xs">{condition}</code>
          {onInsert && (
            <button
              type="button"
              className="cb-btn cb-btn-ink"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onInsert(condition)}
            >
              <Plus size={14} />
              Insert into message
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
