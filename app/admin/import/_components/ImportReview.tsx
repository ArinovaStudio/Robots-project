"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Filter,
  Loader2,
  Pencil,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  COMPANY_TYPES,
  ISSUE_LABELS,
  completeness,
  getIssues,
  type ImportRow,
  type IssueCode,
} from "@/lib/company-import";
import Pager, { PAGE_SIZE } from "./Pager";

interface Props {
  fileName: string;
  initialRows: ImportRow[];
  onClose: () => void;
  onSavingChange: (saving: boolean) => void;
  onSaved: (created: number) => void;
}

type FilterKey = "attention" | IssueCode | "blocked" | "removed";
type SortKey = "file" | "name" | "complete_desc" | "complete_asc" | "location";
type Phase = "review" | "saving" | "done";
type SaveResult = { domain: string; status: "created" | "skipped" | "failed"; reason?: string };

const BATCH_SIZE = 10;

const STATE_LABEL: Record<string, string> = {
  exists: "Already on ConnectO",
  duplicate: "Duplicate in file",
  opted_out: "Opted out",
  invalid: "Invalid row",
};

const BANNER_ISSUES: IssueCode[] = [
  "no_size",
  "no_year",
  "type_default",
  "no_email",
  "no_desc",
  "no_location",
  "no_offers",
  "partial",
];

const FILTER_OPTIONS: [FilterKey, string][] = [
  ["attention", "Needs attention"],
  ...BANNER_ISSUES.map((c): [FilterKey, string] => [c, ISSUE_LABELS[c]]),
  ["blocked", "Skipped rows"],
  ["removed", "Removed by me"],
];

const selectClass =
  "h-9 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-medium text-slate-700 outline-none transition focus:border-[#4338ca] focus:bg-white";

export default function ImportReview({ fileName, initialRows, onClose, onSavingChange, onSaved }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const [rows, setRows] = useState<ImportRow[]>(initialRows);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Set<FilterKey>>(new Set());
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortKey>("file");
  const [phase, setPhase] = useState<Phase>("review");
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<SaveResult[]>([]);

  const nameByDomain = useMemo(() => new Map(rows.map((r) => [r.domain, r.name])), [rows]);

  const isActive = (r: ImportRow) => r.state === "ready" && !removed.has(r.id);
  const active = useMemo(() => rows.filter(isActive), [rows, removed]); // eslint-disable-line react-hooks/exhaustive-deps
  const blockedCount = rows.filter((r) => r.state !== "ready").length;

  const issueCounts = useMemo(() => {
    const counts = {} as Record<IssueCode, number>;
    BANNER_ISSUES.forEach((c) => (counts[c] = 0));
    active.forEach((r) => getIssues(r).forEach((c) => counts[c]++));
    return counts;
  }, [active]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = rows.map((r, index) => ({ r, index }));

    list = list.filter(({ r }) => {
      if (q) {
        const hay = `${r.name} ${r.domain} ${r.email} ${r.location ?? ""} ${r.dealIn.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.size === 0) return true;
      // A row shows if it matches any selected filter.
      return Array.from(filters).some((filter) => {
      switch (filter) {
        case "attention":
          return isActive(r) && getIssues(r).length > 0;
        case "blocked":
          return r.state !== "ready";
        case "removed":
          return removed.has(r.id);
        default:
          return isActive(r) && getIssues(r).includes(filter);
      }
      });
    });

    list.sort((a, b) => {
      switch (sort) {
        case "name":
          return a.r.name.localeCompare(b.r.name);
        case "complete_desc":
          return completeness(b.r) - completeness(a.r) || a.index - b.index;
        case "complete_asc":
          return completeness(a.r) - completeness(b.r) || a.index - b.index;
        case "location":
          return (a.r.location ?? "~").localeCompare(b.r.location ?? "~");
        default:
          return a.index - b.index;
      }
    });
    return list.map(({ r }) => r);
  }, [rows, removed, search, filters, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalPages = Math.ceil(visibleRows.length / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(1, totalPages));

  const toggleFilter = (key: FilterKey) => {
    setPage(1);
    setFilters((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const updateRow = (id: string, patch: Partial<ImportRow>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const toggleRemoved = (id: string) =>
    setRemoved((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const handleSave = async () => {
    const toSave = active;
    if (toSave.length === 0) return;

    setPhase("saving");
    onSavingChange(true);
    setProgress(0);
    const all: SaveResult[] = [];
    const pushId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    for (let i = 0; i < toSave.length; i += BATCH_SIZE) {
      const batch = toSave.slice(i, i + BATCH_SIZE);
      try {
        const res = await fetch("/api/admin/import-companies", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pushId,
            fileName: fileName.slice(0, 200),
            totalRows: rows.length,
            rows: batch.map((r) => ({
              domain: r.domain,
              name: r.name,
              website: r.website,
              description: r.description,
              dealIn: r.dealIn,
              location: r.location,
              contactPhone: r.contactPhone,
              contactAddress: r.contactAddress,
              email: r.email,
              size: r.size,
              year: r.year,
              type: r.type,
              issues: getIssues(r),
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Request failed");
        all.push(...(data.results as SaveResult[]));
      } catch (err: any) {
        batch.forEach((r) =>
          all.push({ domain: r.domain, status: "failed", reason: err?.message || "Request failed" })
        );
      }
      setProgress(Math.min(i + BATCH_SIZE, toSave.length));
    }

    setResults(all);
    setPhase("done");
    onSavingChange(false);
    const created = all.filter((r) => r.status === "created").length;
    onSaved(created);
    if (created > 0) toast.success(`${created} company page${created === 1 ? "" : "s"} created`);
  };

  const created = results.filter((r) => r.status === "created").length;
  const notCreated = results.filter((r) => r.status !== "created");

  return (
    <section ref={sectionRef} className="overflow-hidden rounded-3xl bg-white shadow-sm">
      <div className="border-b border-slate-100 px-6 pb-4 pt-5">
        <h2 className="text-xl font-bold text-[#050a30]">Review before creating</h2>
        <p className="mt-1 break-all text-sm font-medium text-slate-700">{fileName}</p>
        {phase !== "done" && (
          <p className="mt-1 text-xs text-muted-foreground">
            Nothing is saved until you press Create. Amber values are defaults (use the pencil to edit). Skipped
            rows are not imported. Each login email is also its password. Logos are not imported.
          </p>
        )}
      </div>

      {phase === "done" ? (
        <div className="px-6 py-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <ResultStat label="Created" value={created} tone="green" />
            <ResultStat label="Skipped" value={results.filter((r) => r.status === "skipped").length} tone="amber" />
            <ResultStat label="Failed" value={results.filter((r) => r.status === "failed").length} tone="red" />
          </div>
          {notCreated.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold text-[#050a30]">Not created</h3>
              <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200">
                {notCreated.map((r) => (
                  <li key={r.domain} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                    <span className="font-medium text-slate-800">{nameByDomain.get(r.domain) ?? r.domain}</span>
                    <span className={cn("text-xs", r.status === "failed" ? "text-red-600" : "text-amber-700")}>
                      {r.reason}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Data check banner */}
          <div className="border-b border-slate-100 bg-amber-50/60 px-6 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Data check
              </div>
              <p className="text-xs text-slate-600">
                {rows.length} rows read · <b>{active.length}</b> will be created
                {blockedCount > 0 && <> · {blockedCount} skipped</>}
                {removed.size > 0 && <> · {removed.size} removed</>}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {BANNER_ISSUES.filter((c) => issueCounts[c] > 0).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => toggleFilter(code)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                    filters.has(code)
                      ? "border-amber-500 bg-amber-100 text-amber-900"
                      : "border-amber-200 bg-white text-amber-800 hover:bg-amber-100"
                  )}
                >
                  {issueCounts[code]} · {ISSUE_LABELS[code]}
                </button>
              ))}
              {BANNER_ISSUES.every((c) => issueCounts[c] === 0) && (
                <span className="flex items-center gap-1.5 text-xs font-medium text-green-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> No gaps found in the rows that will be created.
                </span>
              )}
            </div>
          </div>

          {/* Search, filter, sort */}
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-6 py-3">
            <div className="relative w-full sm:w-[280px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, domain, email, city..."
                className="h-9 rounded-xl pl-9 text-xs"
              />
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className={cn(selectClass, "flex items-center gap-1.5")}>
                  <Filter className="h-3.5 w-3.5 text-[#4338ca]" />
                  {filters.size ? `Filters (${filters.size})` : "All rows"}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-64 bg-white">
                {FILTER_OPTIONS.map(([key, label]) => (
                  <DropdownMenuCheckboxItem
                    key={key}
                    checked={filters.has(key)}
                    onCheckedChange={() => toggleFilter(key)}
                    onSelect={(e) => e.preventDefault()}
                    className="text-xs"
                  >
                    {label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="flex items-center gap-1.5">
              <ArrowUpDown className="h-3.5 w-3.5 text-[#4338ca]" />
              <select
                aria-label="Sort rows"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as SortKey);
                  setPage(1);
                }}
                className={selectClass}
              >
                <option value="file">File order</option>
                <option value="name">Name A to Z</option>
                <option value="complete_desc">Most complete first</option>
                <option value="complete_asc">Least complete first</option>
                <option value="location">Location</option>
              </select>
            </div>

            {(search || filters.size > 0 || sort !== "file") && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilters(new Set());
                  setPage(1);
                  setSort("file");
                }}
                className="text-xs font-medium text-[#4338ca] hover:underline"
              >
                Reset
              </button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {visibleRows.length} of {rows.length} rows
            </span>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2.5 font-semibold" aria-label="Remove" />
                  <th className="px-3 py-2.5 font-semibold">Company</th>
                  <th className="px-3 py-2.5 font-semibold">Location</th>
                  <th className="px-3 py-2.5 font-semibold">Offers</th>
                  <th className="px-3 py-2.5 font-semibold">Size</th>
                  <th className="px-3 py-2.5 font-semibold">Founded</th>
                  <th className="px-3 py-2.5 font-semibold">Type</th>
                  <th className="px-3 py-2.5 font-semibold">Login email</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-12 text-center text-sm text-muted-foreground">
                      No rows match. Try a different search or filter.
                    </td>
                  </tr>
                )}
                {visibleRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((r) => {
                  const isRemoved = removed.has(r.id);
                  const blocked = r.state !== "ready";
                  const editable = !blocked && !isRemoved;
                  const issues = getIssues(r);
                  return (
                    <tr
                      key={r.id}
                      className={cn(
                        "border-t border-slate-100 align-top",
                        (isRemoved || blocked) && "bg-slate-50/70 text-slate-400"
                      )}
                    >
                      <td className="px-3 py-2.5">
                        {blocked ? null : (
                          <button
                            type="button"
                            onClick={() => toggleRemoved(r.id)}
                            aria-label={isRemoved ? `Keep ${r.name}` : `Remove ${r.name}`}
                            title={isRemoved ? "Keep this company" : "Remove from import"}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600"
                          >
                            {isRemoved ? <Undo2 className="h-3 w-3" /> : <X className="h-3 w-3" />}
                          </button>
                        )}
                      </td>
                      <td className="max-w-[220px] px-3 py-2.5">
                        <p className={cn("truncate font-semibold", !isRemoved && !blocked && "text-slate-900")}>
                          {r.name || "Unnamed"}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">{r.domain}</p>
                      </td>
                      <td className="px-3 py-2.5">{r.location ?? <Gap />}</td>
                      <td className="max-w-[200px] px-3 py-2.5">
                        {r.dealIn.length === 0 ? (
                          <Gap />
                        ) : (
                          <p className="truncate" title={r.dealIn.join(", ")}>
                            {r.dealIn.slice(0, 2).join(", ")}
                            {r.dealIn.length > 2 && ` +${r.dealIn.length - 2}`}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <NumberCell
                          value={r.size}
                          isDefault={r.size <= 0}
                          editable={editable}
                          label="size"
                          onCommit={(v) => updateRow(r.id, { size: v })}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <NumberCell
                          value={r.year}
                          isDefault={r.year <= 0}
                          editable={editable}
                          label="founded year"
                          validate={(v) => v === 0 || (v >= 1800 && v <= new Date().getFullYear())}
                          onCommit={(v) => updateRow(r.id, { year: v })}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <TypeCell
                          value={r.type}
                          isDefault={r.typeDefault}
                          editable={editable}
                          onCommit={(v) => updateRow(r.id, { type: v, typeDefault: false })}
                        />
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5">
                        <p className="truncate" title={r.email}>
                          {r.email}
                        </p>
                        {r.emailPlaceholder && <span className="text-[10px] text-amber-700">placeholder</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {blocked ? (
                          <span
                            title={r.stateReason}
                            className="inline-block rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700"
                          >
                            {STATE_LABEL[r.state]}
                          </span>
                        ) : isRemoved ? (
                          <span className="text-[11px]">Removed</span>
                        ) : issues.length === 0 ? (
                          <span className="inline-block rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-700">
                            Complete
                          </span>
                        ) : (
                          <span
                            title={issues.map((c) => ISSUE_LABELS[c]).join("\n")}
                            className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                          >
                            {issues.length} gap{issues.length === 1 ? "" : "s"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-3">
            <Pager page={currentPage} totalPages={totalPages} onPage={setPage} />
          </div>
        </>
      )}

      {/* Footer */}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-6 py-4">
        {phase === "done" ? (
          <>
            <span />
            <Button className="rounded-xl bg-[#4338ca] px-6 hover:bg-[#3730a3]" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              className="rounded-xl"
              disabled={phase === "saving"}
              onClick={onClose}
            >
              Discard
            </Button>
            <div className="flex items-center gap-3">
              {phase === "saving" && (
                <span className="text-xs text-muted-foreground">
                  Creating {progress} of {active.length}...
                </span>
              )}
              <Button
                className="rounded-xl bg-[#4338ca] px-6 hover:bg-[#3730a3]"
                disabled={active.length === 0 || phase === "saving"}
                onClick={handleSave}
              >
                {phase === "saving" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create {active.length} company page{active.length === 1 ? "" : "s"}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Gap() {
  return <span className="text-slate-300">-</span>;
}

function ResultStat({ label, value, tone }: { label: string; value: number; tone: "green" | "amber" | "red" }) {
  const tones = {
    green: "bg-green-50 text-green-700",
    amber: "bg-amber-50 text-amber-800",
    red: "bg-red-50 text-red-700",
  };
  return (
    <div className={cn("rounded-2xl px-5 py-4", tones[tone])}>
      <p className="text-3xl font-bold">{value}</p>
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

function NumberCell({
  value,
  isDefault,
  editable,
  label,
  validate,
  onCommit,
}: {
  value: number;
  isDefault: boolean;
  editable: boolean;
  label: string;
  validate?: (v: number) => boolean;
  onCommit: (v: number) => void;
}) {
  const [editing, setEditing] = useState(false);

  const commit = (raw: string) => {
    setEditing(false);
    const n = raw.trim() === "" ? 0 : Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return;
    if (validate && !validate(n)) {
      toast.error(`Enter a valid ${label}.`);
      return;
    }
    onCommit(n);
  };

  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        min={0}
        defaultValue={value}
        aria-label={`Edit ${label}`}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
          if (e.key === "Escape") setEditing(false);
        }}
        className="h-7 w-20 rounded-md border border-[#4338ca] px-2 text-xs outline-none"
      />
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <span
        title={isDefault ? "Missing in the CSV. Set to 0 by default." : undefined}
        className={cn(
          "rounded-md px-1.5 py-0.5",
          isDefault && editable && "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
        )}
      >
        {value}
      </span>
      {isDefault && editable && <span className="text-[10px] text-amber-700">default</span>}
      {editable && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Edit ${label}`}
          className="text-slate-400 transition hover:text-[#4338ca]"
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

function TypeCell({
  value,
  isDefault,
  editable,
  onCommit,
}: {
  value: string;
  isDefault: boolean;
  editable: boolean;
  onCommit: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <select
        autoFocus
        aria-label="Edit company type"
        defaultValue={value}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          setEditing(false);
          onCommit(e.target.value);
        }}
        className="h-7 rounded-md border border-[#4338ca] px-1.5 text-xs outline-none"
      >
        {COMPANY_TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <span
        title={isDefault ? "Not found on the website. Set by default." : undefined}
        className={cn(
          "rounded-md px-1.5 py-0.5",
          isDefault && editable && "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
        )}
      >
        {value}
      </span>
      {isDefault && editable && <span className="text-[10px] text-amber-700">default</span>}
      {editable && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label="Edit company type"
          className="text-slate-400 transition hover:text-[#4338ca]"
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
