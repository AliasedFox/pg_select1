import type { MiddlewareHandler } from "hono";

/** The web app's built files, by the URL path each is served at, as paths to read them from. */
export type WebFiles = Record<string, string>;

/** Lists a built web app's files (Vite's `dist/`), by the URL path each is served at. */
export async function listWebDir(dir: string): Promise<WebFiles> {
  const files: WebFiles = {};
  for await (const path of new Bun.Glob("**/*").scan({ cwd: dir })) {
    files[`/${path}`] = `${dir}/${path}`;
  }
  return files;
}

/**
 * Serves the web app: its files as they are, and `index.html` for any other page a browser asks
 * for, since the app routes in the browser. Every file is read into memory once, up front.
 *
 * Mount it after the API's endpoints: it answers every GET that accepts HTML.
 *
 * @throws {Error} when the files have no `/index.html`.
 */
export async function serveWeb(files: WebFiles): Promise<MiddlewareHandler> {
  const loaded = new Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>();
  for (const [urlPath, filePath] of Object.entries(files)) {
    const file = Bun.file(filePath);
    loaded.set(urlPath, { body: new Uint8Array(await file.arrayBuffer()), type: file.type });
  }
  const index = loaded.get("/index.html");
  if (!index) throw new Error("The web app's build has no index.html");

  return async (c, next) => {
    const { path } = c.req;
    const file = loaded.get(path);
    if (file) {
      // Vite puts a hash of their content in the names of what's under /assets/.
      const immutable = path.startsWith("/assets/");
      return c.body(file.body, 200, {
        "content-type": file.type,
        "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      });
    }
    const isPage = !path.startsWith("/api/") && !path.startsWith("/assets/");
    if (isPage && acceptsHtml(c.req.header("accept"))) {
      return c.body(index.body, 200, { "content-type": index.type, "cache-control": "no-cache" });
    }
    return next();
  };
}

// Whether an `Accept` header takes HTML, as a browser's does when it asks for a page. No header
// takes anything.
function acceptsHtml(accept: string | undefined): boolean {
  if (accept === undefined) return true;
  return accept.split(",").some((range) => {
    const [type = "", ...params] = range.split(";").map((part) => part.trim().toLowerCase());
    const refused = params.some((param) => /^q=0(\.0*)?$/.test(param));
    return !refused && ["text/html", "text/*", "*/*"].includes(type);
  });
}
