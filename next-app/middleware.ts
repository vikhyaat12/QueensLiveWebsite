import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Edge-safe perimeter for truly private admin-only routes.
const PRIVATE_PREFIXES = ["/admin", "/analytics", "/uploads/resumes", "/uploads/b2b-documents"];

interface EdgeSessionPayload {
  sub: string;
  role: string;
  name: string;
  email: string;
  exp: number;
}

async function verifySessionTokenEdge(token?: string): Promise<EdgeSessionPayload | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [dataB64, sigB64] = parts;
  if (!dataB64 || !sigB64) return null;

  const secret = process.env.AUTH_SECRET || process.env.JWT_SECRET || "queens-care-local-development-secret-change-before-deployment";
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    // Convert base64url signature to raw bytes
    const sigBase64 = sigB64.replace(/-/g, "+").replace(/_/g, "/");
    const pad = sigBase64.length % 4 ? "=".repeat(4 - (sigBase64.length % 4)) : "";
    const rawSig = Uint8Array.from(atob(sigBase64 + pad), (c) => c.charCodeAt(0));

    const isValid = await crypto.subtle.verify(
      "HMAC",
      key,
      rawSig,
      enc.encode(dataB64)
    );

    if (!isValid) return null;

    const payloadB64 = dataB64.replace(/-/g, "+").replace(/_/g, "/");
    const payloadPad = payloadB64.length % 4 ? "=".repeat(4 - (payloadB64.length % 4)) : "";
    const payload = JSON.parse(atob(payloadB64 + payloadPad)) as EdgeSessionPayload;

    if (payload.exp && payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const isPrivate = PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isPublicAdmin = pathname === "/admin/login";

  if (isPrivate && !isPublicAdmin) {
    const sessionToken = request.cookies.get("qc_session")?.value;
    const session = await verifySessionTokenEdge(sessionToken);

    const isAuthorized = session && (session.role === "admin" || session.role === "staff");

    if (!isAuthorized) {
      if (pathname.startsWith("/uploads/")) {
        return new NextResponse(JSON.stringify({ error: "Access to private document requires authentication" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        });
      }
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.search = `?redirect=${encodeURIComponent(pathname)}`;
      return NextResponse.redirect(url);
    }
  }

  const response = NextResponse.next();

  // If ?ref= is present in query parameters, capture the affiliate referral code in a 30-day cookie
  const ref = searchParams.get("ref");
  if (ref && ref.trim()) {
    response.cookies.set("qc_affiliate_ref", ref.trim().toUpperCase(), {
      maxAge: 30 * 24 * 60 * 60, // 30 days
      path: "/",
      sameSite: "lax",
      httpOnly: false,
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
