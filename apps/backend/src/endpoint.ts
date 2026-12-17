import type { Context, Env, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

import { getSessionUser, type SessionUser } from "./auth";

/** One route of the API that anyone can call, signed in or not. */
interface PublicEndpoint {
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  access: "public";
  handler: (c: Context) => Promise<Response> | Response;
}

/** One route of the API that needs someone signed in, or, for `admin`, an admin. */
interface SignedInEndpoint {
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  access: "user" | "admin";
  handler: (c: Context, user: SessionUser) => Promise<Response> | Response;
}

/**
 * One route of the API: its method, its path, who may call it and what answers it. `access` has
 * no default, so every endpoint says whether it's public.
 */
export type Endpoint = PublicEndpoint | SignedInEndpoint;

/** The largest body the API reads: SQL, a dashboard, a sign-in are all far smaller. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** An error a handler throws to answer with a status and a message, like a 404 or a 409. */
export class HttpError extends Error {
  override name = "HttpError";

  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Parses a request's body, or anything else from it, with `schema`.
 *
 * @throws {HttpError} a 400 naming what's wrong when it doesn't match.
 */
export function parseRequest<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw new HttpError(400, `${where}${issue?.message ?? "Invalid request"}`);
  }
  return result.data;
}

/**
 * Reads a request's JSON body, for {@link parseRequest} to check: `undefined` when it has none or
 * it isn't sent as JSON.
 *
 * @throws {HttpError} a 413 when it's over {@link MAX_BODY_BYTES}, which the app checks first
 *   only for a body sent with its length, and a 400 when it's sent as JSON but isn't.
 */
export async function readBody(c: Context): Promise<unknown> {
  if (!/^application\/json\b/i.test(c.req.header("content-type") ?? "")) return undefined;
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > MAX_BODY_BYTES) throw new HttpError(413, "The request is too large");
  const text = new TextDecoder().decode(bytes);
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "The request's body isn't valid JSON");
  }
}

/**
 * Mounts endpoints on an app, checking the caller's session for those that aren't public
 * (401 when nobody is signed in, 403 when an admin endpoint isn't called by an admin). What a
 * handler throws goes to the app's `onError`.
 */
export function registerEndpoints<E extends Env>(
  app: Hono<E>,
  endpoints: readonly Endpoint[],
): void {
  for (const endpoint of endpoints) {
    app[endpoint.method](endpoint.path, async (c) => {
      if (endpoint.access === "public") return endpoint.handler(c);
      const user = await getSessionUser(c.req.raw.headers);
      if (!user) throw new HttpError(401, "Sign in first");
      if (endpoint.access === "admin" && user.role !== "admin") {
        throw new HttpError(403, "Only admins can do that");
      }
      return endpoint.handler(c, user);
    });
  }
}
