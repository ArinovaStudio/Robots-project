import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { getAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { findExisting } from "@/lib/company-import-server";

const rowSchema = z.object({
  domain: z.string().trim().toLowerCase().min(3).max(200),
  name: z.string().trim().min(2).max(200),
  website: z.string().url().max(500).nullable(),
  description: z.string().trim().min(10).max(3000),
  dealIn: z.array(z.string().trim().min(1).max(80)).max(20),
  location: z.string().max(200).nullable(),
  contactPhone: z.string().max(300).nullable(),
  contactAddress: z.string().max(400).nullable(),
  email: z.string().trim().toLowerCase().email().max(200),
  size: z.number().int().min(0).max(1_000_000),
  year: z
    .number()
    .int()
    .refine((v) => v === 0 || (v >= 1800 && v <= new Date().getFullYear()), "Invalid founded year"),
  type: z.string().trim().min(2).max(50),
});

const bodySchema = z.object({ rows: z.array(rowSchema).min(1).max(25) });

type Result = { domain: string; status: "created" | "skipped" | "failed"; reason?: string };

export async function POST(req: NextRequest) {
  try {
    const { user, error } = await getAdmin();
    if (error || !user) {
      return NextResponse.json({ success: false, message: error || "Unauthorized" }, { status: 403 });
    }

    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json(
        { success: false, message: `${issue.path.join(".") || "Request"}: ${issue.message}` },
        { status: 400 }
      );
    }

    const { rows } = parsed.data;
    const existing = await findExisting(
      rows.map((r) => r.domain),
      rows.map((r) => r.email)
    );

    const results: Result[] = await Promise.all(
      rows.map(async (row): Promise<Result> => {
        if (existing.domains.has(row.domain)) {
          return { domain: row.domain, status: "skipped", reason: "Already on ConnectO" };
        }
        if (existing.emails.has(row.email)) {
          return { domain: row.domain, status: "skipped", reason: "This email already has an account" };
        }

        try {
          // Password is the company email, as requested for imported accounts.
          const password = await bcrypt.hash(row.email, 12);

          await prisma.user.create({
            data: {
              email: row.email,
              password,
              name: row.name,
              accountType: "BUSINESS",
              isOnboarded: true,
              company: {
                create: {
                  companyName: row.name,
                  description: row.description,
                  size: row.size,
                  type: row.type,
                  yearOfEstablishment: row.year,
                  dealIn: row.dealIn,
                  lookingFor: [],
                  website: row.website,
                  location: row.location,
                  domain: row.domain,
                  contactPhone: row.contactPhone,
                  contactAddress: row.contactAddress,
                  source: "csv_import",
                  importedAt: new Date(),
                },
              },
            },
          });
          return { domain: row.domain, status: "created" };
        } catch (err: any) {
          if (err?.code === "P2002") {
            return { domain: row.domain, status: "skipped", reason: "Already on ConnectO" };
          }
          console.error(`Company import failed for ${row.domain}:`, err);
          return { domain: row.domain, status: "failed", reason: "Could not save this company" };
        }
      })
    );

    return NextResponse.json({ success: true, results });
  } catch (err) {
    console.error("Company import failed:", err);
    return NextResponse.json({ success: false, message: "Import failed" }, { status: 500 });
  }
}
