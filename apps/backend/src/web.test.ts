import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApp } from "./app";
import { contentSecurityPolicy, listWebDir, serveWeb } from "./web";

// A web app's build, as Vite writes it, served after the API as `pg_select1 serve` does.
const dir = await mkdtemp(join(tmpdir(), "pg_select1-web-"));
await mkdir(join(dir, "assets"));
const indexHtml = `<script>var theme = "dark";</script><h1>pg_select1</h1><script type="module" src="/assets/index-abc123.js"></script>`;
await writeFile(join(dir, "index.html"), indexHtml);
await writeFile(join(dir, "favicon.svg"), "<svg/>");
await writeFile(join(dir, "assets/index-abc123.js"), "console.log(1);");
const app = createApp({ web: await serveWeb(await listWebDir(dir)) });

function get(path: string, init: RequestInit = {}) {
  return app.fetch(new Request(`http://localhost${path}`, init));
}

test("serves the build's files, caching only what's under /assets/ for good", async () => {
  const asset = await get("/assets/index-abc123.js");
  const icon = await get("/favicon.svg");

  expect(asset.status).toBe(200);
  expect(asset.headers.get("content-type")).toStartWith("text/javascript");
  expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(await asset.text()).toBe("console.log(1);");
  expect(icon.headers.get("cache-control")).toBe("no-cache");
});

test("answers index.html for any page a browser asks for, since the app routes itself", async () => {
  const res = await get("/explore/some-database", { headers: { accept: "text/html,*/*;q=0.8" } });

  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toStartWith("text/html");
  expect(await res.text()).toBe(indexHtml);
  expect((await get("/", { method: "HEAD" })).status).toBe(200);
});

test("answers 404 for what isn't a page: the API, a missing asset, or a request for JSON", async () => {
  const html = { headers: { accept: "text/html" } };

  expect((await get("/api/nothing-here", html)).status).toBe(404);
  expect((await get("/assets/missing.js", html)).status).toBe(404);
  expect((await get("/explore", { headers: { accept: "application/json" } })).status).toBe(404);
  expect((await get("/explore", { method: "POST" })).status).toBe(404);
});

test("leaves the API's own answers alone", async () => {
  const res = await get("/health", { headers: { accept: "text/html" } });

  expect(res.headers.get("content-type")).toStartWith("application/json");
});

test("serves pages with a Content-Security-Policy allowing only their own scripts", async () => {
  const res = await get("/explore", { headers: { accept: "text/html" } });
  const csp = res.headers.get("content-security-policy");

  expect(csp).toBe(contentSecurityPolicy(indexHtml));
  // The inline script, by its hash; the one with a `src` is pg_select1's own.
  const hash = new Bun.CryptoHasher("sha256").update('var theme = "dark";').digest("base64");
  expect(csp).toContain(`script-src 'self' 'sha256-${hash}';`);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("unsafe-eval");
});
