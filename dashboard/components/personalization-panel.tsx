"use client";

import { useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, FileSpreadsheet, Plus, Upload, X } from "lucide-react";
import { readRecipientFile, recipientEmail, type RecipientRow } from "@/lib/recipient-list";
import {
  columnsAsVariables,
  defaultVariables,
  listColumns,
  type VariableInfo,
  type VariableMapping,
} from "@/lib/personalization";

export type InsertTarget = "subject" | "message" | "fromName";

export function PersonalizationPanel({
  rows,
  fileName,
  error,
  onLoad,
  onClear,
  variables,
  mapping,
  onMappingChange,
  customVariables,
  onAddCustomVariable,
  onInsert,
  insertTarget,
  onInsertTargetChange,
  previewIndex,
  onPreviewIndexChange,
  previewValues,
  showFromName,
}: {
  rows: RecipientRow[];
  fileName: string;
  error: string;
  onLoad: (file: File) => void;
  onClear: () => void;
  variables: string[];
  mapping: VariableMapping;
  onMappingChange: (variable: string, column: string) => void;
  customVariables: string[];
  onAddCustomVariable: (name: string) => void;
  onInsert: (token: string) => void;
  insertTarget: InsertTarget;
  onInsertTargetChange: (target: InsertTarget) => void;
  previewIndex: number;
  onPreviewIndexChange: (index: number) => void;
  previewValues: Record<string, string>;
  showFromName?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [customName, setCustomName] = useState("");
  const [showMapping, setShowMapping] = useState(true);
  const columns = listColumns(rows);
  const columnVariables = columns.length ? columnsAsVariables(columns) : defaultVariables();
  const chips: VariableInfo[] = [...columnVariables];
  for (const name of customVariables) {
    const key = name.trim();
    if (!key || chips.some((chip) => chip.key.toLowerCase() === key.toLowerCase())) continue;
    chips.push({ key, token: `{{${key}}}`, column: "", label: key });
  }
  const recipients = rows.filter((row) => recipientEmail(row));
  const current = recipients[Math.min(previewIndex, Math.max(0, recipients.length - 1))];
  const unmapped = variables.filter((variable) => !mapping[variable]);

  function addCustom() {
    const name = customName.trim().replace(/[{}]/g, "");
    if (!name) return;
    onAddCustomVariable(name);
    onInsert(`{{${name}}}`);
    setCustomName("");
  }

  return (
    <section className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4" aria-label="Personalize with variables">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
            <FileSpreadsheet size={18} />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold">Personalize for each recipient</h3>
            <p className="cb-muted text-[12.5px]">
              Upload an Excel list with columns such as name, company name, and price. Each person receives their own values.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="cb-btn cursor-pointer">
            <Upload size={15} />
            {rows.length ? "Replace Excel list" : "Upload Excel list"}
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onLoad(file);
                event.target.value = "";
              }}
            />
          </label>
          <a
            className="text-sm font-semibold underline underline-offset-4"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(
              "email,name,company name,price\nalex@example.com,Alex,Northwind Traders,1200\nsam@example.com,Sam,Contoso,850\n",
            )}`}
            download="personalized-list-sample.csv"
          >
            Sample list
          </a>
        </div>
      </div>

      {fileName && (
        <div className="cb-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm">
          <span>
            <span className="font-semibold">{fileName}</span>
            <span className="cb-muted"> · {recipients.length} {recipients.length === 1 ? "recipient" : "recipients"} · {columns.length} columns</span>
          </span>
          <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold" onClick={onClear}>
            <X size={14} />
            Remove list
          </button>
        </div>
      )}
      {error && <p className="text-sm text-[var(--cb-down)]">{error}</p>}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">Insert a variable</p>
          <label className="flex items-center gap-2 text-xs">
            <span className="cb-muted">Insert into</span>
            <select
              className="cb-input h-8 w-auto py-0 text-xs"
              value={insertTarget}
              onChange={(event) => onInsertTargetChange(event.target.value as InsertTarget)}
              aria-label="Where to insert the variable"
            >
              <option value="message">Message</option>
              <option value="subject">Subject</option>
              {showFromName && <option value="fromName">Sender name</option>}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {chips.map((chip) => {
            const matched = rows.length > 0 && Boolean(mapping[chip.key] || chip.column);
            return (
              <button
                key={`${chip.key}-${chip.column}`}
                type="button"
                title={chip.column ? `From the column “${chip.column}”` : "Click to insert"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onInsert(chip.token)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cb-line)] bg-[var(--cb-surface)] px-3 py-1.5 font-mono text-xs font-semibold hover:bg-[var(--cb-well)]"
              >
                {chip.token}
                {rows.length > 0 && matched && <Check size={12} aria-label="Matched to a column" />}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="cb-input h-9 max-w-56 text-sm"
            value={customName}
            onChange={(event) => setCustomName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addCustom();
              }
            }}
            placeholder="Custom variable, e.g. invoice_no"
            aria-label="Custom variable name"
          />
          <button type="button" className="cb-btn" onClick={addCustom} disabled={!customName.trim()}>
            <Plus size={14} />
            Add variable
          </button>
        </div>
        {!rows.length && (
          <p className="cb-faint text-xs">Upload a list to match these variables with its columns automatically.</p>
        )}
      </div>

      {rows.length > 0 && (
        <div className="grid gap-3">
          <button
            type="button"
            className="flex items-center justify-between text-left text-sm font-semibold"
            onClick={() => setShowMapping((value) => !value)}
            aria-expanded={showMapping}
          >
            <span>Column mapping</span>
            <span className="cb-muted text-xs font-medium">
              {unmapped.length
                ? `${unmapped.length} ${unmapped.length === 1 ? "variable needs" : "variables need"} a column`
                : "All variables in this email are matched"}
            </span>
          </button>
          {showMapping && (
            <div className="overflow-hidden rounded-xl border border-[var(--cb-line)]">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
                    <th className="px-3 py-2 font-semibold">Variable</th>
                    <th className="px-3 py-2 font-semibold">Excel column</th>
                    <th className="px-3 py-2 font-semibold">Value for preview recipient</th>
                  </tr>
                </thead>
                <tbody>
                  {(variables.length ? variables : columnVariables.map((item) => item.key)).map((variable) => {
                    const column = mapping[variable] ?? "";
                    return (
                      <tr key={variable} className="border-t border-[var(--cb-line)]">
                        <td className="px-3 py-2 font-mono text-xs font-semibold">{`{{${variable}}}`}</td>
                        <td className="px-3 py-2">
                          <select
                            className="cb-input h-8 py-0 text-xs"
                            value={column}
                            onChange={(event) => onMappingChange(variable, event.target.value)}
                            aria-label={`Column for ${variable}`}
                          >
                            <option value="">Not matched</option>
                            {columns.map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          {column ? (
                            <span>{previewValues[variable] || <span className="cb-faint">Empty</span>}</span>
                          ) : (
                            <span className="text-[var(--cb-down)]">Choose a column</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="cb-faint text-xs">
            Columns are matched to variables automatically. Change a column here if a variable should use different data.
          </p>
        </div>
      )}

      {recipients.length > 0 && current && (
        <div className="cb-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2">
          <p className="text-sm">
            <span className="cb-muted">Preview for </span>
            <span className="font-semibold">{recipientEmail(current)}</span>
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous recipient"
              className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-surface)] disabled:opacity-30"
              disabled={previewIndex <= 0}
              onClick={() => onPreviewIndexChange(previewIndex - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <span className="min-w-16 text-center text-xs font-semibold">
              {Math.min(previewIndex, recipients.length - 1) + 1} of {recipients.length}
            </span>
            <button
              type="button"
              aria-label="Next recipient"
              className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-surface)] disabled:opacity-30"
              disabled={previewIndex >= recipients.length - 1}
              onClick={() => onPreviewIndexChange(previewIndex + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="cb-scroll max-h-56 overflow-auto rounded-xl border border-[var(--cb-line)]">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
                <th className="px-3 py-2 font-semibold">#</th>
                {columns.map((column) => (
                  <th key={column} className="whitespace-nowrap px-3 py-2 font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 100).map((row, index) => (
                <tr
                  key={index}
                  className={`border-t border-[var(--cb-line)] ${current === row ? "bg-[var(--cb-well)]" : ""}`}
                >
                  <td className="cb-muted px-3 py-1.5">{index + 1}</td>
                  {columns.map((column) => (
                    <td key={column} className="whitespace-nowrap px-3 py-1.5">
                      {row[column]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
