import { PrismaClient } from "@prisma/client";

/**
 * Lazy PostgreSQL client for Neon.
 *
 * The dashboard must still render in demo mode when DATABASE_URL is absent,
 * so importing this module never opens a connection. Database callers are
 * already gated by HAS_DATABASE; the first real query constructs the client.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function buildClient(): PrismaClient {
  if (!process.env.DATABASE_URL) {
    throw new Error("No PostgreSQL database configured. Set DATABASE_URL.");
  }

  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

function getClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = buildClient();
  }
  return globalForPrisma.prisma;
}

/**
 * Proxy keeps existing `prisma.user.findMany()` call sites unchanged while
 * deferring construction until a guarded database operation actually runs.
 */
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getClient();
    const value = Reflect.get(client as object, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
