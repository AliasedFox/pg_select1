import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { request, signedInAs } from "../../../test/api";
import { rpc } from "../../../test/mcp";
import { tool } from "../../mcp";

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

  test("lists its tools, with only the ones that read marked read-only", async () => {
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
    const readOnly = Object.fromEntries(
      body.result.tools.map((t) => [t.name, t.annotations?.readOnlyHint]),
    );
    expect(readOnly).toEqual({
      list_databases: true,
      list_dashboards: true,
      get_dashboard: true,
      create_dashboard: false,
      update_dashboard: false,
      delete_dashboard: false,
      list_alerts: true,
      get_alert: true,
      create_alert: false,
      update_alert: false,
      delete_alert: false,
      list_alert_events: true,
      list_folders: true,
      create_folder: false,
      update_folder: false,
      delete_folder: false,
      list_saved_queries: true,
      get_saved_query: true,
      create_saved_query: false,
      update_saved_query: false,
      run_saved_query: true,
      list_schemas: true,
      list_tables: true,
      describe_table: true,
      check_fdw: true,
    });
  });

  test("registers every tool named in the list of names, and only those", async () => {
    const { cookie } = await signedInAs("viewer");
    const res = await request("/api/mcp", rpc("tools/list", {}, cookie));

    const body = z
      .object({ result: z.object({ tools: z.array(z.object({ name: z.string() })) }) })
      .parse(await res.json());
    expect(body.result.tools.map((t) => t.name).toSorted()).toEqual(Object.values(tool).toSorted());
  });
});

test("GET and DELETE /api/mcp answer 405, since there are no MCP sessions", async () => {
  expect((await request("/api/mcp")).status).toBe(405);
  expect((await request("/api/mcp", { method: "DELETE" })).status).toBe(405);
});
