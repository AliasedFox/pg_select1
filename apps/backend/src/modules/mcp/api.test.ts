import { describe, expect, test } from "bun:test";

import { explorableConnectionList } from "@pg_select1/shared";
import { z } from "zod";

import { request, signedInAs } from "../../../test/api";
import { db } from "../../db";

// What an MCP client sends: a JSON-RPC message, accepting JSON or an event stream back.
function rpc(method: string, params: unknown, cookie?: string): RequestInit {
  return {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: {
      accept: "application/json, text/event-stream",
      ...(cookie === undefined ? {} : { cookie }),
    },
  };
}

async function addConnection(visible: boolean) {
  const name = `mcp_${crypto.randomUUID().slice(0, 8)}`;
  const row = await db.orm.public.Connection.select("id").create({
    name,
    host: "localhost",
    port: 5432,
    database: "postgres",
    username: "postgres",
    sslMode: "disable",
    visible,
  });
  return { id: row.id, name };
}

describe("POST /api/mcp", () => {
  test("answers 401 to nobody", async () => {
    const res = await request("/api/mcp", rpc("tools/list", {}));
    expect(res.status).toBe(401);
  });

  test("initializes as pg_select1 with tools", async () => {
    const { cookie } = await signedInAs("viewer");
    const res = await request(
      "/api/mcp",
      rpc(
        "initialize",
        {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
        cookie,
      ),
    );

    expect(res.status).toBe(200);
    const body = z
      .object({
        result: z.object({
          serverInfo: z.object({ name: z.string() }),
          capabilities: z.object({ tools: z.unknown() }),
        }),
      })
      .parse(await res.json());
    expect(body.result.serverInfo.name).toBe("pg_select1");
    expect(body.result.capabilities.tools).toBeDefined();
  });

  test("lists list_connections as a read-only tool", async () => {
    const { cookie } = await signedInAs("viewer");
    const res = await request("/api/mcp", rpc("tools/list", {}, cookie));

    const body = z
      .object({
        result: z.object({
          tools: z.array(
            z.object({
              name: z.string(),
              annotations: z.object({ readOnlyHint: z.boolean().optional() }).optional(),
            }),
          ),
        }),
      })
      .parse(await res.json());
    expect(body.result.tools.map((t) => t.name)).toEqual(["list_connections"]);
    expect(body.result.tools[0]?.annotations?.readOnlyHint).toBe(true);
  });

  test("list_connections answers what the caller can explore, hidden ones for admins only", async () => {
    const shown = await addConnection(true);
    const hidden = await addConnection(false);
    const viewer = await signedInAs("viewer");
    const admin = await signedInAs("admin");

    async function call(cookie: string) {
      const res = await request(
        "/api/mcp",
        rpc("tools/call", { name: "list_connections", arguments: {} }, cookie),
      );
      expect(res.status).toBe(200);
      const body = z
        .object({ result: z.object({ structuredContent: explorableConnectionList }) })
        .parse(await res.json());
      return body.result.structuredContent.connections;
    }

    const forViewer = await call(viewer.cookie);
    expect(forViewer).toContainEqual(shown);
    expect(forViewer).not.toContainEqual(hidden);

    const forAdmin = await call(admin.cookie);
    expect(forAdmin).toContainEqual(shown);
    expect(forAdmin).toContainEqual(hidden);
  });
});

test("GET and DELETE /api/mcp answer 405, since there are no MCP sessions", async () => {
  expect((await request("/api/mcp")).status).toBe(405);
  expect((await request("/api/mcp", { method: "DELETE" })).status).toBe(405);
});
