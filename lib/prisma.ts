import { PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"
import { PrismaPg } from "@prisma/adapter-pg"
import { neonConfig } from "@neondatabase/serverless"
import { Pool } from "pg"
import ws from "ws"
import { isNeonDatabaseUrl } from "./database-url"

neonConfig.webSocketConstructor = ws
const TRANSIENT_PATTERNS = [
  "connection terminated",
  "connection closed",
  "connection refused",
  "server closed the connection",
  "terminating connection",
  "econnreset",
  "etimedout",
  "econnrefused",
  "websocket",
  "timeout exceeded when trying to connect",
  "can't reach database server",
  "control plane request failed",
  "the database system is starting up",
  "the database system is resuming",
]
const TRANSIENT_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"])

function isTransient(err: unknown): boolean {
  const e = err as { code?: string; message?: string; cause?: { message?: string } }
  if (e?.code && TRANSIENT_CODES.has(e.code)) return true
  const text = `${e?.message ?? ""} ${e?.cause?.message ?? ""}`.toLowerCase()
  return TRANSIENT_PATTERNS.some((p) => text.includes(p))
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Fail fast and retry rather than hanging while a database wakes up or fails over.
const CONNECTION_TIMEOUT_MS = 10_000
// Drop idle sockets before the server does, so we rarely reuse a dead one.
const IDLE_TIMEOUT_MS = 10_000

// Neon's serverless driver only speaks to Neon (it connects over WebSocket), so
// any other PostgreSQL server, including production, uses the node-postgres driver.
function createAdapter(connectionString: string) {
  const options = {
    connectionString,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
  }
  const onPoolError = (err: Error) =>
    console.warn("[prisma] pool error (will reconnect):", err.message)

  if (isNeonDatabaseUrl(connectionString)) {
    return new PrismaNeon(options, { onPoolError })
  }

  const pool = new Pool(options)
  pool.on("error", onPoolError)
  return new PrismaPg(pool, { onPoolError })
}

function createClient() {
  const adapter = createAdapter(process.env.DATABASE_URL!)

  return new PrismaClient({ adapter }).$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const maxAttempts = 4
          for (let attempt = 1; ; attempt++) {
            try {
              return await query(args)
            } catch (err) {
              if (attempt >= maxAttempts || !isTransient(err)) throw err
              await sleep(400 * attempt) // 400ms, 800ms, 1200ms: covers Neon wake-up
            }
          }
        },
      },
    },
  })
}

type ExtendedPrisma = ReturnType<typeof createClient>

const globalForPrisma = global as unknown as { prisma?: ExtendedPrisma }

export const prisma = globalForPrisma.prisma || createClient()

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma