import { Hono, type MiddlewareHandler } from "hono";
import { secureHeaders } from "hono/secure-headers";

import { auth } from "./auth";
import { HttpError, MAX_BODY_BYTES, registerEndpoints } from "./endpoint";
import { readEnv } from "./env";
import { addressList, CLIENT_ADDRESS_HEADER, clientAddress } from "./ip";
import { endpoints } from "./modules";

// Bun closes a connection that's quiet for longer, as one waiting on a slow query is: this
// outlasts the statement timeouts (30 s), which are what stop a long one.
const IDLE_TIMEOUT_SECONDS = 120;

// Methods a browser sends from any site without asking first, which change nothing here.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// What {@link serve} hands the app about each request's connection.
interface Connection {
  // The address it comes from, as Bun has it.
  address?: string;
}

// Reads and drops a refused request's body, as Node does: Bun would otherwise read what's left of
// it as the next request on the connection.
async function dropBody(request: Request): Promise<void> {
  await request.body?.pipeTo(new WritableStream());
}

/**
 * Builds the Hono app with Better Auth, every module's endpoints and, when given, the web app
 * after them. It doesn't listen: {@link serve} does.
 */
export function createApp(options: { web?: MiddlewareHandler } = {}): Hono<{
  Bindings: Connection;
}> {
  const env = readEnv();
  const origins = new Set([new URL(env.PG_SELECT1_URL).origin, ...env.trustedOrigins]);
  const proxies = addressList(env.trustedProxies);

  const app = new Hono<{ Bindings: Connection }>();
  // On every answer: never in a frame on another site (clickjacking), no guessing a file's type,
  // no Referer, so a set-password link's token stays in the address bar, and over HTTPS, HTTPS
  // only from then on. The web app's pages add a Content-Security-Policy (`web.ts`).
  app.use(
    secureHeaders({
      xFrameOptions: "DENY",
      strictTransportSecurity: env.PG_SELECT1_URL.startsWith("https:"),
    }),
  );
  // Turns away a body that says it's too large, by its length. Hono's `bodyLimit` would touch
  // every body as a stream, after which Bun hands the MCP SDK an unreadable one; a body sent
  // without its length is checked where it's read instead: `readBody`, and the MCP SDK.
  app.use("/api/*", async (c, next) => {
    if (Number(c.req.header("content-length")) > MAX_BODY_BYTES) {
      await dropBody(c.req.raw);
      throw new HttpError(413, "The request is too large");
    }
    await next();
  });
  // Turns away a change sent by a page on another site, with its visitor's session cookie
  // (request forgery). A browser always says where such a request comes from; an MCP client or
  // a script, which says nothing, isn't a browser, and has to have the cookie to be signed in.
  // Better Auth checks its own endpoints the same way.
  app.use("/api/*", async (c, next) => {
    const origin = c.req.header("origin");
    if (!SAFE_METHODS.has(c.req.method) && origin !== undefined && !origins.has(origin)) {
      await dropBody(c.req.raw);
      throw new HttpError(403, "Requests from other sites aren't allowed");
    }
    await next();
  });
  // Better Auth is handed who sent the request, worked out here, since what it would read
  // (X-Forwarded-For) is whatever the client wrote, unless a trusted proxy wrote it.
  app.all("/api/auth/*", (c) => {
    const headers = new Headers(c.req.raw.headers);
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- an app handed requests without `serve`, as in tests, has no bindings
    const address = clientAddress(c.env?.address, c.req.header("x-forwarded-for"), proxies);
    if (address === undefined) headers.delete(CLIENT_ADDRESS_HEADER);
    else headers.set(CLIENT_ADDRESS_HEADER, address);
    return auth.handler(new Request(c.req.raw, { headers }));
  });
  registerEndpoints(app, endpoints);
  if (options.web) app.get("*", options.web);

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: "Internal server error" }, 500);
  });

  return app;
}

/**
 * Serves an app with Bun on a port, or on any free one for 0, as tests do, telling it the address
 * each request's connection comes from.
 */
export function serve(app: Hono<{ Bindings: Connection }>, port: number): Bun.Server<undefined> {
  return Bun.serve({
    port,
    fetch: (request, server) => app.fetch(request, { address: server.requestIP(request)?.address }),
    idleTimeout: IDLE_TIMEOUT_SECONDS,
  });
}
