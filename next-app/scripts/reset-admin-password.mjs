#!/usr/bin/env node
/**
 * Queens Care Laboratories — Secure Admin Password Reset / Bootstrap
 *
 * Updates the admin credentials for admin@queenscare.in:
 * 1. Hashes the new password using existing Node.js crypto.scrypt implementation.
 * 2. Increments tokenVersion to invalidate all existing sessions across devices.
 * 3. Keeps role = "admin".
 * 4. Updates local-db.json (and PostgreSQL via Prisma if DATABASE_URL is set).
 * 5. Never logs, prints, or stores plaintext passwords.
 *
 * Usage:
 *   $env:NEW_ADMIN_PASSWORD="YourSecurePasswordHere"; node scripts/reset-admin-password.mjs; Remove-Item Env:\NEW_ADMIN_PASSWORD
 * Or interactively:
 *   node scripts/reset-admin-password.mjs
 */

import { scrypt as scryptCallback, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import readline from "node:readline";

const scrypt = promisify(scryptCallback);
const TARGET_EMAIL = "admin@queenscare.in";

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

async function promptPassword() {
  if (process.env.NEW_ADMIN_PASSWORD) {
    return process.env.NEW_ADMIN_PASSWORD.trim();
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((res) => {
    rl.question(`Enter new admin password for ${TARGET_EMAIL} (min 10 chars): `, (answer) => {
      rl.close();
      res(answer.trim());
    });
  });
}

async function main() {
  const password = await promptPassword();

  if (!password || password.length < 10) {
    console.error("❌ Error: Password must be at least 10 characters long.");
    process.exit(1);
  }

  console.log(`[1/3] Generating cryptographically secure scrypt hash...`);
  const passwordHash = await hashPassword(password);

  console.log(`[2/3] Updating local authentication store (data/local-db.json)...`);
  const dbPath = resolve(process.cwd(), "data", "local-db.json");
  if (!existsSync(dbPath)) {
    console.error(`❌ Error: Could not find database file at ${dbPath}`);
    process.exit(1);
  }

  const raw = readFileSync(dbPath, "utf8");
  const db = JSON.parse(raw);

  if (!Array.isArray(db.users)) {
    console.error("❌ Error: 'users' collection not found in local-db.json.");
    process.exit(1);
  }

  const userIdx = db.users.findIndex(
    (u) => String(u.email).toLowerCase() === TARGET_EMAIL.toLowerCase()
  );

  const now = new Date().toISOString();
  let nextTokenVersion = 1;

  if (userIdx !== -1) {
    const existing = db.users[userIdx];
    nextTokenVersion = (existing.tokenVersion || 1) + 1;
    db.users[userIdx] = {
      ...existing,
      role: "admin",
      status: "active",
      isActive: true,
      passwordHash,
      tokenVersion: nextTokenVersion,
      updatedAt: now,
    };
  } else {
    nextTokenVersion = 1;
    db.users.push({
      id: "usr-admin-1",
      email: TARGET_EMAIL,
      name: "Queens Care Admin",
      role: "admin",
      status: "active",
      isActive: true,
      passwordHash,
      tokenVersion: nextTokenVersion,
      createdAt: now,
      updatedAt: now,
    });
  }

  writeFileSync(dbPath, JSON.stringify(db, null, 2), "utf8");
  console.log(`  ✓ Updated user in local-db.json (tokenVersion bumped to ${nextTokenVersion} — all prior sessions invalidated)`);

  // Update Prisma if DATABASE_URL is present
  if (process.env.DATABASE_URL) {
    console.log(`[3/3] Updating production database (Prisma / PostgreSQL)...`);
    try {
      const { PrismaClient } = await import("@prisma/client");
      const prisma = new PrismaClient();
      await prisma.user.upsert({
        where: { email: TARGET_EMAIL },
        update: {
          passwordHash,
          tokenVersion: nextTokenVersion,
          role: "admin",
          isActive: true,
        },
        create: {
          email: TARGET_EMAIL,
          name: "Queens Care Admin",
          role: "admin",
          passwordHash,
          tokenVersion: nextTokenVersion,
          isActive: true,
        },
      });
      await prisma.$disconnect();
      console.log(`  ✓ Updated user in PostgreSQL via Prisma`);
    } catch (err) {
      console.warn(`  ⚠️ Could not update Prisma: ${err.message}`);
    }
  } else {
    console.log(`[3/3] DATABASE_URL not set; skipped Prisma update.`);
  }

  console.log("\n✅ Admin password successfully reset!");
  console.log(`Target: ${TARGET_EMAIL}`);
  console.log(`Role: admin`);
  console.log(`Sessions: All existing sessions invalidated (tokenVersion: ${nextTokenVersion})`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
