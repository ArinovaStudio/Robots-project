/** True when the connection string points at a Neon-hosted database. */
export function isNeonDatabaseUrl(connectionString: string | undefined): boolean {
  if (!connectionString) return false
  try {
    const host = new URL(connectionString).hostname.toLowerCase()
    return host === "neon.tech" || host.endsWith(".neon.tech")
  } catch {
    return false
  }
}
