import { describe, expect, test } from "bun:test";

import { errorResponse } from "@pg_select1/shared";

import { request, signedInAs } from "../test/api";

const admin = await signedInAs("admin");

describe("the API", () => {
  test("a body sent as JSON that isn't answers 400", async () => {
    const res = await request("/api/connections", {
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
});
