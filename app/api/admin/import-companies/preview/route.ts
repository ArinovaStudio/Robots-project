import { NextRequest, NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { buildRows, parseCsv, MAX_IMPORT_ROWS } from "@/lib/company-import";
import { findExisting } from "@/lib/company-import-server";

const MAX_BYTES = 5 * 1024 * 1024;

const fail = (message: string, status = 400) =>
  NextResponse.json({ success: false, message }, { status });

export async function POST(req: NextRequest) {
  try {
    const { user, error } = await getAdmin();
    if (error || !user) return fail(error || "Unauthorized", 403);

    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) return fail("No file uploaded.");
    if (!file.name.toLowerCase().endsWith(".csv")) return fail("Please upload a .csv file.");
    if (file.size > MAX_BYTES) return fail("The file is larger than 5 MB.");

    const built = buildRows(parseCsv(await file.text()));
    if (built.error) return fail(built.error);
    
    if (built.rows.length > MAX_IMPORT_ROWS) {
      return fail(`The file has ${built.rows.length} rows. Split it into files of ${MAX_IMPORT_ROWS} or fewer.`);
    }

    const ready = built.rows.filter((r) => r.state === "ready");
    const existing = await findExisting(
      ready.map((r) => r.domain),
      ready.filter((r) => !r.emailPlaceholder).map((r) => r.email)
    );

    for (const row of ready) {
      if (existing.domains.has(row.domain)) {
        row.state = "exists";
        row.stateReason = "A company with this website is already on ConnectO";
      } else if (!row.emailPlaceholder && existing.emails.has(row.email)) {
        row.state = "exists";
        row.stateReason = "This email already has an account";
      }
    }

    return NextResponse.json({ success: true, rows: built.rows });
  } catch (err) {
    console.error("Company import preview failed:", err);
    return fail("Could not read this file.", 500);
  }
}
