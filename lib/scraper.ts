import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { prisma } from "@/lib/prisma";

export const PROVIDERS = [
  { id: "tavily", label: "Tavily" },
  { id: "serper", label: "Serper (Google results)" },
  { id: "exa", label: "Exa" },
];

// API keys are stored encrypted with SCRAPER_SECRET
function secretKey() {
  const secret = process.env.SCRAPER_SECRET;
  if (!secret) throw new Error("SCRAPER_SECRET is not set on the server. Add it to the environment and restart.");
  return createHash("sha256").update(secret).digest();
}

export function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decrypt(value: string) {
  const [iv, tag, data] = value.split(".").map((v) => Buffer.from(v, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("The saved API key cannot be read because SCRAPER_SECRET changed. Enter the key again.");
  }
}

type Message = { progress: number; step: string; companies?: number };

function runPython(args: string[], env: Record<string, string>, onMessage?: (m: Message) => void) {
  return new Promise<void>((resolve, reject) => {
    const bin = process.env.PYTHON_BIN || "python3";
    const child = spawn(bin, [path.join(process.cwd(), "scraper", "run.py"), ...args], {
      env: { ...process.env, TLDEXTRACT_CACHE: path.join(tmpdir(), "tldextract"), ...env },
      timeout: 30 * 60 * 1000,
    });
    let errors = "";

    createInterface({ input: child.stdout }).on("line", (line) => {
      if (line.startsWith("@@")) onMessage?.(JSON.parse(line.slice(2)));
    });
    child.stderr.on("data", (chunk) => (errors = (errors + chunk).slice(-2000)));
    child.on("error", (err) => reject(new Error(`Could not start Python (${bin}): ${err.message}`)));
    child.on("close", (code, signal) => {
      if (code === 0) return resolve();
      if (signal) return reject(new Error("The scrape took longer than 30 minutes and was stopped."));
      reject(new Error(errors.trim().split("\n").pop() || `Scraper stopped with code ${code}`));
    });
  });
}

export function testKey(provider: string, apiKey: string) {
  return runPython(["test"], { SCRAPE_PROVIDER: provider, SCRAPE_API_KEY: apiKey });
}

export function addLog(message: string, runId?: string) {
  return prisma.scrapeLog
    .create({ data: { message, runId } })
    .catch((err) => console.error("Could not log scrape activity:", err));
}

// Runs in the background. The page polls the ScrapeRun row for progress.
export async function executeRun(runId: string, provider: string, apiKey: string, queries: string[]) {
  let dir = "";
  let companies = 0;
  let pending: Promise<unknown> = Promise.resolve();

  try {
    dir = await mkdtemp(path.join(tmpdir(), "scrape-"));
    await runPython(
      ["scrape", JSON.stringify(queries)],
      { SCRAPE_PROVIDER: provider, SCRAPE_API_KEY: apiKey, SCRAPER_DATA_DIR: dir },
      ({ progress, step, companies: count }) => {
        companies = count ?? companies;
        pending = pending
          .then(() => prisma.scrapeRun.update({ where: { id: runId }, data: { progress, step } }))
          .catch(() => {});
      }
    );
    await pending;
    const csv = await readFile(path.join(dir, "companies.csv"), "utf8");
    await prisma.scrapeRun.update({
      where: { id: runId },
      data: { status: "COMPLETED", progress: 100, step: "Completed", companies, csv },
    });
    await addLog(`Scrape completed: ${companies} companies for "${queries.join(", ")}"`, runId);
  } catch (err: any) {
    await pending;
    const error = String(err?.message || "Unknown error").slice(0, 600);
    console.error("Scrape failed:", error);
    await prisma.scrapeRun
      .update({ where: { id: runId }, data: { status: "FAILED", error } })
      .catch((e) => console.error("Could not save scrape failure:", e));
    await addLog(`Scrape failed: ${error}`);
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
