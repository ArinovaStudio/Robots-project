/**
 * Serves locally stored uploads from the custom server.
 *
 * `next start` only knows the files that were in `public/` when it booted, so a
 * file uploaded at runtime returns 404 unless something else serves it. This
 * handler owns every `/uploads/` request.
 *
 * Imported by `server.ts`, which is compiled with plain `tsc`: use relative
 * imports only (no `@/` aliases).
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream";

const URL_PREFIX = "/uploads/";
/** Top-level upload folders that hold identity documents: admins only. */
const ADMIN_ONLY_FOLDERS = new Set(["verification"]);

/** Types that are safe to render in the browser. Everything else downloads. */
const INLINE_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".pdf": "application/pdf",
};

export interface UploadsHandlerOptions {
  /** Directory that `/uploads/` maps to. */
  rootDir: string;
  /** Decides whether the request may read admin-only folders. */
  isAdmin: (req: IncomingMessage) => Promise<boolean>;
}

type ByteRange = { start: number; end: number };

/** Returns the path relative to the uploads root, or null if it is not safe. */
function parseRelativePath(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname.slice(URL_PREFIX.length));
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const segments = decoded.split("/");
  // Rejects empty segments, "." / ".." and hidden files.
  if (segments.some((segment) => segment === "" || segment.startsWith("."))) return null;
  return segments.join("/");
}

/** `undefined`: no usable Range header. `null`: the range cannot be satisfied. */
function parseRange(header: string | undefined, size: number): ByteRange | null | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (match[1] === "" && match[2] === "")) return undefined;

  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0 || size === 0) return null;
    return { start: Math.max(size - suffix, 0), end: size - 1 };
  }

  const start = Number(match[1]);
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (start >= size || start > end) return null;
  return { start, end };
}

function reply(res: ServerResponse, status: number, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end();
}

function fileHeaders(relativePath: string, adminOnly: boolean): Record<string, string> {
  const inlineType = INLINE_TYPES[path.extname(relativePath).toLowerCase()];
  return {
    "Content-Type": inlineType ?? "application/octet-stream",
    "Content-Disposition": inlineType ? "inline" : "attachment",
    "X-Content-Type-Options": "nosniff",
    // A sandboxed PDF will not open in the browser's viewer.
    ...(inlineType === "application/pdf"
      ? {}
      : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
    // Upload filenames are timestamped, so public files never change in place.
    "Cache-Control": adminOnly ? "private, no-store" : "public, max-age=31536000, immutable",
    "Accept-Ranges": "bytes",
  };
}

async function serve(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  { rootDir, isAdmin }: UploadsHandlerOptions
) {
  const relativePath = parseRelativePath(pathname);
  if (relativePath === null) return reply(res, 404);

  const adminOnly = ADMIN_ONLY_FOLDERS.has(relativePath.split("/")[0].toLowerCase());
  // 404 rather than 403, so the response does not confirm that a document exists.
  if (adminOnly && !(await isAdmin(req))) return reply(res, 404);

  const filePath = path.join(rootDir, relativePath);
  const info = await stat(filePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR" || error.code === "ENAMETOOLONG") {
      return null;
    }
    throw error;
  });
  if (!info?.isFile()) return reply(res, 404);

  const range = parseRange(req.headers.range, info.size);
  if (range === null) return reply(res, 416, { "Content-Range": `bytes */${info.size}` });

  const headers = fileHeaders(relativePath, adminOnly);
  headers["Content-Length"] = String(range ? range.end - range.start + 1 : info.size);
  if (range) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${info.size}`;

  res.writeHead(range ? 206 : 200, headers);
  if (req.method === "HEAD") return void res.end();

  pipeline(createReadStream(filePath, range), res, (error) => {
    // A client that closes the connection early is normal for video seeking.
    if (error && error.code !== "ERR_STREAM_PREMATURE_CLOSE") {
      console.error("[uploads] stream failed:", error.message);
    }
  });
}

/** Returns a handler that reports whether it took ownership of the request. */
export function createUploadsHandler(options: UploadsHandlerOptions) {
  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const pathname = (req.url ?? "").split("?")[0];
    if (!pathname.startsWith(URL_PREFIX)) return false;

    if (req.method !== "GET" && req.method !== "HEAD") {
      reply(res, 405, { Allow: "GET, HEAD" });
      return true;
    }

    serve(req, res, pathname, options).catch((error) => {
      console.error("[uploads] request failed:", error);
      if (res.headersSent) res.destroy();
      else reply(res, 500);
    });
    return true;
  };
}
