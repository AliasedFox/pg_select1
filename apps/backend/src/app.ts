import { Hono, type MiddlewareHandler } from "hono";

import { auth } from "./auth";
import { HttpError, MAX_BODY_BYTES, registerEndpoints } from "./endpoint";
import { endpoints } from "./modules";

// Bun closes a connection that's quiet for longer, as one waiting on a slow query is: this
// outlasts the statement timeouts (30 s), which are what stop a long one.
const IDLE_TIMEOUT_SECONDS = 120;

/**
 * Builds the Hono app with Better Auth, every module's endpoints and, when given, the web app
 * after them. It doesn't listen: {@link serve} does.
 */
export function createApp(options: { web?: MiddlewareHandler } = {}): Hono {
  const app = new Hono();
  // Turns away a body that says it's too large, by its length. Hono's `bodyLimit` would touch
  // every body as a stream, after which Bun hands the MCP SDK an unreadable one; a body sent
  // without its length is checked where it's read instead: `readBody`, and the MCP SDK.
  // What's refused is read and dropped, as Node does: Bun would otherwise read what's left of it
  // as the next request on the connection.
  app.use("/api/*", async (c, next) => {
    if (Number(c.req.header("content-length")) > MAX_BODY_BYTES) {
      await c.req.raw.body?.pipeTo(new WritableStream());
      throw new HttpError(413, "The request is too large");
    }
    await next();
  });
  app.all("/api/auth/*", (c) => auth.handler(c.req.raw));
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

/** Serves an app with Bun on a port, or on any free one for 0, as tests do. */
export function serve(app: Hono, port: number): Bun.Server<undefined> {
  return Bun.serve({ port, fetch: app.fetch, idleTimeout: IDLE_TIMEOUT_SECONDS });
}
