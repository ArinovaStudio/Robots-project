"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Play, Search } from "lucide-react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fetcher } from "@/lib/fetcher";
import CsvPreview from "./_components/CsvPreview";
import ProviderCard, { type Provider } from "./_components/ProviderCard";
import ScrapeLogs from "./_components/ScrapeLogs";

const API = "/api/admin/scrape";

type Run = {
  id: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  progress: number;
  step: string;
  companies: number;
  error: string | null;
};
type Data = { providers: Provider[]; run: Run | null; lastCompleted: { id: string; updatedAt: string } | null };

export default function ScrapePage() {
  const { data, error, mutate } = useSWR<Data>(API, fetcher, {
    refreshInterval: (d) => (d?.run?.status === "RUNNING" ? 2000 : 0),
  });
  const { mutate: mutateAll } = useSWRConfig();
  const [input, setInput] = useState("");
  const [starting, setStarting] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const previous = useRef<string | undefined>(undefined);

  const run = data?.run;
  const running = run?.status === "RUNNING";
  const active = data?.providers.find((p) => p.active);
  const previewId = viewing ?? data?.lastCompleted?.id;

  const refresh = () => {
    mutate();
    mutateAll((key) => typeof key === "string" && key.startsWith(`${API}?logs=`));
  };

  useEffect(() => {
    if (previous.current === "RUNNING" && run?.status === "COMPLETED") {
      toast.success(`Completed! ${run.companies} companies scraped.`);
      setViewing(null);
      refresh();
    } else if (previous.current === "RUNNING" && run?.status === "FAILED") {
      toast.error("Scrape failed", { description: run.error, duration: 15000 });
      refresh();
    }
    previous.current = run?.status;
  }, [run?.id, run?.status]);

  const start = async () => {
    const queries = input.split("\n").map((q) => q.trim()).filter(Boolean);
    setStarting(true);
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queries }),
      });
      const body = await res.json();
      if (!body.success) throw new Error(body.message);
      previous.current = "RUNNING";
      refresh();
    } catch (err: any) {
      toast.error("Could not start the scrape", { description: err.message, duration: 10000 });
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <div className="rounded-3xl bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Search className="h-6 w-6 text-[#4338ca]" />
          <h1 className="text-3xl font-bold text-[#050a30]">Scrape</h1>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Find companies on the web and get them as a CSV.</p>
        {data && (
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            <span>Service: <b>{active?.label ?? "Not set"}</b></span>
            {active && (
              <span className="flex items-center gap-1 text-green-700">
                <CheckCircle2 className="h-4 w-4" /> API key verified
              </span>
            )}
            <span>
              Last scraped:{" "}
              <b>
                {data.lastCompleted
                  ? new Date(data.lastCompleted.updatedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
                  : "Never"}
              </b>
            </span>
          </p>
        )}
        {error && <p className="mt-3 text-sm text-red-600">{error.message}</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {data && <ProviderCard providers={data.providers} disabled={running} onSaved={refresh} />}
        <ScrapeLogs onView={setViewing} />
      </div>

      <div className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-[#050a30]">Search queries</h2>
        <Textarea
          rows={3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={"One query per line, up to 5\nFintech startups in Indore"}
          disabled={running}
        />
        <Button
          className="rounded-xl bg-[#4338ca] px-6 hover:bg-[#3730a3]"
          disabled={!active || running || starting || !input.trim()}
          onClick={start}
        >
          {running || starting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
          {running ? "Scraping..." : "Start scraping"}
        </Button>

        {running && run && (
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-[#4338ca] transition-all" style={{ width: `${run.progress}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">{run.progress}% · {run.step}</p>
          </div>
        )}
        {run?.status === "FAILED" && (
          <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">Last scrape failed: {run.error}</p>
        )}
      </div>

      {previewId && <CsvPreview key={previewId} runId={previewId} />}
    </div>
  );
}
