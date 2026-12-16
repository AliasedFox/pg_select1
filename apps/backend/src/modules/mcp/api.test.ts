import { describe, expect, test } from "bun:test";

import {
  dashboard,
  dashboardList,
  explorableConnectionList,
  savedQuery,
  savedQueryList,
} from "@pg_select1/shared";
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

// A tool's result: its structured content, or its error's text when it failed.
const toolResult = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })),
    structuredContent: z.unknown().optional(),
  }),
});

async function callTool(name: string, args: Record<string, unknown>, cookie: string) {
  const res = await request("/api/mcp", rpc("tools/call", { name, arguments: args }, cookie));
  expect(res.status).toBe(200);
  return toolResult.parse(await res.json()).result;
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
      list_connections: true,
      list_dashboards: true,
      get_dashboard: true,
      create_dashboard: false,
      update_dashboard: false,
      delete_dashboard: false,
      list_saved_queries: true,
      get_saved_query: true,
      create_saved_query: false,
      update_saved_query: false,
    });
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

describe("dashboard tools", () => {
  test("make, list, get, change and delete a dashboard", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addConnection(true);
    const saved = await request("/api/saved-queries", {
      method: "POST",
      body: JSON.stringify({ name: "Orders", sql: "select 1", connectionId: shop.id }),
      headers: { cookie },
    });
    const query = savedQuery.parse(await saved.json());

    const created = dashboard.parse(
      (
        await callTool(
          "create_dashboard",
          { name: "Sales", items: [{ title: "Today" }, { savedQueryId: query.id }] },
          cookie,
        )
      ).structuredContent,
    );
    expect(created).toMatchObject({ name: "Sales", scope: "personal", itemCount: 1 });
    expect(created.items.map((i) => i.kind)).toEqual(["title", "query"]);

    const listed = dashboardList.parse(
      (await callTool("list_dashboards", {}, cookie)).structuredContent,
    );
    expect(listed.dashboards.map((d) => d.id)).toContain(created.id);

    const got = dashboard.parse(
      (await callTool("get_dashboard", { id: created.id }, cookie)).structuredContent,
    );
    expect(got.items).toEqual(created.items);

    const changed = dashboard.parse(
      (
        await callTool(
          "update_dashboard",
          { id: created.id, name: "Sales by day", refreshMinutes: 5, items: [] },
          cookie,
        )
      ).structuredContent,
    );
    expect(changed).toMatchObject({ name: "Sales by day", refreshMinutes: 5, items: [] });

    const deleted = await callTool("delete_dashboard", { id: created.id }, cookie);
    expect(deleted.structuredContent).toEqual({ deleted: created.id });
    const gone = await callTool("get_dashboard", { id: created.id }, cookie);
    expect(gone.isError).toBe(true);
    expect(gone.content[0]?.text).toContain("There's no such dashboard");
  });

  test("see and change only what the caller could in the web app", async () => {
    const owner = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const personal = dashboard.parse(
      (await callTool("create_dashboard", { name: "Mine" }, owner.cookie)).structuredContent,
    );
    const shared = dashboard.parse(
      (await callTool("create_dashboard", { name: "Ours", scope: "global" }, owner.cookie))
        .structuredContent,
    );

    const listed = dashboardList.parse(
      (await callTool("list_dashboards", {}, viewer.cookie)).structuredContent,
    );
    expect(listed.dashboards.map((d) => d.id)).toContain(shared.id);
    expect(listed.dashboards.map((d) => d.id)).not.toContain(personal.id);

    const hidden = await callTool("get_dashboard", { id: personal.id }, viewer.cookie);
    expect(hidden.isError).toBe(true);

    const refused = await callTool("delete_dashboard", { id: shared.id }, viewer.cookie);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("can delete this dashboard");

    const sharing = await callTool(
      "create_dashboard",
      { name: "Everyone's", scope: "global" },
      viewer.cookie,
    );
    expect(sharing.isError).toBe(true);
  });
});

describe("saved query tools", () => {
  test("save, list, get and change a query, personal only", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addConnection(true);

    const created = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          {
            name: "Orders by day",
            sql: "select 1",
            connectionId: shop.id,
            display: { type: "chart", kind: "line" },
          },
          cookie,
        )
      ).structuredContent,
    );
    expect(created).toMatchObject({
      name: "Orders by day",
      scope: "personal",
      fdw: false,
      connection: shop,
      display: { type: "chart", kind: "line" },
    });

    const listed = savedQueryList.parse(
      (await callTool("list_saved_queries", {}, cookie)).structuredContent,
    );
    expect(listed.savedQueries.map((q) => q.id)).toContain(created.id);

    const got = savedQuery.parse(
      (await callTool("get_saved_query", { id: created.id }, cookie)).structuredContent,
    );
    expect(got).toEqual(created);

    const changed = savedQuery.parse(
      (
        await callTool(
          "update_saved_query",
          { id: created.id, sql: "select 2", fdw: true, description: "Across shops" },
          cookie,
        )
      ).structuredContent,
    );
    expect(changed).toMatchObject({
      sql: "select 2",
      fdw: true,
      connection: null,
      description: "Across shops",
      scope: "personal",
    });
  });

  test("can't share a query with everyone", async () => {
    const { cookie } = await signedInAs("admin");
    const shop = await addConnection(true);

    const created = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Shared?", sql: "select 1", connectionId: shop.id, scope: "global" },
          cookie,
        )
      ).structuredContent,
    );
    expect(created.scope).toBe("personal");

    const changed = savedQuery.parse(
      (await callTool("update_saved_query", { id: created.id, scope: "global" }, cookie))
        .structuredContent,
    );
    expect(changed.scope).toBe("personal");
  });

  test("checks where a query runs as the web app does", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addConnection(true);

    const nowhere = await callTool("create_saved_query", { name: "Q", sql: "select 1" }, cookie);
    expect(nowhere.isError).toBe(true);
    expect(nowhere.content[0]?.text).toContain("Pick a database");

    const both = await callTool(
      "create_saved_query",
      { name: "Q", sql: "select 1", fdw: true, connectionId: shop.id },
      cookie,
    );
    expect(both.isError).toBe(true);
    expect(both.content[0]?.text).toContain("pick none");
  });

  test("see and change only what the caller could in the web app", async () => {
    const owner = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const hidden = await addConnection(false);
    const shop = await addConnection(true);
    const mine = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Mine", sql: "select 1", connectionId: shop.id },
          owner.cookie,
        )
      ).structuredContent,
    );

    const listed = savedQueryList.parse(
      (await callTool("list_saved_queries", {}, viewer.cookie)).structuredContent,
    );
    expect(listed.savedQueries.map((q) => q.id)).not.toContain(mine.id);
    expect((await callTool("get_saved_query", { id: mine.id }, viewer.cookie)).isError).toBe(true);
    const refused = await callTool(
      "update_saved_query",
      { id: mine.id, name: "Ours" },
      viewer.cookie,
    );
    expect(refused.isError).toBe(true);

    const onHidden = await callTool(
      "create_saved_query",
      { name: "Hidden", sql: "select 1", connectionId: hidden.id },
      viewer.cookie,
    );
    expect(onHidden.isError).toBe(true);
  });
});

test("GET and DELETE /api/mcp answer 405, since there are no MCP sessions", async () => {
  expect((await request("/api/mcp")).status).toBe(405);
  expect((await request("/api/mcp", { method: "DELETE" })).status).toBe(405);
});
