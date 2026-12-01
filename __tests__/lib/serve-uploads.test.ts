import { createServer, Server } from "node:http";
import { AddressInfo } from "node:net";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createUploadsHandler } from "@/lib/serve-uploads";

describe("createUploadsHandler", () => {
  let root: string;
  let server: Server;
  let base: string;
  let admin = false;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "uploads-"));
    await mkdir(path.join(root, "uploads", "posts"), { recursive: true });
    await mkdir(path.join(root, "uploads", "verification"), { recursive: true });
    await writeFile(path.join(root, "uploads", "posts", "a.png"), "0123456789");
    await writeFile(path.join(root, "uploads", "posts", "x.html"), "<script>alert(1)</script>");
    await writeFile(path.join(root, "uploads", "verification", "id.pdf"), "secret-id");
    await writeFile(path.join(root, "outside.txt"), "outside");

    const handleUpload = createUploadsHandler({
      rootDir: path.join(root, "uploads"),
      isAdmin: async () => admin,
    });
    server = createServer((req, res) => {
      if (handleUpload(req, res)) return;
      res.statusCode = 299;
      res.end("next");
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    admin = false;
  });

  it("passes through requests outside /uploads/", async () => {
    const res = await fetch(`${base}/explore`);
    expect(res.status).toBe(299);
  });

  it("serves a file written after startup, inline and with nosniff", async () => {
    await writeFile(path.join(root, "uploads", "posts", "late.jpg"), "late");
    const res = await fetch(`${base}/uploads/posts/late.jpg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("content-disposition")).toBe("inline");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("late");
  });

  it("forces active content to download instead of rendering", async () => {
    const res = await fetch(`${base}/uploads/posts/x.html`);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toBe("attachment");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("returns 404 for missing files and directories", async () => {
    expect((await fetch(`${base}/uploads/posts/nope.png`)).status).toBe(404);
    expect((await fetch(`${base}/uploads/posts`)).status).toBe(404);
  });

  it.each([
    "/uploads/..%2Foutside.txt",
    "/uploads/posts/..%2F..%2Foutside.txt",
    "/uploads/%00",
    "/uploads/%E0%A4%A",
  ])("rejects traversal and malformed path %s", async (url) => {
    const res = await fetch(`${base}${url}`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("outside");
  });

  it("hides verification documents from non-admins", async () => {
    const res = await fetch(`${base}/uploads/verification/id.pdf`);
    expect(res.status).toBe(404);
  });

  it("does not let an encoded path bypass the verification check", async () => {
    expect((await fetch(`${base}/uploads/posts/..%2Fverification%2Fid.pdf`)).status).toBe(404);
    expect((await fetch(`${base}/uploads//verification/id.pdf`)).status).toBe(404);
    expect((await fetch(`${base}/uploads/VERIFICATION/id.pdf`)).status).toBe(404);
  });

  it("serves verification documents to admins without caching", async () => {
    admin = true;
    const res = await fetch(`${base}/uploads/verification/id.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).toBe("secret-id");
  });

  it("supports byte ranges", async () => {
    const res = await fetch(`${base}/uploads/posts/a.png`, { headers: { Range: "bytes=2-4" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(await res.text()).toBe("234");

    const suffix = await fetch(`${base}/uploads/posts/a.png`, { headers: { Range: "bytes=-3" } });
    expect(await suffix.text()).toBe("789");
  });

  it("rejects unsatisfiable ranges", async () => {
    const res = await fetch(`${base}/uploads/posts/a.png`, { headers: { Range: "bytes=50-60" } });
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe("bytes */10");
  });

  it("answers HEAD without a body and refuses writes", async () => {
    const head = await fetch(`${base}/uploads/posts/a.png`, { method: "HEAD" });
    expect(head.headers.get("content-length")).toBe("10");
    expect((await fetch(`${base}/uploads/posts/a.png`, { method: "POST" })).status).toBe(405);
  });
});
