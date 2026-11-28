import { NextResponse } from "next/server";
import { join, normalize, resolve, extname, sep } from "path";
import { existsSync, readFileSync, statSync } from "fs";
import { currentSession } from "@/lib/auth";

// MIME type dictionary for reliable static asset delivery
const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".pdf": "application/pdf",
  ".json": "application/json",
};

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const pathSegments = (await params).path;
    if (!pathSegments || pathSegments.length === 0) {
      return new NextResponse("File Not Found", { status: 404 });
    }

    // Sanitize path to prevent directory traversal
    const safeSubPath = normalize(pathSegments.join("/")).replace(/^(\.\.[\/\\])+/, "");

    // Check sensitive document protection (resumes, B2B tax/legal certificates)
    const isSensitive = safeSubPath.startsWith("resumes/") || 
                        safeSubPath.startsWith("b2b-documents/") || 
                        safeSubPath === "resumes" || 
                        safeSubPath === "b2b-documents";

    if (isSensitive) {
      const session = await currentSession();
      if (!session || (session.role !== "admin" && (session.role as string) !== "staff")) {
        return new NextResponse(
          JSON.stringify({ error: "Access to private document requires admin authentication" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    // Search locations strictly scoped to uploads directories
    const uploadsDir = resolve(process.cwd(), "public", "uploads");
    const dataUploadsDir = resolve(process.cwd(), "data", "uploads");
    const allowedRoots = [uploadsDir, dataUploadsDir];

    const candidatePaths = [
      join(uploadsDir, safeSubPath),
      join(dataUploadsDir, safeSubPath),
    ];

    let foundPath = "";
    for (const p of candidatePaths) {
      const resolved = resolve(p);
      // Ensure resolved path is strictly within an allowed root
      const isAllowed = allowedRoots.some(
        (root) => resolved === root || resolved.startsWith(root + sep)
      );

      if (isAllowed && existsSync(resolved)) {
        const st = statSync(resolved);
        if (st.isFile()) {
          foundPath = resolved;
          break;
        }
      }
    }

    if (!foundPath) {
      return new NextResponse("File Not Found", { status: 404 });
    }

    const ext = extname(foundPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const fileBuffer = readFileSync(foundPath);
    const stat = statSync(foundPath);

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(stat.size),
      "X-Content-Type-Options": "nosniff",
    };

    if (isSensitive) {
      headers["Cache-Control"] = "private, no-cache, no-store, must-revalidate";
    } else {
      headers["Cache-Control"] = "public, max-age=31536000, immutable";
      headers["Access-Control-Allow-Origin"] = "*";
    }

    return new NextResponse(fileBuffer, {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("Error serving upload static asset:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
