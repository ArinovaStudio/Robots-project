// Shared by the admin import API routes and the import popup. No server-only imports here.

export const COMPANY_TYPES = ["Startup", "Agency", "Enterprise", "SaaS"] as const;
export const DEFAULT_TYPE = "Startup";
export const MAX_IMPORT_ROWS = 500;
export const PLACEHOLDER_EMAIL_DOMAIN = "imported.local";

export type RowState = "ready" | "exists" | "duplicate" | "opted_out" | "invalid";

export interface ImportRow {
  id: string;
  domain: string;
  name: string;
  website: string | null;
  description: string;
  descriptionDefault: boolean;
  dealIn: string[];
  location: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  email: string;
  emailPlaceholder: boolean;
  size: number;
  year: number;
  type: string;
  typeDefault: boolean;
  partial: boolean;
  state: RowState;
  stateReason?: string;
}

export type IssueCode =
  | "no_size"
  | "no_year"
  | "type_default"
  | "no_email"
  | "no_desc"
  | "no_location"
  | "no_offers"
  | "partial";

export const ISSUE_LABELS: Record<IssueCode, string> = {
  no_size: "Size missing (set to 0)",
  no_year: "Founded year missing (set to 0)",
  type_default: `Type not found (set to ${DEFAULT_TYPE})`,
  no_email: "No email found (placeholder login)",
  no_desc: "No description (placeholder text)",
  no_location: "No location",
  no_offers: "No services or category",
  partial: "Partial scrape",
};

export function getIssues(row: ImportRow): IssueCode[] {
  const issues: IssueCode[] = [];
  if (row.size <= 0) issues.push("no_size");
  if (row.year <= 0) issues.push("no_year");
  if (row.typeDefault) issues.push("type_default");
  if (row.emailPlaceholder) issues.push("no_email");
  if (row.descriptionDefault) issues.push("no_desc");
  if (!row.location) issues.push("no_location");
  if (row.dealIn.length === 0) issues.push("no_offers");
  if (row.partial) issues.push("partial");
  return issues;
}

export function completeness(row: ImportRow): number {
  return 8 - getIssues(row).length;
}

// ---------- CSV ----------

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const pushRow = () => {
    row.push(field);
    field = "";
    if (row.some((v) => v.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      pushRow();
    } else {
      field += c;
    }
  }
  pushRow();
  return rows;
}

// ---------- Field helpers ----------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
}

export function hostOf(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function splitList(value: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of value.split(";")) {
    const item = part.trim();
    const key = item.toLowerCase();
    if (item && !seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function toInt(value: string): number {
  const n = parseInt(value.replace(/,/g, "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function validWebsite(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

// ---------- Build rows from parsed CSV ----------

export function buildRows(table: string[][]): { rows: ImportRow[]; error?: string } {
  if (table.length < 2) return { rows: [], error: "The file has no data rows." };

  const headers = table[0].map((h) => h.trim().toLowerCase());
  const missing = ["domain", "name"].filter((h) => !headers.includes(h));
  if (missing.length) {
    return { rows: [], error: `Missing required column(s): ${missing.join(", ")}.` };
  }

  const currentYear = new Date().getFullYear();
  const seenDomains = new Set<string>();
  const seenEmails = new Set<string>();
  const rows: ImportRow[] = [];

  table.slice(1).forEach((cells, index) => {
    const get = (key: string) => {
      const i = headers.indexOf(key);
      return i >= 0 ? (cells[i] ?? "").trim() : "";
    };

    const domain = normalizeDomain(get("domain"));
    const name = get("name");
    const id = `${index + 1}:${domain || "row"}`;

    const emails = splitList(get("emails"))
      .map((e) => e.toLowerCase())
      .filter((e) => EMAIL_RE.test(e));
    const email = emails[0] ?? `${domain || `row-${index + 1}`}@${PLACEHOLDER_EMAIL_DOMAIN}`;

    const rawDescription = get("description");
    const descriptionDefault = rawDescription.length < 10;
    const description = descriptionDefault
      ? `${name || domain} is listed on ConnectO. More details will be added soon.`
      : rawDescription.slice(0, 3000);

    const dealIn = [...splitList(get("category")), ...splitList(get("services"))]
      .filter((v) => v.length <= 80)
      .filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i)
      .slice(0, 12);

    const city = get("city");
    const country = get("country");
    const location = [city, country].filter(Boolean).join(", ") || null;

    const typeMatch = COMPANY_TYPES.find((t) => t.toLowerCase() === get("company_type").toLowerCase());
    const year = toInt(get("year_established"));

    const row: ImportRow = {
      id,
      domain,
      name,
      website: validWebsite(get("website")) ?? (domain ? `https://${domain}` : null),
      description,
      descriptionDefault,
      dealIn,
      location,
      contactPhone: splitList(get("phones")).join("; ").slice(0, 300) || null,
      contactAddress: get("address").slice(0, 400) || null,
      email,
      emailPlaceholder: emails.length === 0,
      size: Math.min(toInt(get("size")), 1_000_000),
      year: year >= 1800 && year <= currentYear ? year : 0,
      type: typeMatch ?? DEFAULT_TYPE,
      typeDefault: !typeMatch,
      partial: get("extraction_status").toLowerCase() === "partial",
      state: "ready",
    };

    const optedOut = ["1", "true", "yes"].includes(get("opted_out").toLowerCase());

    if (!domain || !domain.includes(".") || name.length < 2) {
      row.state = "invalid";
      row.stateReason = "Needs a valid domain and a company name";
    } else if (optedOut) {
      row.state = "opted_out";
      row.stateReason = "Company asked to be removed";
    } else if (seenDomains.has(domain) || (!row.emailPlaceholder && seenEmails.has(email))) {
      row.state = "duplicate";
      row.stateReason = "Appears more than once in this file";
    }

    if (domain) seenDomains.add(domain);
    if (!row.emailPlaceholder) seenEmails.add(email);
    rows.push(row);
  });

  return { rows };
}
