"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Upload } from "lucide-react";
import useSWR from "swr";

import { Button } from "@/components/ui/button";
import { parseCsv } from "@/lib/company-import";
import Pager, { PAGE_SIZE } from "../../import/_components/Pager";

const fetchCsv = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Could not load the CSV.");
  return parseCsv(await res.text());
};

export default function CsvPreview({ runId }: { runId: string }) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const url = `/api/admin/scrape/runs/${runId}`;
  const { data, error } = useSWR(url, fetchCsv, { revalidateOnFocus: false });
  const [headers = [], ...rows] = data ?? [];

  return (
    <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#050a30]">
          Scraped data {data && <span className="font-normal text-slate-500">· {rows.length} rows</span>}
        </h2>
        <div className="flex gap-2">
          <Button asChild variant="outline" className="rounded-xl">
            <a href={`${url}?download=1`}>
              <Download className="mr-2 h-4 w-4" /> Save CSV
            </a>
          </Button>
          <Button
            className="rounded-xl bg-[#4338ca] hover:bg-[#3730a3]"
            disabled={!rows.length}
            onClick={() => router.push(`/admin/import?run=${runId}`)}
          >
            <Upload className="mr-2 h-4 w-4" /> Import into website
          </Button>
        </div>
      </div>

      {!data ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{error ? error.message : "Loading..."}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {headers.map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((row, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    {row.map((cell, j) => (
                      <td key={j} className="max-w-[220px] truncate px-3 py-2.5" title={cell}>
                        {cell || "-"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} totalPages={Math.ceil(rows.length / PAGE_SIZE)} onPage={setPage} />
        </>
      )}
    </section>
  );
}
