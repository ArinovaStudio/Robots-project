import { isNeonDatabaseUrl } from "@/lib/database-url";

describe("isNeonDatabaseUrl", () => {
  it("recognises Neon hosts", () => {
    expect(isNeonDatabaseUrl("postgresql://u:p@ep-cool-1.ap-southeast-1.aws.neon.tech/db?sslmode=require")).toBe(true);
  });

  it("treats other PostgreSQL servers as plain Postgres", () => {
    expect(isNeonDatabaseUrl("postgresql://u:p@app-postgres-rw.app.svc.cluster.local:5432/db")).toBe(false);
    expect(isNeonDatabaseUrl("postgresql://u:p@localhost:5432/db")).toBe(false);
  });

  it("does not match look-alike hosts or credentials mentioning neon.tech", () => {
    expect(isNeonDatabaseUrl("postgresql://u:p@evilneon.tech/db")).toBe(false);
    expect(isNeonDatabaseUrl("postgresql://u:neon.tech@localhost/db")).toBe(false);
  });

  it("returns false for missing or malformed values", () => {
    expect(isNeonDatabaseUrl(undefined)).toBe(false);
    expect(isNeonDatabaseUrl("not a url")).toBe(false);
  });
});
