"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MAX_IMPORT_ROWS, type ImportRow } from "@/lib/company-import";
import ImportDialog from "./_components/ImportDialog";

export default function ImportCompaniesPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [session, setSession] = useState<{ key: number; fileName: string; rows: ImportRow[] } | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/admin/import-companies/preview", { method: "POST", body });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not read this file.");
      setSession({ key: Date.now(), fileName: file.name, rows: data.rows });
    } catch (err: any) {
      toast.error(err?.message || "Could not read this file.");
    } finally {
      setLoading(false);
    }
  };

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

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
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
            "flex min-h-[260px] flex-col items-center justify-center rounded-3xl border-2 border-dashed bg-white p-8 text-center shadow-sm transition",
            dragging ? "border-[#4338ca] bg-indigo-50/40" : "border-slate-200"
          )}
        >
          <FileSpreadsheet className="h-10 w-10 text-slate-400" />
          <p className="mt-3 text-base font-semibold text-[#050a30]">Drop the CSV here</p>
          <p className="mt-1 text-sm text-muted-foreground">or choose a file from your computer (up to {MAX_IMPORT_ROWS} rows)</p>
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
          <Button
            className="mt-5 rounded-xl bg-[#4338ca] px-6 hover:bg-[#3730a3]"
            disabled={loading}
            onClick={() => inputRef.current?.click()}
          >
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {loading ? "Reading file..." : "Choose CSV file"}
          </Button>
        </div>

        <div className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-[#050a30]">How the import works</h2>
          <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
            <li>Missing size and founded year are set to 0, and a missing type to Startup. You can edit them in the table.</li>
            <li>Each company gets a login. Its email and its password are both the company email.</li>
            <li>Companies already on ConnectO, repeated rows, and companies that opted out are skipped.</li>
            <li>Logos and banners are not imported yet.</li>
          </ul>
          <h3 className="mt-5 text-sm font-semibold text-[#050a30]">Columns it reads</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            Required: domain, name. Optional: website, description, category, services, emails, phones, address,
            city, country, size, year_established, company_type, extraction_status, opted_out.
          </p>
        </div>
      </div>

      {session && (
        <ImportDialog
          key={session.key}
          open
          onOpenChange={(open) => {
            if (!open) setSession(null);
          }}
          fileName={session.fileName}
          initialRows={session.rows}
        />
      )}
    </div>
  );
}
