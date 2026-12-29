import { NextRequest, NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await getAdmin();
  if (error || !user) {
    return NextResponse.json({ success: false, message: error || "Unauthorized" }, { status: 403 });
  }

  const { id } = await params;
  const run = await prisma.scrapeRun.findUnique({ where: { id }, select: { csv: true, createdAt: true } });
  if (!run?.csv) return NextResponse.json({ success: false, message: "No CSV for this scrape" }, { status: 404 });

  const name = `scrape-${run.createdAt.toISOString().slice(0, 16).replace(/[T:]/g, "-")}.csv`;
  const type = req.nextUrl.searchParams.has("download") ? "attachment" : "inline";
  return new NextResponse("\uFEFF" + run.csv.replace(/^\uFEFF/, ""), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `${type}; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
