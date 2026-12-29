import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PROVIDERS, addLog, encrypt, testKey } from "@/lib/scraper";

const bodySchema = z.object({
  provider: z.string().refine((v) => PROVIDERS.some((p) => p.id === v), "Unknown provider"),
  apiKey: z.string().trim().max(300).optional(),
});

const fail = (message: string, status = 400) => NextResponse.json({ success: false, message }, { status });

export async function PUT(req: NextRequest) {
  try {
    const { user, error } = await getAdmin();
    if (error || !user) return fail(error || "Unauthorized", 403);

    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const { provider, apiKey } = parsed.data;

    // A new key is saved only after a real test search succeeds
    let data: { apiKey: string; verifiedAt: Date } | null = null;
    if (apiKey) {
      try {
        await testKey(provider, apiKey);
      } catch (err: any) {
        return fail(err.message);
      }
      data = { apiKey: encrypt(apiKey), verifiedAt: new Date() };
    } else if (!(await prisma.scraperSetting.findUnique({ where: { provider } }))) {
      return fail("Enter an API key for this provider.");
    }

    await prisma.scraperSetting.updateMany({ data: { active: false } });
    if (data) {
      await prisma.scraperSetting.upsert({
        where: { provider },
        create: { provider, active: true, ...data },
        update: { active: true, ...data },
      });
    } else {
      await prisma.scraperSetting.update({ where: { provider }, data: { active: true } });
    }

    const label = PROVIDERS.find((p) => p.id === provider)!.label;
    await addLog(apiKey ? `API key verified, now using ${label}` : `Provider switched to ${label}`);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Could not save provider:", err);
    return fail(err?.message || "Could not save the provider.", 500);
  }
}
