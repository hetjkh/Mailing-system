"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Check,
  Download,
  FileSpreadsheet,
  Filter,
  Layers,
  Mail,
  Paperclip,
  Pencil,
  Plus,
  Save,
  Search,
  Send,
  ShieldBan,
  Tag,
  Trash2,
  Upload,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { gateway } from "@/lib/api";
import { cn } from "@/lib/utils";
import { readRecipientFile, type RecipientRow } from "@/lib/recipient-list";
import {
  OPERATOR_LABELS,
  attachmentMatch,
  contactToRow,
  detectAttachmentColumn,
  downloadText,
  fieldValue,
  formatBytes,
  formatWhen,
  groupValues,
  rowsToCsv,
  segmentMatches,
  type Contact,
  type RecipientFile,
  type SavedList,
  type Segment,
  type SegmentRule,
} from "@/lib/contacts";

type Section = "lists" | "segments" | "tags" | "files" | "suppression";

type SuppressionRow = { email: string; reason: string; created_at: string };

const SECTIONS: { id: Section; label: string; hint: string; icon: typeof Users }[] = [
  { id: "lists", label: "Saved lists", hint: "Reuse uploaded lists", icon: FileSpreadsheet },
  { id: "segments", label: "Groups & segments", hint: "Send to part of a list", icon: Filter },
  { id: "tags", label: "Tags & fields", hint: "Labels and extra details", icon: Tag },
  { id: "files", label: "Recipient files", hint: "A different file for each person", icon: Paperclip },
  { id: "suppression", label: "Suppression", hint: "Unsubscribed and blocked", icon: ShieldBan },
];

const PAGE_SIZE = 25;

function headers(token: string) {
  return { authorization: `Bearer ${token}` };
}

function errorOf(data: unknown, fallback: string) {
  return (data as { error?: string } | null)?.error ?? fallback;
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result ?? "");
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function ContactsPanel({
  token,
  section: initialSection,
  notify,
  onUseList,
  pendingSave,
  onPendingSaveHandled,
}: {
  token: string;
  section?: Section;
  notify: (message: string) => void;
  onUseList: (rows: RecipientRow[], name: string, segmentName: string) => void;
  pendingSave?: { rows: RecipientRow[]; name: string } | null;
  onPendingSaveHandled?: () => void;
}) {
  const [section, setSection] = useState<Section>(initialSection ?? "lists");
  const [lists, setLists] = useState<SavedList[]>([]);
  const [listId, setListId] = useState("");
  const [listName, setListName] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [files, setFiles] = useState<RecipientFile[]>([]);
  const [suppression, setSuppression] = useState<SuppressionRow[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  async function loadLists(prefer?: string) {
    const res = await gateway("/panel/contact-lists", { headers: headers(token) });
    const next = ((res.data as { lists?: SavedList[] })?.lists ?? []) as SavedList[];
    setLists(next);
    const chosen = prefer && next.some((item) => item.id === prefer) ? prefer : listId && next.some((item) => item.id === listId) ? listId : next[0]?.id ?? "";
    if (chosen) await loadList(chosen);
    else {
      setListId("");
      setContacts([]);
      setSegments([]);
      setColumns([]);
    }
  }

  async function loadList(id: string) {
    const res = await gateway(`/panel/contact-lists/${id}`, { headers: headers(token) });
    if (res.status !== 200) return;
    const data = res.data as { list: SavedList; contacts: Contact[]; segments: Segment[] };
    setListId(id);
    setListName(data.list.name);
    setColumns(data.list.columns);
    setContacts(data.contacts);
    setSegments(data.segments);
  }

  async function loadFiles() {
    const res = await gateway("/panel/recipient-files", { headers: headers(token) });
    setFiles(((res.data as { files?: RecipientFile[] })?.files ?? []) as RecipientFile[]);
  }

  async function loadSuppression() {
    const res = await gateway("/panel/suppression", { headers: headers(token) });
    setSuppression(((res.data as { suppression?: SuppressionRow[] })?.suppression ?? []) as SuppressionRow[]);
  }

  useEffect(() => {
    void loadLists();
    void loadFiles();
    void loadSuppression();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  async function saveRows(rows: RecipientRow[], name: string, sourceFile: string) {
    setError("");
    setWorking(true);
    const res = await gateway("/panel/contact-lists", {
      headers: headers(token),
      body: { name, sourceFile, rows, columns: Object.keys(rows[0] ?? {}) },
    });
    setWorking(false);
    if (res.status !== 200) {
      setError(errorOf(res.data, "Could not save the list"));
      return null;
    }
    const data = res.data as { id: string; saved: number; skipped: number };
    setMessage(`Saved “${name}” with ${data.saved} contacts${data.skipped ? `. ${data.skipped} rows without a valid email were skipped` : ""}.`);
    notify(`Saved contact list “${name}”`);
    await loadLists(data.id);
    return data.id;
  }

  useEffect(() => {
    if (!pendingSave) return;
    void saveRows(pendingSave.rows, pendingSave.name, pendingSave.name).finally(() => onPendingSaveHandled?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSave]);

  const tagCount = useMemo(() => new Set(contacts.flatMap((contact) => contact.tags.map((tag) => tag.toLowerCase()))).size, [contacts]);
  const allRows = useMemo(() => contacts.map(contactToRow), [contacts]);
  const attachmentColumn = detectAttachmentColumn(allRows);
  const fileMatch = attachmentMatch(allRows, attachmentColumn, files);

  const summary = [
    { label: "Saved lists", value: lists.length, icon: FileSpreadsheet, section: "lists" as Section },
    { label: "Contacts in this list", value: contacts.length, icon: Users, section: "tags" as Section },
    { label: "Segments", value: segments.length, icon: Filter, section: "segments" as Section },
    { label: "Tags", value: tagCount, icon: Tag, section: "tags" as Section },
    { label: "Recipient files", value: files.length, icon: Paperclip, section: "files" as Section },
    { label: "Suppressed", value: suppression.length, icon: ShieldBan, section: "suppression" as Section },
  ];

  return (
    <div className="grid gap-5">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {summary.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setSection(item.section)}
              className="grid gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4 text-left transition hover:-translate-y-0.5 hover:shadow-[0_12px_30px_-18px_rgba(0,0,0,.35)]"
            >
              <span className="flex items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--cb-well)]">
                  <Icon size={17} />
                </span>
                <span className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums">{item.value.toLocaleString()}</span>
              </span>
              <span className="cb-muted text-[12.5px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </section>

      <nav aria-label="Recipient management" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {SECTIONS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setSection(item.id)}
              className={cn(
                "flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition",
                active
                  ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"
                  : "border-[var(--cb-line)] bg-[var(--cb-surface)] hover:bg-[var(--cb-well)]",
              )}
            >
              <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", active ? "bg-white/10" : "bg-[var(--cb-well)]")}>
                <Icon size={17} />
              </span>
              <span className="grid min-w-0">
                <span className="truncate text-sm font-semibold">{item.label}</span>
                <span className={cn("truncate text-xs", active ? "opacity-70" : "cb-muted")}>{item.hint}</span>
              </span>
            </button>
          );
        })}
      </nav>

      {(message || error) && (
        <div
          role="status"
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            error ? "border-[var(--cb-down)] text-[var(--cb-down)]" : "border-[var(--cb-line)] bg-[var(--cb-well)]",
          )}
        >
          <span>{error || message}</span>
          <button type="button" aria-label="Dismiss" onClick={() => { setMessage(""); setError(""); }}>
            <X size={15} />
          </button>
        </div>
      )}

      {section !== "suppression" && section !== "files" && lists.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="cb-muted text-sm">Working with</span>
          {lists.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void loadList(item.id)}
              className={cn("cb-btn", item.id === listId && "cb-btn-ink")}
            >
              {item.name}
              <span className="opacity-70">{item.contactCount}</span>
            </button>
          ))}
        </div>
      )}

      {section === "lists" && (
        <ListsSection
          lists={lists}
          listId={listId}
          working={working}
          onSelect={(id) => void loadList(id)}
          onUpload={async (file) => {
            try {
              const parsed = await readRecipientFile(file);
              if (!parsed.rows.length) {
                setError(parsed.format === "jsonl" ? "Save JSONL lists from Campaigns after they are read as rows, or upload Excel or CSV." : "The file has no rows.");
                return;
              }
              await saveRows(parsed.rows, file.name.replace(/\.[^.]+$/, ""), file.name);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "Could not read the file");
            }
          }}
          onRename={async (id, name) => {
            const res = await gateway(`/panel/contact-lists/${id}`, { method: "PUT", headers: headers(token), body: { name } });
            if (res.status !== 200) setError(errorOf(res.data, "Could not rename the list"));
            else await loadLists(id);
          }}
          onDelete={async (id) => {
            await gateway(`/panel/contact-lists/${id}`, { method: "DELETE", headers: headers(token) });
            setMessage("Contact list deleted.");
            await loadLists();
          }}
          onExport={async (item) => {
            const res = await gateway(`/panel/contact-lists/${item.id}`, { headers: headers(token) });
            const data = res.data as { contacts?: Contact[] };
            downloadText(`${item.name}.csv`, rowsToCsv((data.contacts ?? []).map(contactToRow)));
          }}
          onUse={async (item) => {
            const res = await gateway(`/panel/contact-lists/${item.id}`, { headers: headers(token) });
            const data = res.data as { contacts?: Contact[] };
            onUseList((data.contacts ?? []).map(contactToRow), item.name, "");
          }}
        />
      )}

      {section === "segments" && (
        <SegmentsSection
          listId={listId}
          listName={listName}
          columns={columns}
          contacts={contacts}
          segments={segments}
          onSave={async (segment) => {
            const res = await gateway("/panel/segments", { headers: headers(token), body: { ...segment, listId } });
            if (res.status !== 200) {
              setError(errorOf(res.data, "Could not save the segment"));
              return;
            }
            setMessage(`Segment “${segment.name}” saved.`);
            await loadList(listId);
            await loadLists(listId);
          }}
          onDelete={async (segment) => {
            await gateway(`/panel/segments/${segment.id}`, { method: "DELETE", headers: headers(token) });
            await loadList(listId);
          }}
          onUse={(segment, matched) => onUseList(matched.map(contactToRow), listName, segment.name)}
          onOpenLists={() => setSection("lists")}
        />
      )}

      {section === "tags" && (
        <TagsSection
          listId={listId}
          listName={listName}
          columns={columns}
          contacts={contacts}
          onChanged={async () => {
            if (listId) await loadList(listId);
          }}
          token={token}
          setError={setError}
          setMessage={setMessage}
          onOpenLists={() => setSection("lists")}
        />
      )}

      {section === "files" && (
        <FilesSection
          files={files}
          lists={lists}
          listName={listName}
          rows={allRows}
          attachmentColumn={attachmentColumn}
          match={fileMatch}
          token={token}
          onChanged={loadFiles}
          setError={setError}
          setMessage={setMessage}
          onUseList={() => onUseList(allRows, listName, "")}
        />
      )}

      {section === "suppression" && (
        <SuppressionSection
          rows={suppression}
          token={token}
          onChanged={setSuppression}
          setError={setError}
          setMessage={setMessage}
        />
      )}
    </div>
  );
}

function Card({ title, hint, action, children, icon: Icon }: { title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode; icon?: typeof Users }) {
  return (
    <section className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {Icon && (
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">
              <Icon size={17} />
            </span>
          )}
          <div>
            <h2 className="text-[16px] font-semibold">{title}</h2>
            {hint && <p className="cb-muted mt-0.5 text-[12.5px]">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ icon: Icon, title, hint, children }: { icon: typeof Users; title: string; hint: string; children?: React.ReactNode }) {
  return (
    <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-[var(--cb-line-2)] px-4 py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--cb-well)]">
        <Icon size={21} />
      </span>
      <p className="text-sm font-semibold">{title}</p>
      <p className="cb-muted max-w-md text-[13px]">{hint}</p>
      {children}
    </div>
  );
}

function ListsSection({
  lists,
  listId,
  working,
  onSelect,
  onUpload,
  onRename,
  onDelete,
  onExport,
  onUse,
}: {
  lists: SavedList[];
  listId: string;
  working: boolean;
  onSelect: (id: string) => void;
  onUpload: (file: File) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onExport: (item: SavedList) => Promise<void>;
  onUse: (item: SavedList) => Promise<void>;
}) {
  const [dragging, setDragging] = useState(false);
  const [renaming, setRenaming] = useState("");
  const [renameValue, setRenameValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");

  return (
    <div className="grid gap-5">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void onUpload(file);
        }}
        className={cn(
          "grid items-center gap-4 rounded-2xl border border-dashed p-5 transition md:grid-cols-[auto_1fr_auto]",
          dragging ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line-2)] bg-[var(--cb-surface)]",
        )}
      >
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">
          <Upload size={22} />
        </span>
        <div>
          <p className="text-[16px] font-semibold">Save an Excel list for later</p>
          <p className="cb-muted text-[13px]">
            Drop an Excel (.xlsx) or CSV file here. It is stored with all of its columns, so you can reuse it without uploading it again.
            Columns such as company, city, tags, and attachment become available for groups and personalization.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="cb-btn cb-btn-ink cursor-pointer">
            <FileSpreadsheet size={15} />
            {working ? "Saving…" : "Upload and save"}
            <input
              type="file"
              className="sr-only"
              accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void onUpload(file);
                event.target.value = "";
              }}
            />
          </label>
          <a
            className="text-sm font-semibold underline underline-offset-4"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(
              "email,name,company,city,customer type,tags,attachment\nalex@example.com,Alex,Northwind Traders,Riyadh,Business,vip,invoice-alex.pdf\nsam@example.com,Sam,Contoso,Jeddah,Retail,newsletter,invoice-sam.pdf\njordan@example.com,Jordan,Northwind Traders,Riyadh,Retail,vip;newsletter,invoice-jordan.pdf\n",
            )}`}
            download="contacts-sample.csv"
          >
            Sample list
          </a>
        </div>
      </div>

      {lists.length === 0 ? (
        <EmptyState icon={FileSpreadsheet} title="No saved lists yet" hint="Upload a list above. It will stay here and can be selected in Compose and Campaigns." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {lists.map((item) => {
            const selected = item.id === listId;
            return (
              <article
                key={item.id}
                className={cn(
                  "grid gap-4 rounded-2xl border bg-[var(--cb-surface)] p-4 transition",
                  selected ? "border-[var(--cb-primary)] shadow-[0_0_0_1px_var(--cb-primary)]" : "border-[var(--cb-line)]",
                )}
              >
                <div className="flex items-start gap-3">
                  <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", selected ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "bg-[var(--cb-well)]")}>
                    <FileSpreadsheet size={19} />
                  </span>
                  <div className="min-w-0 flex-1">
                    {renaming === item.id ? (
                      <form
                        className="flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void onRename(item.id, renameValue).then(() => setRenaming(""));
                        }}
                      >
                        <input className="cb-input h-8 text-sm" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} aria-label="List name" autoFocus />
                        <button type="submit" className="cb-btn cb-btn-ink h-8 px-2" aria-label="Save name">
                          <Check size={14} />
                        </button>
                      </form>
                    ) : (
                      <button type="button" className="block max-w-full truncate text-left text-[15px] font-semibold" onClick={() => onSelect(item.id)}>
                        {item.name}
                      </button>
                    )}
                    <p className="cb-muted truncate text-xs">
                      {item.sourceFile ? `${item.sourceFile} · ` : ""}Updated {formatWhen(item.updatedAt)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[var(--cb-well)] px-2 py-2">
                    <p className="text-lg font-semibold tabular-nums">{item.contactCount.toLocaleString()}</p>
                    <p className="cb-muted text-[11px]">Contacts</p>
                  </div>
                  <div className="rounded-xl bg-[var(--cb-well)] px-2 py-2">
                    <p className="text-lg font-semibold tabular-nums">{item.columns.length}</p>
                    <p className="cb-muted text-[11px]">Columns</p>
                  </div>
                  <div className="rounded-xl bg-[var(--cb-well)] px-2 py-2">
                    <p className="text-lg font-semibold tabular-nums">{item.segmentCount}</p>
                    <p className="cb-muted text-[11px]">Segments</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {item.columns.slice(0, 6).map((column) => (
                    <span key={column} className="rounded-full border border-[var(--cb-line)] px-2.5 py-1 font-mono text-[11px]">
                      {`{{${column.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}}}`}
                    </span>
                  ))}
                  {item.columns.length > 6 && <span className="cb-muted self-center text-[11px]">+{item.columns.length - 6} more</span>}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--cb-line)] pt-3">
                  <button type="button" className="cb-btn cb-btn-ink" onClick={() => void onUse(item)}>
                    <Send size={14} />
                    Use in Compose
                  </button>
                  <button type="button" className="cb-btn" onClick={() => onSelect(item.id)}>
                    <Users size={14} />
                    Open
                  </button>
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]" title="Download CSV" aria-label={`Download ${item.name}`} onClick={() => void onExport(item)}>
                      <Download size={15} />
                    </button>
                    <button
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]"
                      title="Rename"
                      aria-label={`Rename ${item.name}`}
                      onClick={() => {
                        setRenaming(item.id);
                        setRenameValue(item.name);
                      }}
                    >
                      <Pencil size={15} />
                    </button>
                    {confirmDelete === item.id ? (
                      <button type="button" className="cb-btn h-8 text-[var(--cb-down)]" onClick={() => void onDelete(item.id).then(() => setConfirmDelete(""))}>
                        Confirm delete
                      </button>
                    ) : (
                      <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]" title="Delete" aria-label={`Delete ${item.name}`} onClick={() => setConfirmDelete(item.id)}>
                        <Trash2 size={15} />
                      </button>
                    )}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SegmentsSection({
  listId,
  listName,
  columns,
  contacts,
  segments,
  onSave,
  onDelete,
  onUse,
  onOpenLists,
}: {
  listId: string;
  listName: string;
  columns: string[];
  contacts: Contact[];
  segments: Segment[];
  onSave: (segment: { id?: string; name: string; matchMode: "all" | "any"; rules: SegmentRule[] }) => Promise<void>;
  onDelete: (segment: Segment) => Promise<void>;
  onUse: (segment: Segment, matched: Contact[]) => void;
  onOpenLists: () => void;
}) {
  const fields = useMemo(() => {
    const names = ["email", ...columns.filter((column) => column.toLowerCase() !== "email")];
    if (!names.includes("tags")) names.push("tags");
    return [...new Set(names)];
  }, [columns]);
  const suggested = fields.find((field) => /company|city|customer|type/i.test(field)) ?? fields.find((field) => field !== "email") ?? "email";
  const [groupField, setGroupField] = useState(suggested);
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [matchMode, setMatchMode] = useState<"all" | "any">("all");
  const [rules, setRules] = useState<SegmentRule[]>([{ field: suggested, operator: "equals", value: "" }]);
  const [confirmDelete, setConfirmDelete] = useState("");

  useEffect(() => {
    setGroupField(suggested);
    setRules([{ field: suggested, operator: "equals", value: "" }]);
    setName("");
    setEditingId("");
  }, [listId, suggested]);

  if (!listId) {
    return (
      <EmptyState icon={Filter} title="Save a contact list first" hint="Segments divide the contacts in a saved list into groups.">
        <button type="button" className="cb-btn cb-btn-ink mt-2" onClick={onOpenLists}>
          Go to saved lists
        </button>
      </EmptyState>
    );
  }

  const groups = groupValues(contacts, groupField);
  const largest = Math.max(1, ...groups.map((group) => group.count));
  const draft = { matchMode, rules };
  const matching = contacts.filter((contact) => segmentMatches(contact, draft));
  const percent = contacts.length ? Math.round((matching.length / contacts.length) * 100) : 0;

  function groupBy(value: string) {
    const label = value === "(empty)" ? "" : value;
    setRules([{ field: groupField, operator: value === "(empty)" ? "empty" : "equals", value: label }]);
    setMatchMode("all");
    setEditingId("");
    setName(`${groupField === "tags" ? "Tagged" : groupField}: ${value}`);
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <Card
        icon={Layers}
        title={`Groups in “${listName}”`}
        hint="Pick a column to see how contacts are divided. Click a group to turn it into a segment."
        action={
          <label className="flex items-center gap-2 text-sm">
            <span className="cb-muted">Group by</span>
            <select className="cb-input h-9 w-auto py-0 text-sm" value={groupField} onChange={(event) => setGroupField(event.target.value)}>
              {fields.map((field) => (
                <option key={field} value={field}>
                  {field}
                </option>
              ))}
            </select>
          </label>
        }
      >
        <div className="grid gap-2">
          {groups.slice(0, 12).map((group) => (
            <button
              key={group.label}
              type="button"
              onClick={() => groupBy(group.label)}
              className="group grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-[var(--cb-well)]"
            >
              <span className="truncate text-sm font-medium">{group.label}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-[var(--cb-well)]">
                <span
                  className="block h-full rounded-full bg-[var(--cb-pill)] transition-all group-hover:opacity-80"
                  style={{ width: `${Math.max(3, (group.count / largest) * 100)}%` }}
                />
              </span>
              <span className="w-12 text-right text-sm font-semibold tabular-nums">{group.count}</span>
            </button>
          ))}
          {groups.length > 12 && <p className="cb-muted text-xs">Showing the 12 largest of {groups.length} groups.</p>}
          {!groups.length && <p className="cb-muted text-sm">This list has no contacts.</p>}
        </div>
      </Card>

      <Card
        icon={Filter}
        title={editingId ? "Edit segment" : "Build a segment"}
        hint="Combine conditions to choose exactly who receives the email."
        action={
          <div className="inline-flex rounded-full bg-[var(--cb-well)] p-1 text-xs font-semibold">
            {(["all", "any"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setMatchMode(mode)}
                className={cn("rounded-full px-3 py-1.5", matchMode === mode && "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]")}
              >
                {mode === "all" ? "Match all" : "Match any"}
              </button>
            ))}
          </div>
        }
      >
        <div className="grid gap-2">
          {rules.map((rule, index) => (
            <div key={index} className="grid items-center gap-2 rounded-xl bg-[var(--cb-well)] p-2 sm:grid-cols-[1fr_1fr_1.2fr_auto]">
              <select
                className="cb-input h-9 py-0 text-sm"
                aria-label="Column"
                value={rule.field}
                onChange={(event) => setRules(rules.map((item, i) => (i === index ? { ...item, field: event.target.value } : item)))}
              >
                {fields.map((field) => (
                  <option key={field} value={field}>
                    {field}
                  </option>
                ))}
              </select>
              <select
                className="cb-input h-9 py-0 text-sm"
                aria-label="Condition"
                value={rule.operator}
                onChange={(event) => setRules(rules.map((item, i) => (i === index ? { ...item, operator: event.target.value as SegmentRule["operator"] } : item)))}
              >
                {Object.entries(OPERATOR_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                className="cb-input h-9 py-0 text-sm"
                aria-label="Value"
                list={`segment-values-${index}`}
                value={rule.value}
                disabled={rule.operator === "empty" || rule.operator === "not_empty"}
                placeholder="Value"
                onChange={(event) => setRules(rules.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)))}
              />
              <datalist id={`segment-values-${index}`}>
                {groupValues(contacts, rule.field)
                  .filter((item) => item.label !== "(empty)")
                  .slice(0, 50)
                  .map((item) => (
                    <option key={item.label} value={item.label} />
                  ))}
              </datalist>
              <button
                type="button"
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-surface)] disabled:opacity-30"
                aria-label="Remove condition"
                disabled={rules.length === 1}
                onClick={() => setRules(rules.filter((_, i) => i !== index))}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="cb-btn w-fit"
            disabled={rules.length >= 10}
            onClick={() => setRules([...rules, { field: fields[0] ?? "email", operator: "equals", value: "" }])}
          >
            <Plus size={14} />
            Add condition
          </button>
        </div>

        <div className="grid gap-3 rounded-2xl border border-[var(--cb-line)] p-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="cb-muted text-xs font-medium">Contacts in this segment</p>
              <p className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums">
                {matching.length.toLocaleString()}
                <span className="cb-muted text-base font-medium"> of {contacts.length.toLocaleString()}</span>
              </p>
            </div>
            <span className="rounded-full bg-[var(--cb-well)] px-3 py-1 text-sm font-semibold">{percent}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--cb-well)]">
            <div className="h-full rounded-full bg-[var(--cb-pill)] transition-all" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {matching.slice(0, 6).map((contact) => (
              <span key={contact.id} className="rounded-full border border-[var(--cb-line)] px-2.5 py-1 text-xs">
                {contact.email}
              </span>
            ))}
            {matching.length > 6 && <span className="cb-muted self-center text-xs">+{matching.length - 6} more</span>}
            {!matching.length && <span className="cb-muted text-xs">No contacts match these conditions.</span>}
          </div>
        </div>

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void onSave({ id: editingId || undefined, name, matchMode, rules }).then(() => {
              setEditingId("");
            });
          }}
        >
          <input className="cb-input min-w-56 flex-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="Segment name, e.g. Riyadh businesses" aria-label="Segment name" />
          <button type="submit" className="cb-btn cb-btn-ink" disabled={!name.trim()}>
            <Save size={14} />
            {editingId ? "Save changes" : "Save segment"}
          </button>
          {editingId && (
            <button type="button" className="cb-btn" onClick={() => { setEditingId(""); setName(""); }}>
              Cancel
            </button>
          )}
        </form>
      </Card>

      <div className="xl:col-span-2">
        <Card icon={Filter} title="Saved segments" hint="Use a segment to send only to that group.">
          {segments.length === 0 ? (
            <EmptyState icon={Filter} title="No segments saved for this list" hint="Build a segment above, or click a group on the left." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {segments.map((segment) => {
                const matched = contacts.filter((contact) => segmentMatches(contact, segment));
                const share = contacts.length ? Math.round((matched.length / contacts.length) * 100) : 0;
                return (
                  <article key={segment.id} className="grid gap-3 rounded-2xl border border-[var(--cb-line)] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold">{segment.name}</p>
                        <p className="cb-muted text-xs">Match {segment.matchMode === "any" ? "any" : "all"} conditions</p>
                      </div>
                      <span className="text-right">
                        <span className="block text-xl font-semibold tabular-nums">{matched.length}</span>
                        <span className="cb-muted text-[11px]">contacts</span>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--cb-well)]">
                      <div className="h-full rounded-full bg-[var(--cb-pill)]" style={{ width: `${share}%` }} />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {segment.rules.map((rule, index) => (
                        <span key={index} className="rounded-lg bg-[var(--cb-well)] px-2 py-1 text-xs">
                          <span className="font-semibold">{rule.field}</span> {OPERATOR_LABELS[rule.operator]}
                          {rule.operator !== "empty" && rule.operator !== "not_empty" && <span className="font-semibold"> {rule.value}</span>}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--cb-line)] pt-3">
                      <button type="button" className="cb-btn cb-btn-ink" disabled={!matched.length} onClick={() => onUse(segment, matched)}>
                        <Send size={14} />
                        Send to this group
                      </button>
                      <button
                        type="button"
                        className="cb-btn"
                        onClick={() => {
                          setEditingId(segment.id);
                          setName(segment.name);
                          setMatchMode(segment.matchMode);
                          setRules(segment.rules);
                        }}
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                      {confirmDelete === segment.id ? (
                        <button type="button" className="cb-btn ml-auto text-[var(--cb-down)]" onClick={() => void onDelete(segment).then(() => setConfirmDelete(""))}>
                          Confirm delete
                        </button>
                      ) : (
                        <button type="button" className="ml-auto grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]" aria-label={`Delete ${segment.name}`} onClick={() => setConfirmDelete(segment.id)}>
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function TagsSection({
  listId,
  listName,
  columns,
  contacts,
  onChanged,
  token,
  setError,
  setMessage,
  onOpenLists,
}: {
  listId: string;
  listName: string;
  columns: string[];
  contacts: Contact[];
  onChanged: () => Promise<void>;
  token: string;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  onOpenLists: () => void;
}) {
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [fieldName, setFieldName] = useState("");
  const [fieldValueInput, setFieldValueInput] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [adding, setAdding] = useState(false);

  const tags = useMemo(() => groupValues(contacts.filter((contact) => contact.tags.length), "tags").filter((item) => item.label !== "(empty)"), [contacts]);
  const visibleColumns = columns.filter((column) => !["email"].includes(column.toLowerCase()) && column.toLowerCase() !== "tags");

  const filtered = contacts.filter((contact) => {
    if (tagFilter && !contact.tags.some((tag) => tag.toLowerCase() === tagFilter.toLowerCase())) return false;
    if (!search.trim()) return true;
    const haystack = [contact.email, ...Object.values(contact.fields), ...contact.tags].join(" ").toLowerCase();
    return haystack.includes(search.trim().toLowerCase());
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const pageRows = filtered.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE);

  if (!listId) {
    return (
      <EmptyState icon={Tag} title="Save a contact list first" hint="Tags and custom fields belong to contacts in a saved list.">
        <button type="button" className="cb-btn cb-btn-ink mt-2" onClick={onOpenLists}>
          Go to saved lists
        </button>
      </EmptyState>
    );
  }

  async function applyTag(remove: boolean) {
    if (!tagInput.trim() || !selected.length) return;
    const res = await gateway("/panel/contacts/tags", {
      headers: headers(token),
      body: { contactIds: selected, tag: tagInput.trim(), remove },
    });
    if (res.status !== 200) {
      setError(errorOf(res.data, "Could not update tags"));
      return;
    }
    setMessage(`${remove ? "Removed" : "Added"} tag “${tagInput.trim()}” ${remove ? "from" : "to"} ${selected.length} ${selected.length === 1 ? "contact" : "contacts"}.`);
    setTagInput("");
    await onChanged();
  }

  async function addField() {
    const key = fieldName.trim();
    if (!key) return;
    const targets = selected.length ? contacts.filter((contact) => selected.includes(contact.id)) : contacts;
    for (const contact of targets) {
      await gateway(`/panel/contacts/${contact.id}`, {
        method: "PUT",
        headers: headers(token),
        body: { fields: { ...contact.fields, [key]: selected.length ? fieldValueInput : (contact.fields[key] ?? fieldValueInput) } },
      });
    }
    setMessage(`Custom field “${key}” added to ${targets.length} ${targets.length === 1 ? "contact" : "contacts"}. Use {{${key.toLowerCase().replace(/[^a-z0-9]+/g, "_")}}} to personalize.`);
    setFieldName("");
    setFieldValueInput("");
    await onChanged();
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Card icon={Tag} title="Tags" hint="Labels group contacts across columns, for example vip or newsletter. Filter by a tag and use {{tags}} in a message.">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setTagFilter("")} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold", !tagFilter ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)]")}>
              All contacts · {contacts.length}
            </button>
            {tags.map((tag) => (
              <button
                key={tag.label}
                type="button"
                onClick={() => setTagFilter(tagFilter === tag.label ? "" : tag.label)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold",
                  tagFilter === tag.label ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)] hover:bg-[var(--cb-well)]",
                )}
              >
                <Tag size={12} />
                {tag.label}
                <span className="opacity-60">{tag.count}</span>
              </button>
            ))}
            {!tags.length && <span className="cb-muted self-center text-xs">No tags yet.</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--cb-line)] pt-3">
            <input className="cb-input h-9 min-w-40 flex-1 text-sm" value={tagInput} onChange={(event) => setTagInput(event.target.value)} placeholder="Tag name, e.g. vip" aria-label="Tag name" list="known-tags" />
            <datalist id="known-tags">
              {tags.map((tag) => (
                <option key={tag.label} value={tag.label} />
              ))}
            </datalist>
            <button type="button" className="cb-btn cb-btn-ink" disabled={!tagInput.trim() || !selected.length} onClick={() => void applyTag(false)}>
              <Plus size={14} />
              Add to {selected.length || "selected"}
            </button>
            <button type="button" className="cb-btn" disabled={!tagInput.trim() || !selected.length} onClick={() => void applyTag(true)}>
              Remove
            </button>
          </div>
          <p className="cb-muted text-xs">Select contacts in the table below, then add or remove a tag.</p>
        </Card>

        <Card icon={Layers} title="Custom fields" hint="Extra details such as invoice number or account manager become personalization variables.">
          <div className="flex flex-wrap gap-1.5">
            {columns.map((column) => (
              <span key={column} className="rounded-full border border-[var(--cb-line)] bg-[var(--cb-well)] px-2.5 py-1 font-mono text-[11px]">
                {`{{${column.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}}}`}
              </span>
            ))}
            {!columns.some((column) => column.toLowerCase() === "tags") && (
              <span className="rounded-full border border-[var(--cb-line)] bg-[var(--cb-well)] px-2.5 py-1 font-mono text-[11px]">{"{{tags}}"}</span>
            )}
          </div>
          <div className="grid gap-2 border-t border-[var(--cb-line)] pt-3 sm:grid-cols-[1fr_1fr_auto]">
            <input className="cb-input h-9 text-sm" value={fieldName} onChange={(event) => setFieldName(event.target.value)} placeholder="Field name, e.g. invoice number" aria-label="Custom field name" />
            <input className="cb-input h-9 text-sm" value={fieldValueInput} onChange={(event) => setFieldValueInput(event.target.value)} placeholder={selected.length ? "Value for selected contacts" : "Default value (optional)"} aria-label="Custom field value" />
            <button type="button" className="cb-btn cb-btn-ink" disabled={!fieldName.trim()} onClick={() => void addField()}>
              <Plus size={14} />
              {selected.length ? `Add to ${selected.length}` : "Add to all"}
            </button>
          </div>
          <p className="cb-muted text-xs">
            {selected.length ? "The value is written to the selected contacts." : "With no contacts selected, the field is added to every contact. Existing values are kept."}
          </p>
        </Card>
      </div>

      <Card
        icon={Users}
        title={`Contacts in “${listName}”`}
        hint={`${filtered.length.toLocaleString()} shown · ${selected.length} selected`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search size={14} className="cb-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input className="cb-input h-9 w-56 pl-8 text-sm" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search contacts" aria-label="Search contacts" />
            </label>
            <button type="button" className="cb-btn" onClick={() => setAdding(!adding)}>
              <Plus size={14} />
              Add contact
            </button>
            <button type="button" className="cb-btn" onClick={() => downloadText(`${listName}.csv`, rowsToCsv(filtered.map(contactToRow)))}>
              <Download size={14} />
              Export
            </button>
          </div>
        }
      >
        {adding && (
          <form
            className="flex flex-wrap gap-2 rounded-xl bg-[var(--cb-well)] p-3"
            onSubmit={async (event) => {
              event.preventDefault();
              const res = await gateway(`/panel/contact-lists/${listId}/contacts`, { headers: headers(token), body: { email: newEmail, fields: { email: newEmail } } });
              if (res.status !== 200) setError(errorOf(res.data, "Could not add the contact"));
              else {
                setNewEmail("");
                setAdding(false);
                await onChanged();
              }
            }}
          >
            <input className="cb-input h-9 min-w-60 flex-1 text-sm" type="email" required value={newEmail} onChange={(event) => setNewEmail(event.target.value)} placeholder="Email address" aria-label="New contact email" />
            <button type="submit" className="cb-btn cb-btn-ink">Save contact</button>
          </form>
        )}

        <div className="overflow-x-auto rounded-xl border border-[var(--cb-line)]">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-[var(--cb-well)] text-xs">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select contacts on this page"
                    checked={pageRows.length > 0 && pageRows.every((contact) => selected.includes(contact.id))}
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked
                          ? [...new Set([...current, ...pageRows.map((contact) => contact.id)])]
                          : current.filter((id) => !pageRows.some((contact) => contact.id === id)),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2.5 font-semibold">Email</th>
                {visibleColumns.map((column) => (
                  <th key={column} className="px-3 py-2.5 font-semibold">{column}</th>
                ))}
                <th className="px-3 py-2.5 font-semibold">Tags</th>
                <th className="w-20 px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {pageRows.map((contact) => (
                <tr key={contact.id} className={cn("border-t border-[var(--cb-line)]", selected.includes(contact.id) && "bg-[var(--cb-well)]")}>
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${contact.email}`}
                      checked={selected.includes(contact.id)}
                      onChange={(event) => setSelected((current) => (event.target.checked ? [...current, contact.id] : current.filter((id) => id !== contact.id)))}
                    />
                  </td>
                  <td className="px-3 py-2.5 font-medium">{contact.email}</td>
                  {visibleColumns.map((column) => (
                    <td key={column} className="max-w-48 truncate px-3 py-2.5">{fieldValue(contact, column)}</td>
                  ))}
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {contact.tags.map((tag) => (
                        <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-[var(--cb-pill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cb-on-pill)]">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]" aria-label={`Edit ${contact.email}`} onClick={() => setEditing(contact)}>
                      <Pencil size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {!pageRows.length && (
                <tr>
                  <td colSpan={visibleColumns.length + 4} className="cb-muted px-3 py-8 text-center">No contacts match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" className="text-xs font-semibold underline underline-offset-4" onClick={() => setSelected(selected.length === filtered.length ? [] : filtered.map((contact) => contact.id))}>
            {selected.length === filtered.length && filtered.length ? "Clear selection" : `Select all ${filtered.length} shown`}
          </button>
          <div className="flex items-center gap-2">
            <button type="button" className="cb-btn" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span className="cb-muted text-xs">Page {currentPage + 1} of {pages}</span>
            <button type="button" className="cb-btn" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>Next</button>
          </div>
        </div>
      </Card>

      {editing && (
        <ContactEditor
          contact={editing}
          token={token}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
          }}
          onDeleted={async () => {
            setEditing(null);
            await onChanged();
          }}
          setError={setError}
        />
      )}
    </div>
  );
}

function ContactEditor({
  contact,
  token,
  onClose,
  onSaved,
  onDeleted,
  setError,
}: {
  contact: Contact;
  token: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onDeleted: () => Promise<void>;
  setError: (value: string) => void;
}) {
  const [email, setEmail] = useState(contact.email);
  const [fields, setFields] = useState<[string, string][]>(Object.entries(contact.fields).filter(([key]) => key.toLowerCase() !== "email"));
  const [tags, setTags] = useState(contact.tags.join(", "));
  const [newField, setNewField] = useState("");
  const [confirm, setConfirm] = useState(false);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Edit contact" onClick={onClose}>
      <form
        className="grid max-h-[85vh] w-full max-w-lg gap-4 overflow-y-auto rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        onSubmit={async (event) => {
          event.preventDefault();
          const res = await gateway(`/panel/contacts/${contact.id}`, {
            method: "PUT",
            headers: headers(token),
            body: { email, fields: Object.fromEntries(fields.filter(([key]) => key.trim())), tags },
          });
          if (res.status !== 200) setError(errorOf(res.data, "Could not save the contact"));
          else await onSaved();
        }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[17px] font-semibold">Edit contact</h3>
          <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <label className="grid gap-1.5 text-sm">
          <span className="font-semibold">Email</span>
          <input className="cb-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-semibold">Tags</span>
          <input className="cb-input" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="Separate tags with commas" />
        </label>
        <div className="grid gap-2">
          <p className="text-sm font-semibold">Custom fields</p>
          {fields.map(([key, value], index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2">
              <input className="cb-input h-9 text-sm" value={key} aria-label="Field name" onChange={(event) => setFields(fields.map((item, i) => (i === index ? [event.target.value, item[1]] : item)))} />
              <input className="cb-input h-9 text-sm" value={value} aria-label={`Value for ${key}`} onChange={(event) => setFields(fields.map((item, i) => (i === index ? [item[0], event.target.value] : item)))} />
              <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-[var(--cb-well)]" aria-label={`Remove ${key}`} onClick={() => setFields(fields.filter((_, i) => i !== index))}>
                <X size={14} />
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <input className="cb-input h-9 text-sm" value={newField} onChange={(event) => setNewField(event.target.value)} placeholder="New field name" aria-label="New field name" />
            <button
              type="button"
              className="cb-btn"
              disabled={!newField.trim()}
              onClick={() => {
                setFields([...fields, [newField.trim(), ""]]);
                setNewField("");
              }}
            >
              <Plus size={14} />
              Add field
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--cb-line)] pt-4">
          {confirm ? (
            <button
              type="button"
              className="cb-btn text-[var(--cb-down)]"
              onClick={async () => {
                await gateway(`/panel/contacts/${contact.id}`, { method: "DELETE", headers: headers(token) });
                await onDeleted();
              }}
            >
              Confirm delete
            </button>
          ) : (
            <button type="button" className="cb-btn text-[var(--cb-down)]" onClick={() => setConfirm(true)}>
              <Trash2 size={14} />
              Delete contact
            </button>
          )}
          <span className="ml-auto flex gap-2">
            <button type="button" className="cb-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="cb-btn cb-btn-ink">
              <Save size={14} />
              Save contact
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}

function FilesSection({
  files,
  lists,
  listName,
  rows,
  attachmentColumn,
  match,
  token,
  onChanged,
  setError,
  setMessage,
  onUseList,
}: {
  files: RecipientFile[];
  lists: SavedList[];
  listName: string;
  rows: RecipientRow[];
  attachmentColumn: string;
  match: ReturnType<typeof attachmentMatch>;
  token: string;
  onChanged: () => Promise<void>;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  onUseList: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    const problems: string[] = [];
    let saved = 0;
    for (const file of Array.from(list)) {
      const res = await gateway("/panel/recipient-files", {
        headers: headers(token),
        body: { name: file.name, attachmentData: await fileToBase64(file) },
      });
      if (res.status !== 200) problems.push(errorOf(res.data, `Could not upload ${file.name}`));
      else saved += 1;
    }
    setError(problems.join(" · "));
    if (saved) setMessage(`${saved} ${saved === 1 ? "file" : "files"} saved for matching with recipient lists.`);
    await onChanged();
  }

  const usedNames = new Set(rows.flatMap((row) => (attachmentColumn ? (row[attachmentColumn] ?? "").split(/[;|,]/).map((item) => item.trim().split(/[\\/]/).pop()?.toLowerCase() ?? "") : [])));

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Card icon={Paperclip} title="How per-recipient attachments work" hint="Each recipient receives the file named in their row.">
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            { step: "1", title: "Name files in the list", text: "Add a column named attachment with the file name for each person, for example invoice-alex.pdf." },
            { step: "2", title: "Upload those files", text: "Upload the matching files here. They are stored and reused with saved lists." },
            { step: "3", title: "Send", text: "Choose the attachment column in Compose. Each person gets their own file." },
          ].map((item) => (
            <li key={item.step} className="grid gap-2 rounded-xl bg-[var(--cb-well)] p-3">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--cb-pill)] text-xs font-bold text-[var(--cb-on-pill)]">{item.step}</span>
              <span className="text-sm font-semibold">{item.title}</span>
              <span className="cb-muted text-xs">{item.text}</span>
            </li>
          ))}
        </ol>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void upload(event.dataTransfer.files);
          }}
          className={cn("grid justify-items-center gap-2 rounded-2xl border border-dashed px-4 py-7 text-center", dragging ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line-2)]")}
        >
          <Upload size={20} />
          <p className="text-sm"><span className="font-semibold">Drop files here</span><span className="cb-muted"> or choose them from your computer</span></p>
          <p className="cb-muted text-xs">PDF, TXT, CSV, PNG, JPG, DOC, DOCX, XLS, XLSX, ZIP · up to 2 MB each</p>
          <button type="button" className="cb-btn cb-btn-ink" onClick={() => input.current?.click()}>
            <Paperclip size={14} />
            Choose files
          </button>
          <input
            ref={input}
            type="file"
            multiple
            className="sr-only"
            accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.zip"
            onChange={(event) => {
              void upload(event.target.files);
              event.target.value = "";
            }}
          />
        </div>

        {files.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {files.map((file) => (
              <li key={file.id} className="flex items-center gap-3 rounded-xl border border-[var(--cb-line)] px-3 py-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--cb-well)] text-[10px] font-bold uppercase">
                  {file.name.split(".").pop()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{file.name}</span>
                  <span className="cb-muted text-xs">
                    {formatBytes(file.size)}
                    {attachmentColumn && (usedNames.has(file.name.toLowerCase()) ? " · used in this list" : " · not used in this list")}
                  </span>
                </span>
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)]"
                  aria-label={`Delete ${file.name}`}
                  onClick={async () => {
                    await gateway(`/panel/recipient-files/${file.id}`, { method: "DELETE", headers: headers(token) });
                    await onChanged();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cb-muted text-sm">No recipient files uploaded yet.</p>
        )}
      </Card>

      <Card
        icon={Check}
        title="Matching with the list"
        hint={listName ? `List: ${listName}` : "Save a list to check matching files."}
        action={
          rows.length > 0 && attachmentColumn ? (
            <button type="button" className="cb-btn cb-btn-ink" onClick={onUseList}>
              <Send size={14} />
              Use in Compose
            </button>
          ) : undefined
        }
      >
        {!lists.length || !rows.length ? (
          <EmptyState icon={FileSpreadsheet} title="No list selected" hint="Save a list with an attachment column to see which files match." />
        ) : !attachmentColumn ? (
          <EmptyState icon={Paperclip} title="No attachment column found" hint="Add a column named attachment, attachment file, or invoice to the list. Each cell contains the file name for that recipient." />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[var(--cb-well)] p-3">
                <p className="text-xl font-semibold tabular-nums">{match.recipientsWithFiles}</p>
                <p className="cb-muted text-[11px]">Rows with a file</p>
              </div>
              <div className="rounded-xl bg-[var(--cb-well)] p-3">
                <p className="text-xl font-semibold tabular-nums">{match.matched}</p>
                <p className="cb-muted text-[11px]">Matched</p>
              </div>
              <div className="rounded-xl bg-[var(--cb-well)] p-3">
                <p className="text-xl font-semibold tabular-nums">{match.recipientsWithFiles - match.matched}</p>
                <p className="cb-muted text-[11px]">Missing file</p>
              </div>
            </div>
            <p className="text-sm">
              Attachment column: <span className="rounded-md bg-[var(--cb-well)] px-2 py-0.5 font-mono text-xs">{attachmentColumn}</span>
            </p>
            {match.missing.length > 0 && (
              <div className="grid gap-2 rounded-xl border border-[var(--cb-line)] p-3">
                <p className="text-sm font-semibold">Files still to upload</p>
                <div className="flex flex-wrap gap-1.5">
                  {match.missing.map((item) => (
                    <span key={item.name} className="rounded-full border border-dashed border-[var(--cb-line-2)] px-2.5 py-1 text-xs">
                      {item.name} <span className="cb-muted">· {item.count}</span>
                    </span>
                  ))}
                </div>
                <p className="cb-muted text-xs">A recipient whose file is missing is not sent, so nobody receives an email without the expected file.</p>
              </div>
            )}
            <div className="overflow-x-auto rounded-xl border border-[var(--cb-line)]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--cb-well)] text-xs">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Recipient</th>
                    <th className="px-3 py-2 font-semibold">File</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 12).map((row, index) => {
                    const names = (row[attachmentColumn] ?? "").split(/[;|,]/).map((item) => item.trim()).filter(Boolean);
                    const found = names.length > 0 && names.every((name) => files.some((file) => file.name.toLowerCase() === name.split(/[\\/]/).pop()?.toLowerCase()));
                    return (
                      <tr key={index} className="border-t border-[var(--cb-line)]">
                        <td className="px-3 py-2">{row.email || row.toEmail || Object.values(row).find((value) => value.includes("@"))}</td>
                        <td className="px-3 py-2">{names.join(", ") || <span className="cb-muted">No file</span>}</td>
                        <td className="px-3 py-2">
                          {!names.length ? (
                            <span className="cb-muted text-xs">—</span>
                          ) : found ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--cb-pill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cb-on-pill)]">
                              <Check size={11} /> Matched
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--cb-line-2)] px-2 py-0.5 text-[11px] font-semibold">
                              <X size={11} /> Missing
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function SuppressionSection({
  rows,
  token,
  onChanged,
  setError,
  setMessage,
}: {
  rows: SuppressionRow[];
  token: string;
  onChanged: (rows: SuppressionRow[]) => void;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState<"unsubscribe" | "blacklist">("blacklist");
  const [filter, setFilter] = useState<"all" | "unsubscribe" | "blacklist">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [confirm, setConfirm] = useState("");
  const [importReason, setImportReason] = useState<"unsubscribe" | "blacklist">("blacklist");

  const unsubscribed = rows.filter((row) => row.reason === "unsubscribe").length;
  const blocked = rows.length - unsubscribed;
  const filtered = rows.filter((row) => {
    if (filter === "unsubscribe" && row.reason !== "unsubscribe") return false;
    if (filter === "blacklist" && row.reason === "unsubscribe") return false;
    return !search.trim() || row.email.toLowerCase().includes(search.trim().toLowerCase());
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  async function importFile(file: File) {
    setError("");
    try {
      let entries: { email: string; reason?: string }[] = [];
      if (file.name.toLowerCase().endsWith(".jsonl")) {
        entries = (await file.text())
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { email: string; reason?: string });
      } else {
        const parsed = await readRecipientFile(file);
        const hasHeader = parsed.rows.some((row) => Object.keys(row).some((key) => ["email", "reason", "toemail"].includes(key.toLowerCase())));
        if (hasHeader) {
          entries = parsed.rows.map((row) => {
            const emailKey = Object.keys(row).find((key) => ["email", "toemail", "recipient", "address"].includes(key.toLowerCase()));
            const reasonKey = Object.keys(row).find((key) => ["reason", "type", "status"].includes(key.toLowerCase()));
            const reasonValue = reasonKey ? row[reasonKey] ?? "" : "";
            return {
              email: emailKey ? row[emailKey] ?? "" : Object.values(row).find((value) => value.includes("@")) ?? "",
              reason: /unsub/i.test(reasonValue) ? "unsubscribe" : /block|black/i.test(reasonValue) ? "blacklist" : undefined,
            };
          });
        } else {
          entries = (await file.text())
            .split(/[\r\n,;]+/)
            .map((value) => value.trim())
            .filter(Boolean)
            .map((value) => ({ email: value }));
        }
      }
      const res = await gateway("/panel/suppression/import", { headers: headers(token), body: { rows: entries, reason: importReason } });
      if (res.status !== 200) {
        setError(errorOf(res.data, "Could not import addresses"));
        return;
      }
      const data = res.data as { added: number; invalidCount: number; suppression: SuppressionRow[] };
      onChanged(data.suppression);
      setMessage(`Imported ${data.added} ${data.added === 1 ? "address" : "addresses"}${data.invalidCount ? `. ${data.invalidCount} invalid entries were skipped` : ""}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read the file");
    }
  }

  const cards = [
    { id: "all" as const, label: "All suppressed", value: rows.length, icon: ShieldBan, text: "These addresses do not receive emails." },
    { id: "unsubscribe" as const, label: "Unsubscribed", value: unsubscribed, icon: UserMinus, text: "People who asked to stop receiving emails." },
    { id: "blacklist" as const, label: "Blocked", value: blocked, icon: Ban, text: "Addresses blocked manually or after delivery problems." },
  ];

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 md:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          const share = rows.length ? Math.round((card.value / rows.length) * 100) : 0;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => { setFilter(card.id); setPage(0); }}
              className={cn(
                "grid gap-3 rounded-2xl border p-4 text-left transition",
                filter === card.id ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)] bg-[var(--cb-surface)] hover:bg-[var(--cb-well)]",
              )}
            >
              <span className="flex items-center justify-between">
                <span className={cn("grid h-9 w-9 place-items-center rounded-xl", filter === card.id ? "bg-white/10" : "bg-[var(--cb-well)]")}>
                  <Icon size={17} />
                </span>
                <span className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums">{card.value.toLocaleString()}</span>
              </span>
              <span>
                <span className="block text-sm font-semibold">{card.label}</span>
                <span className={cn("block text-xs", filter === card.id ? "opacity-70" : "cb-muted")}>{card.text}</span>
              </span>
              <span className={cn("h-1.5 overflow-hidden rounded-full", filter === card.id ? "bg-white/15" : "bg-[var(--cb-well)]")}>
                <span className={cn("block h-full rounded-full", filter === card.id ? "bg-current" : "bg-[var(--cb-pill)]")} style={{ width: `${card.id === "all" ? 100 : share}%` }} />
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card icon={Plus} title="Add an address" hint="Added addresses are skipped when emails are sent.">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_auto]"
            onSubmit={async (event) => {
              event.preventDefault();
              setError("");
              const res = await gateway("/panel/suppression", { headers: headers(token), body: { email, reason } });
              if (res.status !== 200) setError(errorOf(res.data, "Could not add the address"));
              else {
                onChanged((res.data as { suppression: SuppressionRow[] }).suppression);
                setMessage(`${email.trim()} added to the suppression list.`);
                setEmail("");
              }
            }}
          >
            <input className="cb-input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="person@example.com" aria-label="Email address to suppress" />
            <button type="submit" className="cb-btn cb-btn-ink">
              <ShieldBan size={14} />
              Add
            </button>
          </form>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "blacklist" as const, label: "Blocked", icon: Ban },
              { id: "unsubscribe" as const, label: "Unsubscribed", icon: UserMinus },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setReason(item.id)}
                  className={cn("flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold", reason === item.id ? "border-transparent bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "border-[var(--cb-line)]")}
                >
                  <Icon size={15} />
                  {item.label}
                  {reason === item.id && <Check size={14} />}
                </button>
              );
            })}
          </div>
        </Card>

        <Card
          icon={Upload}
          title="Import and export"
          hint="Import a CSV or Excel file with an email column and an optional reason column."
          action={
            <button
              type="button"
              className="cb-btn"
              disabled={!filtered.length}
              onClick={() =>
                downloadText(
                  "suppression-list.csv",
                  ["email,reason,added", ...filtered.map((row) => [row.email, row.reason === "unsubscribe" ? "unsubscribed" : "blocked", row.created_at].map((value) => `"${value.replaceAll('"', '""')}"`).join(","))].join("\n"),
                )
              }
            >
              <Download size={14} />
              Export {filter === "all" ? "all" : "shown"}
            </button>
          }
        >
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="cb-muted">Rows without a reason are imported as</span>
            <select className="cb-input h-9 w-auto py-0 text-sm" value={importReason} onChange={(event) => setImportReason(event.target.value as "unsubscribe" | "blacklist")} aria-label="Default reason for imported addresses">
              <option value="blacklist">Blocked</option>
              <option value="unsubscribe">Unsubscribed</option>
            </select>
          </div>
          <label className="flex cursor-pointer flex-wrap items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--cb-line-2)] px-4 py-6 text-sm hover:bg-[var(--cb-well)]">
            <Upload size={17} />
            <span className="font-semibold">Choose a file to import</span>
            <span className="cb-muted">.xlsx, .csv, or .txt</span>
            <input
              type="file"
              className="sr-only"
              accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
                event.target.value = "";
              }}
            />
          </label>
        </Card>
      </div>

      <Card
        icon={Mail}
        title="Suppressed addresses"
        hint={`${filtered.length.toLocaleString()} ${filtered.length === 1 ? "address" : "addresses"}`}
        action={
          <label className="relative">
            <Search size={14} className="cb-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="cb-input h-9 w-60 pl-8 text-sm" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search addresses" aria-label="Search suppressed addresses" />
          </label>
        }
      >
        <div className="overflow-x-auto rounded-xl border border-[var(--cb-line)]">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-[var(--cb-well)] text-xs">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Email</th>
                <th className="px-3 py-2.5 font-semibold">Reason</th>
                <th className="px-3 py-2.5 font-semibold">Added</th>
                <th className="w-36 px-3 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.email} className="border-t border-[var(--cb-line)]">
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-2.5 font-medium">
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--cb-well)] text-[11px] font-bold uppercase">{row.email.slice(0, 2)}</span>
                      {row.email}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", row.reason === "unsubscribe" ? "bg-[var(--cb-well)]" : "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]")}>
                      {row.reason === "unsubscribe" ? <UserMinus size={12} /> : <Ban size={12} />}
                      {row.reason === "unsubscribe" ? "Unsubscribed" : "Blocked"}
                    </span>
                  </td>
                  <td className="cb-muted px-3 py-2.5">{formatWhen(row.created_at)}</td>
                  <td className="px-3 py-2.5 text-right">
                    {confirm === row.email ? (
                      <span className="inline-flex gap-1">
                        <button
                          type="button"
                          className="cb-btn h-8 text-[var(--cb-down)]"
                          onClick={async () => {
                            const res = await gateway(`/panel/suppression/${encodeURIComponent(row.email)}`, { method: "DELETE", headers: headers(token) });
                            if (res.status === 200) {
                              onChanged((res.data as { suppression: SuppressionRow[] }).suppression);
                              setMessage(`${row.email} removed from the suppression list.`);
                            }
                            setConfirm("");
                          }}
                        >
                          Remove
                        </button>
                        <button type="button" className="cb-btn h-8" onClick={() => setConfirm("")}>Cancel</button>
                      </span>
                    ) : (
                      <button type="button" className="cb-btn h-8" onClick={() => setConfirm(row.email)}>
                        <Trash2 size={13} />
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!visible.length && (
                <tr>
                  <td colSpan={4} className="cb-muted px-3 py-10 text-center">No suppressed addresses match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2">
            <button type="button" className="cb-btn" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
            <span className="cb-muted text-xs">Page {current + 1} of {pages}</span>
            <button type="button" className="cb-btn" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
          </div>
        )}
        <p className="cb-muted text-xs">Removing an address allows future emails to be sent to it again.</p>
      </Card>
    </div>
  );
}
