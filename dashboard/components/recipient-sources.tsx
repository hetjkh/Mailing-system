"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, FileSpreadsheet, Filter, Paperclip, Save, ShieldBan, Upload, Users } from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import { recipientEmail, type RecipientRow } from "@/lib/recipient-list";
import { listColumns } from "@/lib/personalization";
import {
  attachmentMatch,
  attachmentNames,
  contactToRow,
  detectAttachmentColumn,
  segmentMatches,
  type Contact,
  type RecipientFile,
  type SavedList,
  type Segment,
} from "@/lib/contacts";

export function RecipientSources({
  token,
  rows,
  fileName,
  sourceLabel,
  attachmentColumn,
  onAttachmentColumnChange,
  onLoadRows,
  onSaveList,
  onManage,
  suppressedEmails,
  excludeSuppressed,
  onExcludeSuppressedChange,
}: {
  token: string;
  rows: RecipientRow[];
  fileName: string;
  sourceLabel: string;
  attachmentColumn: string;
  onAttachmentColumnChange: (column: string) => void;
  onLoadRows: (rows: RecipientRow[], name: string, label: string) => void;
  onSaveList: () => void;
  onManage: (section: "lists" | "segments" | "files" | "suppression") => void;
  suppressedEmails: Set<string>;
  excludeSuppressed: boolean;
  onExcludeSuppressedChange: (value: boolean) => void;
}) {
  const [lists, setLists] = useState<SavedList[]>([]);
  const [listId, setListId] = useState("");
  const [segments, setSegments] = useState<Segment[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [segmentId, setSegmentId] = useState("");
  const [files, setFiles] = useState<RecipientFile[]>([]);

  useEffect(() => {
    if (!token) return;
    void gateway("/panel/contact-lists", { headers: { authorization: `Bearer ${token}` } }).then((res) => {
      setLists(((res.data as { lists?: SavedList[] })?.lists ?? []) as SavedList[]);
    });
    void gateway("/panel/recipient-files", { headers: { authorization: `Bearer ${token}` } }).then((res) => {
      setFiles(((res.data as { files?: RecipientFile[] })?.files ?? []) as RecipientFile[]);
    });
  }, [token, fileName]);

  useEffect(() => {
    if (!token) return;
    if (!sourceLabel) {
      setListId("");
      setSegmentId("");
      setContacts([]);
      setSegments([]);
      return;
    }
    const listName = sourceLabel.split(" · ")[0];
    const segmentName = sourceLabel.includes(" · ") ? sourceLabel.slice(sourceLabel.indexOf(" · ") + 3) : "";
    const list = lists.find((item) => item.name === listName);
    if (!list) return;
    void gateway(`/panel/contact-lists/${list.id}`, { headers: { authorization: `Bearer ${token}` } }).then((res) => {
      if (res.status !== 200) return;
      const data = res.data as { contacts: Contact[]; segments: Segment[] };
      setListId(list.id);
      setContacts(data.contacts);
      setSegments(data.segments);
      setSegmentId(segmentName ? data.segments.find((segment) => segment.name === segmentName)?.id ?? "" : "");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, sourceLabel, lists]);

  async function chooseList(id: string) {
    setListId(id);
    setSegmentId("");
    if (!id) {
      setContacts([]);
      setSegments([]);
      return;
    }
    const res = await gateway(`/panel/contact-lists/${id}`, { headers: { authorization: `Bearer ${token}` } });
    if (res.status !== 200) return;
    const data = res.data as { list: SavedList; contacts: Contact[]; segments: Segment[] };
    setContacts(data.contacts);
    setSegments(data.segments);
    onLoadRows(data.contacts.map(contactToRow), `${data.list.name}.csv`, data.list.name);
    onAttachmentColumnChange(detectAttachmentColumn(data.contacts.map(contactToRow)));
  }

  function chooseSegment(id: string) {
    setSegmentId(id);
    const list = lists.find((item) => item.id === listId);
    const segment = segments.find((item) => item.id === id);
    const selected = segment ? contacts.filter((contact) => segmentMatches(contact, segment)) : contacts;
    onLoadRows(selected.map(contactToRow), `${list?.name ?? "Saved list"}.csv`, segment ? `${list?.name ?? "Saved list"} · ${segment.name}` : list?.name ?? "Saved list");
  }

  const columns = listColumns(rows);
  const detected = detectAttachmentColumn(rows);
  const activeColumn = attachmentColumn === "__none" ? "" : attachmentColumn || detected;
  const match = useMemo(() => attachmentMatch(rows, activeColumn, files), [rows, activeColumn, files]);
  const suppressedCount = rows.filter((row) => suppressedEmails.has(recipientEmail(row).toLowerCase())).length;
  const savedAlready = lists.some((item) => item.name === fileName.replace(/\.[^.]+$/, "") || sourceLabel === item.name || sourceLabel.startsWith(`${item.name} · `));

  useEffect(() => {
    if (!attachmentColumn && detected) onAttachmentColumnChange(detected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detected]);

  return (
    <section className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4" aria-label="Saved lists, groups, and recipient attachments">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
            <Users size={18} />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold">Choose who receives this email</h3>
            <p className="cb-muted text-[12.5px]">Use a saved contact list, limit it to a group, and attach each person's own file.</p>
          </div>
        </div>
        <button type="button" className="text-sm font-semibold underline underline-offset-4" onClick={() => onManage("lists")}>
          Manage contacts
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="grid content-start gap-2 rounded-xl bg-[var(--cb-well)] p-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <FileSpreadsheet size={15} />
            Saved list
          </span>
          <select className="cb-input h-9 text-sm" value={listId} onChange={(event) => void chooseList(event.target.value)} aria-label="Saved contact list">
            <option value="">{lists.length ? "Choose a saved list" : "No saved lists yet"}</option>
            {lists.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.contactCount})
              </option>
            ))}
          </select>
          {rows.length > 0 && !savedAlready && (
            <button type="button" className="cb-btn justify-center" onClick={onSaveList}>
              <Save size={14} />
              Save this list for reuse
            </button>
          )}
        </div>

        <div className="grid content-start gap-2 rounded-xl bg-[var(--cb-well)] p-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Filter size={15} />
            Group or segment
          </span>
          <select className="cb-input h-9 text-sm" value={segmentId} disabled={!listId} onChange={(event) => chooseSegment(event.target.value)} aria-label="Segment">
            <option value="">{listId ? `Everyone in the list (${contacts.length})` : "Choose a saved list first"}</option>
            {segments.map((segment) => (
              <option key={segment.id} value={segment.id}>
                {segment.name} ({contacts.filter((contact) => segmentMatches(contact, segment)).length})
              </option>
            ))}
          </select>
          <button type="button" className="justify-self-start text-xs font-semibold underline underline-offset-4" onClick={() => onManage("segments")}>
            Create groups and segments
          </button>
        </div>

        <div className="grid content-start gap-2 rounded-xl bg-[var(--cb-well)] p-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Paperclip size={15} />
            File for each recipient
          </span>
          <select
            className="cb-input h-9 text-sm"
            value={attachmentColumn === "__none" ? "__none" : activeColumn}
            disabled={!rows.length}
            onChange={(event) => onAttachmentColumnChange(event.target.value)}
            aria-label="Attachment column"
          >
            <option value="__none">No per-recipient file</option>
            {columns.map((column) => (
              <option key={column} value={column}>
                Column: {column}
              </option>
            ))}
          </select>
          <button type="button" className="justify-self-start text-xs font-semibold underline underline-offset-4" onClick={() => onManage("files")}>
            <Upload size={12} className="mr-1 inline" />
            Upload recipient files ({files.length})
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cb-pill)] px-3 py-1.5 font-semibold text-[var(--cb-on-pill)]">
            <Users size={12} />
            {rows.filter((row) => recipientEmail(row)).length} recipients
            {sourceLabel ? ` · ${sourceLabel}` : ""}
          </span>
          {activeColumn && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cb-line)] px-3 py-1.5 font-semibold">
              {match.recipientsWithFiles - match.matched === 0 ? <Check size={12} /> : <Paperclip size={12} />}
              {match.matched} of {match.recipientsWithFiles} recipient files matched
            </span>
          )}
          {activeColumn &&
            match.missing.slice(0, 4).map((item) => (
              <span key={item.name} className="rounded-full border border-dashed border-[var(--cb-line-2)] px-3 py-1.5">
                Missing: {item.name}
              </span>
            ))}
          <label className={cn("ml-auto inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--cb-line)] px-3 py-1.5 font-semibold", suppressedCount > 0 && "")}>
            <input type="checkbox" checked={excludeSuppressed} onChange={(event) => onExcludeSuppressedChange(event.target.checked)} />
            <ShieldBan size={12} />
            Skip suppressed addresses ({suppressedCount})
          </label>
        </div>
      )}

      {activeColumn && rows.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {rows
            .filter((row) => attachmentNames(row[activeColumn] ?? "").length)
            .slice(0, 8)
            .map((row, index) => {
              const names = attachmentNames(row[activeColumn] ?? "");
              const ok = names.every((name) => files.some((file) => file.name.toLowerCase() === name.toLowerCase()));
              return (
                <div key={index} className="grid min-w-44 shrink-0 gap-1 rounded-xl border border-[var(--cb-line)] px-3 py-2">
                  <span className="truncate text-xs font-semibold">{recipientEmail(row)}</span>
                  <span className="flex items-center gap-1.5 truncate text-xs">
                    <Paperclip size={11} />
                    <span className="truncate">{names.join(", ")}</span>
                    {ok ? <Check size={12} aria-label="File available" /> : <span className="cb-muted">missing</span>}
                  </span>
                </div>
              );
            })}
        </div>
      )}
    </section>
  );
}
