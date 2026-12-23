"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import useSWR from "swr";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetcher } from "@/lib/fetcher";
import Pager, { PAGE_SIZE } from "./Pager";

interface LogSummary {
  id: string;
  fileName: string;
  issueCount: number;
  createdCount: number;
  createdAt: string;
}

interface PushedRow {
  name: string;
  domain: string;
  email: string;
  location: string | null;
  dealIn: string[];
  size: number;
  year: number;
  type: string;
  issues: string[];
}

type ListResponse = { logs: LogSummary[]; total: number };
type DetailResponse = { log: LogSummary & { totalRows: number; rows: PushedRow[] | null } };

const API = "/api/admin/import-companies";
const LINK = "text-xs font-medium text-[#4338ca] hover:underline";

const formatDate = (value: string) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default function ImportLogs() {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const recent = useSWR<ListResponse>(`${API}?page=1&limit=3`, fetcher);

  const show = (id: string | null) => {
    setSelected(id);
    setPage(1);
    setOpen(true);
  };

  return (
    <section className="flex min-h-[220px] min-w-0 flex-col rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#050a30]">Recent activity</h2>
        <button type="button" className={LINK} onClick={() => show(null)}>
          See all activity
        </button>
      </div>

      <LogList
        logs={recent.data?.logs}
        error={recent.error}
        onView={(id) => show(id)}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[88vh] flex-col gap-3 overflow-hidden rounded-3xl bg-white p-6 sm:max-w-[960px]">
          {selected ? (
            <LogDetail id={selected} onBack={() => show(null)} />
          ) : (
            <AllLogs page={page} onPage={setPage} onView={(id) => show(id)} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function LogList({ logs, error, onView }: { logs?: LogSummary[]; error?: Error; onView: (id: string) => void }) {
  if (error || !logs || logs.length === 0) {
    return (
      <p className="flex flex-1 items-center justify-center py-6 text-sm text-muted-foreground">
        {error ? "Could not load activity." : logs ? "No data pushed yet." : "Loading..."}
      </p>
    );
  }

  return (
    <ul className="mt-2 divide-y divide-slate-100">
      {logs.map((log) => (
        <li key={log.id} className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900" title={log.fileName}>
              {log.fileName}
            </p>
            <p className="text-xs text-slate-500">
              {formatDate(log.createdAt)} · {log.createdCount} pushed · {log.issueCount} inconsistencies
            </p>
          </div>
          <button type="button" className={LINK} onClick={() => onView(log.id)}>
            View
          </button>
        </li>
      ))}
    </ul>
  );
}

function AllLogs({ page, onPage, onView }: { page: number; onPage: (p: number) => void; onView: (id: string) => void }) {
  const { data, error } = useSWR<ListResponse>(`${API}?page=${page}&limit=8`, fetcher, { keepPreviousData: true });

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-lg font-bold text-[#050a30]">All activity</DialogTitle>
        <DialogDescription>Every push made from this section.</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-[200px] flex-col overflow-y-auto">
        <LogList logs={data?.logs} error={error} onView={onView} />
      </div>
      <Pager page={page} totalPages={Math.ceil((data?.total ?? 0) / 8)} onPage={onPage} />
    </>
  );
}

function LogDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [page, setPage] = useState(1);
  const { data, error } = useSWR<DetailResponse>(`${API}?id=${encodeURIComponent(id)}`, fetcher);
  const log = data?.log;
  const rows = log?.rows ?? [];

  return (
    <>
      <button type="button" className={`${LINK} flex w-fit items-center gap-1`} onClick={onBack}>
        <ArrowLeft className="h-3.5 w-3.5" /> All activity
      </button>
      <DialogHeader>
        <DialogTitle className="break-all text-lg font-bold text-[#050a30]">
          {log?.fileName ?? "Push details"}
        </DialogTitle>
        <DialogDescription>
          {log
            ? `${formatDate(log.createdAt)} · ${log.createdCount} of ${log.totalRows} rows pushed · ${log.issueCount} inconsistencies`
            : error
              ? "Could not load this push."
              : "Loading..."}
        </DialogDescription>
      </DialogHeader>

      {log && (
        <>
          <div className="min-h-0 overflow-auto rounded-2xl border border-slate-200">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  {["Company", "Location", "Offers", "Size", "Founded", "Type", "Login email", "Gaps"].map((h) => (
                    <th key={h} className="px-3 py-2.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">
                      No row data was saved for this push.
                    </td>
                  </tr>
                )}
                {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((r) => (
                  <tr key={r.domain} className="border-t border-slate-100 align-top">
                    <td className="max-w-[200px] px-3 py-2.5">
                      <p className="truncate font-semibold text-slate-900">{r.name}</p>
                      <p className="truncate text-[11px] text-slate-500">{r.domain}</p>
                    </td>
                    <td className="px-3 py-2.5">{r.location ?? "-"}</td>
                    <td className="max-w-[160px] truncate px-3 py-2.5" title={r.dealIn.join(", ")}>
                      {r.dealIn.join(", ") || "-"}
                    </td>
                    <td className="px-3 py-2.5">{r.size}</td>
                    <td className="px-3 py-2.5">{r.year}</td>
                    <td className="px-3 py-2.5">{r.type}</td>
                    <td className="max-w-[180px] truncate px-3 py-2.5" title={r.email}>
                      {r.email}
                    </td>
                    <td className="px-3 py-2.5">{r.issues.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} totalPages={Math.ceil(rows.length / PAGE_SIZE)} onPage={setPage} />
        </>
      )}
    </>
  );
}
