"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MAX_IMPORT_ROWS, type ImportRow } from "@/lib/company-import";
import ImportLogs from "./_components/ImportLogs";
import ImportReview from "./_components/ImportReview";

export default function ImportCompaniesPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [session, setSession] = useState<{ key: number; fileName: string; size: number; rows: ImportRow[] } | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [pushed, setPushed] = useState<number | null>(null);
  const { mutate } = useSWRConfig();

  const handleFile = async (file: File | undefined) => {
    if (!file || loading || saving) return;
    setLoading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/admin/import-companies/preview", { method: "POST", body });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not read this file.");
      setPushed(null);
      setSession({ key: Date.now(), fileName: file.name, size: file.size, rows: data.rows });
    } catch (err: any) {
      toast.error(err?.message || "Could not read this file.");
    } finally {
      setLoading(false);
    }
  };

  // Loads the CSV sent over from the Scrape section
  const loadedRun = useRef(false);
  useEffect(() => {
    const run = new URLSearchParams(window.location.search).get("run");
    if (!run || loadedRun.current) return;
    loadedRun.current = true;
    window.history.replaceState(null, "", "/admin/import");

    fetch(`/api/admin/scrape/runs/${encodeURIComponent(run)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load the scraped CSV.");
        const name = res.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1] ?? "scrape.csv";
        await handleFile(new File([await res.text()], name, { type: "text/csv" }));
      })
      .catch((err) => toast.error(err.message));
  }, []);

  return (
    <div className="w-full space-y-6">
      <div className="rounded-3xl bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Upload className="h-6 w-6 text-[#4338ca]" />
          <h1 className="text-3xl font-bold text-[#050a30]">Import Companies</h1>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload the scraper CSV to create company pages. You review everything before anything is saved.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex min-h-[220px] min-w-0 flex-col items-center justify-center rounded-3xl border-2 bg-white p-6 text-center shadow-sm transition",
            session ? "border-solid border-indigo-200 bg-indigo-50/60" : "border-dashed border-slate-200",
            dragging && "border-[#4338ca] bg-indigo-50/40"
          )}
        >
          {session ? (
            <>
              {pushed ? (
                <CheckCircle2 className="h-10 w-10 text-green-600" />
              ) : (
                <FileSpreadsheet className="h-10 w-10 text-[#4338ca]" />
              )}
              <p className="mt-3 max-w-full truncate text-base font-semibold text-[#050a30]" title={session.fileName}>
                {session.fileName}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {Math.max(1, Math.round(session.size / 1024))} KB · {session.rows.length} rows ·{" "}
                {saving ? "Pushing..." : pushed === null ? "Ready to review" : `${pushed} pushed`}
              </p>
            </>
          ) : (
            <>
              <FileSpreadsheet className="h-10 w-10 text-slate-400" />
              <p className="mt-3 text-base font-semibold text-[#050a30]">Drop the CSV here</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Needs domain and name columns, up to {MAX_IMPORT_ROWS} rows
              </p>
            </>
          )}
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              handleFile(file);
            }}
          />
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button
              className="rounded-xl bg-[#4338ca] px-6 hover:bg-[#3730a3]"
              disabled={loading || saving}
              onClick={() => inputRef.current?.click()}
            >
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {loading ? "Reading file..." : session ? "Replace file" : "Choose CSV file"}
            </Button>
            {session && (
              <Button variant="outline" className="rounded-xl" disabled={loading || saving} onClick={() => setSession(null)}>
                Remove
              </Button>
            )}
          </div>
        </div>

        <ImportLogs />
      </div>

      {session && (
        <ImportReview
          key={session.key}
          fileName={session.fileName}
          initialRows={session.rows}
          onClose={() => setSession(null)}
          onSavingChange={setSaving}
          onSaved={(created) => {
            setPushed(created);
            mutate((key) => typeof key === "string" && key.startsWith("/api/admin/import-companies"));
          }}
        />
      )}

    </div>
  );
}
