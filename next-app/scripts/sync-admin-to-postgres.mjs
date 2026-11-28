#!/usr/bin/env node
/**
 * Queens Care Laboratories — Production Admin PostgreSQL Synchronization
 *
 * Runs during Netlify build pipeline (`netlify.toml`) when DATABASE_URL is available:
 * 1. Reads the verified admin account from data/local-db.json.
 * 2. Idempotently upserts the admin user into Neon PostgreSQL via Prisma.
 * 3. Preserves role = "admin", status = "active", isActive = true, tokenVersion, and passwordHash.
 * 4. Never exposes or logs secrets, passwords, or connection strings.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const DB_PATH = resolve(__dirname, "../data/local-db.json");
const TARGET_EMAIL = "admin@queenscare.in";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log("ℹ️  DATABASE_URL is not set in this environment. Skipping PostgreSQL admin sync.");
    return;
  }

  if (!existsSync(DB_PATH)) {
    console.warn(`⚠️ Source local-db.json not found at ${DB_PATH}. Skipping admin sync.`);
    return;
  }

  const raw = readFileSync(DB_PATH, "utf8");
  const localDb = JSON.parse(raw);

  if (!Array.isArray(localDb.users)) {
    console.warn("⚠️ No users array found in local-db.json. Skipping admin sync.");
    return;
  }

  const admin = localDb.users.find(
    (u) => String(u.email).toLowerCase() === TARGET_EMAIL.toLowerCase()
  );

  if (!admin || !admin.passwordHash) {
    console.warn(`⚠️ Target admin user (${TARGET_EMAIL}) with valid passwordHash not found in local-db.json.`);
    return;
  }

  console.log(`[Admin Sync] Syncing ${TARGET_EMAIL} to PostgreSQL via Prisma...`);

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const upserted = await prisma.user.upsert({
      where: { email: TARGET_EMAIL },
      update: {
        name: admin.name || "Queens Care Admin",
        role: "admin",
        status: "active",
        isActive: true,
        passwordHash: admin.passwordHash,
        tokenVersion: admin.tokenVersion || 1,
      },
      create: {
        id: admin.id || "usr-admin-1",
        email: TARGET_EMAIL,
        name: admin.name || "Queens Care Admin",
        role: "admin",
        status: "active",
        isActive: true,
        passwordHash: admin.passwordHash,
        tokenVersion: admin.tokenVersion || 1,
      },
    });

    console.log(`[Admin Sync] ✓ Admin user synchronized successfully:`, {
      id: upserted.id,
      email: upserted.email,
      role: upserted.role,
      status: upserted.status,
      isActive: upserted.isActive,
      tokenVersion: upserted.tokenVersion,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[Admin Sync] ❌ Failed to synchronize admin user to PostgreSQL:", err.message);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[Admin Sync] Unexpected error:", err);
});
