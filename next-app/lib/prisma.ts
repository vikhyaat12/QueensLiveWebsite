import { PrismaClient } from "@prisma/client";

export class DatabaseConfigurationError extends Error {
  constructor(
    message = "CRITICAL_DATABASE_CONFIGURATION_ERROR: Production environment strictly requires PostgreSQL. DATABASE_URL environment variable is missing or empty."
  ) {
    super(message);
    this.name = "DatabaseConfigurationError";
  }
}

export const isProduction = process.env.NODE_ENV === "production";
export const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);

/**
 * Asserts that the database is properly configured for the current environment.
 * In production (NODE_ENV === "production"), throws DatabaseConfigurationError
 * if DATABASE_URL is not configured.
 */
export function assertDbReady(): void {
  if (isProduction && !hasDatabaseUrl) {
    throw new DatabaseConfigurationError();
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  var __qc_prisma: PrismaClient | any;
}

function createPrisma(): PrismaClient {
  if (process.env.NODE_ENV !== "production") {
    if (!global.__qc_prisma) global.__qc_prisma = new PrismaClient();
    return global.__qc_prisma;
  }
  return new PrismaClient();
}

function createSafeFallbackClient(): PrismaClient {
  return new Proxy({} as PrismaClient, {
    get(_target, prop) {
      if (typeof prop === "string") {
        return new Proxy({}, {
          get(_mTarget, method) {
            return async () => {
              if (isProduction) {
                throw new DatabaseConfigurationError();
              }
              throw new Error(`Prisma operation ${String(prop)}.${String(method)} called but DATABASE_URL is not set.`);
            };
          }
        });
      }
      return undefined;
    }
  });
}

export const prisma: PrismaClient = process.env.DATABASE_URL ? createPrisma() : createSafeFallbackClient();

export default prisma;
