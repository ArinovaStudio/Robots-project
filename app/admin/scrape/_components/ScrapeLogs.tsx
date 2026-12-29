"use client";

import { useState } from "react";
import useSWR from "swr";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetcher } from "@/lib/fetcher";
import Pager from "../../import/_components/Pager";

type Log = { id: string; message: string; runId: string | null; createdAt: string };
type Data = { logs: Log[]; total: number };

const LINK = "shrink-0 text-xs font-medium text-[#4338ca] hover:underline";

export default function ScrapeLogs({ onView }: { onView: (runId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const recent = useSWR<Data>("/api/admin/scrape?logs=1", fetcher);
  const all = useSWR<Data>(open ? `/api/admin/scrape?logs=${page}` : null, fetcher, { keepPreviousData: true });

  const list = (logs?: Log[], full = false) =>
    !logs?.length ? (
      <p className="py-6 text-center text-sm text-muted-foreground">{logs ? "No activity yet." : "Loading..."}</p>
    ) : (
      <ul className="divide-y divide-slate-100">
        {logs.map((log) => (
          <li key={log.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className={full ? "text-sm font-semibold text-slate-900" : "truncate text-sm font-semibold text-slate-900"} title={log.message}>
                {log.message}
              </p>
              <p className="text-xs text-slate-500">
                {new Date(log.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
              </p>
            </div>
            {log.runId && (
              <button
                type="button"
                className={LINK}
                onClick={() => {
                  onView(log.runId!);
                  setOpen(false);
                }}
              >
                View CSV
              </button>
            )}
          </li>
        ))}
      </ul>
    );

  return (
    <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#050a30]">Recent activity</h2>
        <button type="button" className={LINK} onClick={() => setOpen(true)}>
          See all activity
        </button>
      </div>
      {list(recent.data?.logs.slice(0, 3))}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[88vh] flex-col gap-3 overflow-hidden rounded-3xl bg-white p-6 sm:max-w-[720px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#050a30]">All activity</DialogTitle>
            <DialogDescription>Scrapes and provider changes.</DialogDescription>
          </DialogHeader>
          <div className="min-h-[200px] overflow-y-auto">{list(all.data?.logs, true)}</div>
          <Pager page={page} totalPages={Math.ceil((all.data?.total ?? 0) / 8)} onPage={setPage} />
        </DialogContent>
      </Dialog>
    </section>
  );
}
