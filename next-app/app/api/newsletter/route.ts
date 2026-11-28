import { json } from "@/lib/http";
import { checkRateLimit, getClientIp, recordFailedAttempt, resetRateLimit } from "@/lib/rate-limiter";
import { fileDb } from "@/lib/commerce/file-db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const key = `newsletter:${ip}`;
  const limit = checkRateLimit(key, 5, 10 * 60 * 1000);
  if (!limit.allowed) return json({ error: "Too many subscription attempts. Please try again later." }, 429);

  const body = await request.json().catch(() => null);
  const email = String(body?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    recordFailedAttempt(key, 10 * 60 * 1000);
    return json({ error: "Enter a valid email address." }, 422);
  }

  const existing = fileDb.findOne("newsletterSubscribers", (item) => String(item.email || "").toLowerCase() === email);
  if (!existing) {
    fileDb.insert("newsletterSubscribers", { email, source: "homepage", subscribedAt: new Date().toISOString() });
  }
  resetRateLimit(key);
  return json({ ok: true, alreadySubscribed: Boolean(existing) });
}
