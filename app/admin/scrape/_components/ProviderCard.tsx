"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type Provider = { id: string; label: string; saved: boolean; active: boolean; verifiedAt: string | null };

export default function ProviderCard({
  providers,
  disabled,
  onSaved,
}: {
  providers: Provider[];
  disabled: boolean;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState(providers.find((p) => p.active)?.id ?? providers[0].id);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const provider = providers.find((p) => p.id === selected)!;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/scrape/provider", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: selected, apiKey: apiKey.trim() || undefined }),
      });
      const body = await res.json();
      if (!body.success) throw new Error(body.message);
      toast.success(`Now using ${provider.label}`);
      setApiKey("");
      onSaved();
    } catch (err: any) {
      toast.error("Could not save the provider", { description: err.message, duration: 12000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="min-w-0 space-y-3 rounded-3xl bg-white p-5 shadow-sm">
      <h2 className="text-base font-bold text-[#050a30]">Provider</h2>
      <select
        value={selected}
        onChange={(e) => {
          setSelected(e.target.value);
          setApiKey("");
        }}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
      >
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
            {p.active ? " (in use)" : p.saved ? " (key saved)" : ""}
          </option>
        ))}
      </select>
      <Input
        type="password"
        autoComplete="new-password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={provider.saved ? "Key saved. Enter a new one to replace it" : "Paste API key"}
      />
      <Button
        className="rounded-xl bg-[#4338ca] px-6 hover:bg-[#3730a3]"
        disabled={disabled || saving || (!apiKey.trim() && (!provider.saved || provider.active))}
        onClick={save}
      >
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {apiKey.trim() || !provider.saved ? "Verify and save" : "Use this provider"}
      </Button>
    </section>
  );
}
