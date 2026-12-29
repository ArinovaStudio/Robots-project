import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PROVIDERS, decrypt, executeRun } from "@/lib/scraper";

const STALE_MS = 10 * 60 * 1000;
const RUN_FIELDS = {
  id: true, status: true, progress: true, step: true, companies: true, error: true, createdAt: true,
} as const;

const fail = (message: string, status = 400) => NextResponse.json({ success: false, message }, { status });

export async function GET(req: NextRequest) {
  try {
    const { user, error } = await getAdmin();
    if (error || !user) return fail(error || "Unauthorized", 403);

    const logPage = Number(req.nextUrl.searchParams.get("logs"));
    if (logPage > 0) {
      const [logs, total] = await Promise.all([
        prisma.scrapeLog.findMany({ orderBy: { createdAt: "desc" }, skip: (logPage - 1) * 8, take: 8 }),
        prisma.scrapeLog.count(),
      ]);
      return NextResponse.json({ success: true, logs, total });
    }

    // A server restart can leave a run stuck as RUNNING
    await prisma.scrapeRun.updateMany({
      where: { status: "RUNNING", updatedAt: { lt: new Date(Date.now() - STALE_MS) } },
      data: { status: "FAILED", error: "The scrape was interrupted, most likely by a server restart. Start it again." },
    });

    const [settings, run, lastCompleted] = await Promise.all([
      prisma.scraperSetting.findMany({ select: { provider: true, active: true, verifiedAt: true } }),
      prisma.scrapeRun.findFirst({ orderBy: { createdAt: "desc" }, select: RUN_FIELDS }),
      prisma.scrapeRun.findFirst({
        where: { status: "COMPLETED" },
        orderBy: { createdAt: "desc" },
        select: { id: true, updatedAt: true },
      }),
    ]);

    const providers = PROVIDERS.map((p) => {
      const saved = settings.find((s) => s.provider === p.id);
      return { ...p, saved: !!saved, active: !!saved?.active, verifiedAt: saved?.verifiedAt ?? null };
    });

    return NextResponse.json({ success: true, providers, run, lastCompleted });
  } catch (err) {
    console.error("Failed to load scrape data:", err);
    return fail("Could not load scrape data. Check that the latest database migration has been applied.", 500);
  }
}

const bodySchema = z.object({
  queries: z
    .array(z.string().trim().min(3, "Each query needs at least 3 characters").max(150, "Query is too long"))
    .min(1, "Enter at least one query")
    .max(5, "Use 5 queries or fewer"),
});

export async function POST(req: NextRequest) {
  try {
    const { user, error } = await getAdmin();
    if (error || !user) return fail(error || "Unauthorized", 403);

    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) return fail(parsed.error.issues[0].message);

    const setting = await prisma.scraperSetting.findFirst({ where: { active: true } });
    if (!setting) return fail("Add a provider API key before scraping.");
    if (await prisma.scrapeRun.findFirst({ where: { status: "RUNNING" }, select: { id: true } })) {
      return fail("A scrape is already running. Wait for it to finish.", 409);
    }

    const apiKey = decrypt(setting.apiKey);
    const { queries } = parsed.data;
    const run = await prisma.scrapeRun.create({ data: { queries, provider: setting.provider } });
    void executeRun(run.id, setting.provider, apiKey, queries);

    return NextResponse.json({ success: true, id: run.id });
  } catch (err: any) {
    console.error("Could not start scrape:", err);
    return fail(err?.message || "Could not start the scrape.", 500);
  }
}
