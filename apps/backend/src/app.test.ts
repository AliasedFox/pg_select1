import { describe, expect, test } from "bun:test";

import { errorResponse } from "@pg_select1/shared";
import { desc, eq } from "drizzle-orm";

import { apiUrl, request, signedInAs } from "../test/api";
import { db } from "./db";
import { sessions } from "./schema";

const admin = await signedInAs("admin");

describe("the API", () => {
  test("a body sent as JSON that isn't answers 400", async () => {
    const res = await request("/api/databases", {
      method: "POST",
      body: "{not json",
      headers: { cookie: admin.cookie },
    });

    expect(res.status).toBe(400);
    expect(errorResponse.parse(await res.json()).error).toBe("The request's body isn't valid JSON");
  });

  test("a body over 1 MB answers 413, signed in or not", async () => {
    const body = JSON.stringify({ sql: `select '${"x".repeat(1024 * 1024)}'` });
    const signedIn = await request("/api/saved-queries", {
      method: "POST",
      body,
      headers: { cookie: admin.cookie },
    });
    expect(signedIn.status).toBe(413);
    expect(errorResponse.parse(await signedIn.json()).error).toBe("The request is too large");

    // On the same connection: what was refused mustn't be read as the start of this.
    const signIn = await request("/api/auth/sign-in/email", { method: "POST", body });
    expect(signIn.status).toBe(413);
  });

  test("a body over 1 MB sent without its length answers 413 too", async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ sql: `select '${"x".repeat(1024 * 1024)}'` }),
    );
    const res = await request("/api/saved-queries", {
      method: "POST",
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      headers: { cookie: admin.cookie },
    });

    expect(res.status).toBe(413);
    expect(errorResponse.parse(await res.json()).error).toBe("The request is too large");
  });

  test("a path that isn't there answers 404 as JSON", async () => {
    const res = await request("/api/nothing-here");

    expect(res.status).toBe(404);
    expect(errorResponse.parse(await res.json()).error).toBe("Not found");
  });

  test("a change sent from another site answers 403, before it's read", async () => {
    const res = await request("/api/saved-queries", {
      method: "POST",
      body: JSON.stringify({ name: "Forged" }),
      headers: { cookie: admin.cookie, origin: "https://evil.example" },
    });

    expect(res.status).toBe(403);
    expect(errorResponse.parse(await res.json()).error).toBe(
      "Requests from other sites aren't allowed",
    );
  });

  test("a read from another site, or a change sent without an origin, as a script's, goes through", async () => {
    const read = await request("/api/me", {
      headers: { cookie: admin.cookie, origin: "https://evil.example" },
    });
    expect(read.status).toBe(200);

    // Not a browser: it got past the origin check, to the body's.
    const script = await fetch(`${apiUrl}/api/databases`, {
      method: "POST",
      body: "{not json",
      headers: { cookie: admin.cookie, "content-type": "application/json" },
    });
    expect(script.status).toBe(400);
  });

  test("answers with headers that keep it out of frames and its files' types as they are", async () => {
    const res = await request("/api/nothing-here");

    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    // Over plain HTTP, as here, there's no HTTPS to insist on.
    expect(res.headers.get("strict-transport-security")).toBeNull();
  });

  test("a session is saved with the address a trusted proxy saw, not one the client wrote", async () => {
    const user = await signedInAs("viewer");
    // The test's connection is from localhost, which is trusted as a proxy by default.
    const res = await request("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email: user.email, password: user.password }),
      headers: { "x-forwarded-for": "192.0.2.66, 198.51.100.1" },
    });
    expect(res.status).toBe(200);

    const [session] = await db
      .select({ ipAddress: sessions.ipAddress })
      .from(sessions)
      .where(eq(sessions.userId, user.id))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    expect(session?.ipAddress).toBe("198.51.100.1");
  });
});
