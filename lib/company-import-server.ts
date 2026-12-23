import { prisma } from "@/lib/prisma";
import { hostOf } from "@/lib/company-import";

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Which domains and emails are already on the platform.
export async function findExisting(domains: string[], emails: string[]) {
  const found = { domains: new Set<string>(), emails: new Set<string>() };

  for (const group of chunks(domains, 100)) {
    const imported = await prisma.companyProfile.findMany({
      where: { domain: { in: group } },
      select: { domain: true },
    });
    imported.forEach((c) => c.domain && found.domains.add(c.domain));

    // Companies that signed up themselves have a website but no domain column.
    const bySite = await prisma.companyProfile.findMany({
      where: { OR: group.map((d) => ({ website: { contains: d, mode: "insensitive" as const } })) },
      select: { website: true },
    });
    for (const c of bySite) {
      const host = hostOf(c.website);
      if (host && group.includes(host)) found.domains.add(host);
    }
  }

  for (const group of chunks(emails, 200)) {
    const users = await prisma.user.findMany({
      where: { email: { in: group } },
      select: { email: true },
    });
    users.forEach((u) => u.email && found.emails.add(u.email.toLowerCase()));
  }

  return found;
}
