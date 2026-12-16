import { describe, expect, test } from "bun:test";

import {
  connection,
  dashboard,
  dashboardList,
  explorableConnectionList,
  folder,
  queryResult,
  savedQuery,
  savedQueryList,
  tableStructure,
  targetSchemaList,
  targetTablePage,
} from "@pg_select1/shared";
import { Client } from "pg";
import { z } from "zod";

import { request, signedInAs } from "../../../test/api";
import { db, insertedRow } from "../../db";
import { connections } from "../../schema";
import { refreshCatalogs } from "../explore/catalog";

// A database of its own in the test run's Postgres, for the tools that read a target.
const url = new URL(process.env.DATABASE_URL ?? "");
const password = `pw-${crypto.randomUUID()}`;
const target = {
  host: url.hostname,
  port: Number(url.port),
  database: "mcp_target",
  username: "mcp_reader",
  password,
  sslMode: "disable",
};

const superuser = new Client({ connectionString: url.toString() });
await superuser.connect();
await superuser.query(`CREATE ROLE mcp_reader LOGIN PASSWORD '${password}'`);
await superuser.query("CREATE DATABASE mcp_target OWNER mcp_reader");
await superuser.end();

const targetOwner = new Client({ ...target, user: target.username });
await targetOwner.connect();
await targetOwner.query(`
  CREATE SCHEMA shop;
  CREATE TABLE shop.products (id int8 PRIMARY KEY, name text NOT NULL);
  CREATE TABLE shop.orders (
    id int8 PRIMARY KEY,
    product_id int8 NOT NULL REFERENCES shop.products (id),
    quantity int NOT NULL
  );
  INSERT INTO shop.products VALUES (1, 'Kettle'), (2, 'Toaster');
  INSERT INTO shop.orders VALUES (1, 1, 2), (2, 1, 1), (3, 2, 5);

  -- To search: a_b and axb tell a search for a_b apart from a LIKE pattern.
  CREATE SCHEMA accounting;
  CREATE TABLE accounting.accounting_billing (id int);
  CREATE TABLE accounting."Billing_Runs" (id int);
  CREATE TABLE accounting.a_b (id int);
  CREATE TABLE accounting.axb (id int);

  -- More tables than a page holds: 4 + 205 + 2 in all.
  CREATE SCHEMA bulk;
  DO $$ BEGIN
    FOR i IN 1..205 LOOP
      EXECUTE format('CREATE TABLE bulk.%I (id int)', 't' || lpad(i::text, 3, '0'));
    END LOOP;
  END $$;
`);
await targetOwner.end();

// A connection to the target database, as an admin adds one.
async function addTarget(visible = true) {
  const admin = await signedInAs("admin");
  const res = await request("/api/connections", {
    method: "POST",
    body: JSON.stringify({
      name: `mcp_${crypto.randomUUID().slice(0, 8)}`,
      ...target,
      visible,
    }),
    headers: { cookie: admin.cookie },
  });
  expect(res.status).toBe(201);
  return connection.parse(await res.json());
}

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
  const row = await db
    .insert(connections)
    .values({
      name,
      host: "localhost",
      port: 5432,
      database: "postgres",
      username: "postgres",
      sslMode: "disable",
      visible,
    })
    .returning({ id: connections.id })
    .then(insertedRow);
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

describe("folder tools", () => {
  // The folder path the tools answer beside a saved query or dashboard.
  const located = z.object({ folderId: z.string().nullable(), folderPath: z.string().nullable() });

  async function makeFolder(args: Record<string, unknown>, cookie: string) {
    return folder.parse((await callTool("create_folder", args, cookie)).structuredContent);
  }

  test("make, list, rename, move and delete a folder", async () => {
    const { cookie } = await signedInAs("editor");
    const reports = await makeFolder({ name: "Reports", kind: "query", scope: "personal" }, cookie);
    const chat = await makeFolder(
      { name: "Chat", kind: "query", scope: "personal", parentId: reports.id },
      cookie,
    );
    expect(chat).toMatchObject({ parentId: reports.id, canEdit: true });

    const listed = z
      .object({ folders: z.array(folder.extend({ path: z.string() })) })
      .parse((await callTool("list_folders", {}, cookie)).structuredContent);
    expect(listed.folders.find((f) => f.id === chat.id)?.path).toBe("Reports / Chat");

    const renamed = folder.parse(
      (await callTool("update_folder", { id: chat.id, name: "Messages", parentId: null }, cookie))
        .structuredContent,
    );
    expect(renamed).toMatchObject({ name: "Messages", parentId: null });

    const inside = await callTool(
      "update_folder",
      { id: reports.id, parentId: reports.id },
      cookie,
    );
    expect(inside.isError).toBe(true);

    const deleted = await callTool("delete_folder", { id: chat.id }, cookie);
    expect(deleted.structuredContent).toEqual({ deleted: chat.id });
  });

  test("put saved queries and dashboards in folders, and answer the folder they're in", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addConnection(true);
    const reports = await makeFolder({ name: "Reports", kind: "query", scope: "personal" }, cookie);
    const chat = await makeFolder(
      { name: "Chat", kind: "query", scope: "personal", parentId: reports.id },
      cookie,
    );
    const boards = await makeFolder({ name: "Boards", kind: "dashboard", scope: "global" }, cookie);

    const query = located
      .extend({ id: z.string() })
      .parse(
        (
          await callTool(
            "create_saved_query",
            { name: "Messages", sql: "select 1", connectionId: shop.id, folderId: chat.id },
            cookie,
          )
        ).structuredContent,
      );
    expect(query).toMatchObject({ folderId: chat.id, folderPath: "Reports / Chat" });

    const listed = z
      .object({ savedQueries: z.array(located.extend({ id: z.string() })) })
      .parse((await callTool("list_saved_queries", {}, cookie)).structuredContent);
    expect(listed.savedQueries.find((q) => q.id === query.id)?.folderPath).toBe("Reports / Chat");
    expect(
      located.parse(
        (await callTool("get_saved_query", { id: query.id }, cookie)).structuredContent,
      ),
    ).toEqual({ folderId: chat.id, folderPath: "Reports / Chat" });

    const moved = located.parse(
      (await callTool("update_saved_query", { id: query.id, folderId: reports.id }, cookie))
        .structuredContent,
    );
    expect(moved).toEqual({ folderId: reports.id, folderPath: "Reports" });
    const top = located.parse(
      (await callTool("update_saved_query", { id: query.id, folderId: null }, cookie))
        .structuredContent,
    );
    expect(top).toEqual({ folderId: null, folderPath: null });

    const board = located
      .extend({ id: z.string() })
      .parse(
        (
          await callTool(
            "create_dashboard",
            { name: "Sales", scope: "global", folderId: boards.id },
            cookie,
          )
        ).structuredContent,
      );
    expect(board).toMatchObject({ folderId: boards.id, folderPath: "Boards" });
    const dashboards = z
      .object({ dashboards: z.array(located.extend({ id: z.string() })) })
      .parse((await callTool("list_dashboards", {}, cookie)).structuredContent);
    expect(dashboards.dashboards.find((d) => d.id === board.id)?.folderPath).toBe("Boards");

    const notEmpty = await callTool("delete_folder", { id: boards.id }, cookie);
    expect(notEmpty.isError).toBe(true);
    expect(notEmpty.content[0]?.text).toContain("Only an empty folder");
  });

  test("put things only in folders of their kind and scope that the caller can change", async () => {
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const shop = await addConnection(true);
    const shared = await makeFolder(
      { name: "Shared", kind: "query", scope: "global" },
      editor.cookie,
    );
    const theirs = await makeFolder(
      { name: "Theirs", kind: "query", scope: "personal" },
      editor.cookie,
    );
    const boards = await makeFolder(
      { name: "Boards", kind: "dashboard", scope: "personal" },
      viewer.cookie,
    );

    async function save(folderId: string) {
      return callTool(
        "create_saved_query",
        { name: "Q", sql: "select 1", connectionId: shop.id, folderId },
        viewer.cookie,
      );
    }
    // A saved query made here is personal, so it can't go in a global folder.
    expect((await save(shared.id)).content[0]?.text).toContain("goes in a personal folder");
    expect((await save(theirs.id)).content[0]?.text).toContain("There's no such folder");
    expect((await save(boards.id)).content[0]?.text).toContain("is for dashboards");

    const sharing = await callTool(
      "create_folder",
      { name: "Everyone's", kind: "query", scope: "global" },
      viewer.cookie,
    );
    expect(sharing.isError).toBe(true);
    expect(sharing.content[0]?.text).toContain("Only editors and admins");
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

describe("schema tools", () => {
  test("list a connection's tables and describe one, to write SQL on it", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();

    // A search looks in tables' names, not their schemas'.
    const listed = targetTablePage.parse(
      (await callTool("list_tables", { connectionId: shop.id, search: "shop" }, cookie))
        .structuredContent,
    );
    expect(listed.tables).toEqual([]);
    const found = targetTablePage.parse(
      (await callTool("list_tables", { connectionId: shop.id, search: "ORDERS" }, cookie))
        .structuredContent,
    );
    expect(found).toEqual({
      tables: [{ schema: "shop", name: "orders", kind: "table" }],
      total: 1,
      fetched: 1,
    });

    const orders = tableStructure.parse(
      (
        await callTool(
          "describe_table",
          { connectionId: shop.id, schema: "shop", table: "orders" },
          cookie,
        )
      ).structuredContent,
    );
    expect(orders.columns.map((c) => [c.name, c.type, c.primaryKey])).toEqual([
      ["id", "bigint", true],
      ["product_id", "bigint", false],
      ["quantity", "integer", false],
    ]);
    expect(orders.constraints.map((c) => c.definition)).toContain(
      "FOREIGN KEY (product_id) REFERENCES shop.products(id)",
    );

    const missing = await callTool(
      "describe_table",
      { connectionId: shop.id, schema: "shop", table: "nope" },
      cookie,
    );
    expect(missing.isError).toBe(true);
  });

  test("list a connection's tables a page of at most 200 at a time", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();
    async function page(args: Record<string, unknown>) {
      return targetTablePage.parse(
        (await callTool("list_tables", { connectionId: shop.id, ...args }, cookie))
          .structuredContent,
      );
    }

    const first = await page({});
    expect(first).toMatchObject({ total: 211, fetched: 200 });
    expect(first.tables[0]?.schema).toBe("accounting");
    expect(first.tables.at(-1)).toMatchObject({ schema: "bulk", name: "t196" });

    const rest = await page({ from: 200 });
    expect(rest).toMatchObject({ total: 211, fetched: 11 });
    expect(rest.tables.map((t) => t.name)).toEqual([
      "t197",
      "t198",
      "t199",
      "t200",
      "t201",
      "t202",
      "t203",
      "t204",
      "t205",
      "orders",
      "products",
    ]);

    expect(await page({ from: 0, to: 500 })).toMatchObject({ fetched: 200 });
    const some = await page({ from: 10, to: 12 });
    expect(some.tables.map((t) => t.name)).toEqual(["t007", "t008"]);
    expect(await page({ from: 300 })).toEqual({ tables: [], total: 211, fetched: 0 });

    const backwards = await callTool(
      "list_tables",
      { connectionId: shop.id, from: 5, to: 5 },
      cookie,
    );
    expect(backwards.isError).toBe(true);
  });

  test("list tables as pg_select1 last read them, not asking the database each time", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();
    async function late() {
      const page = targetTablePage.parse(
        (await callTool("list_tables", { connectionId: shop.id, search: "late" }, cookie))
          .structuredContent,
      );
      return page.tables.map((t) => t.name);
    }

    expect(await late()).toEqual([]);
    const reader = new Client({ ...target, user: target.username });
    await reader.connect();
    try {
      await reader.query("CREATE TABLE shop.late (id int)");
      expect(await late()).toEqual([]);
      await refreshCatalogs();
      expect(await late()).toEqual(["late"]);
    } finally {
      await reader.query("DROP TABLE shop.late");
      await reader.end();
      await refreshCatalogs();
    }
  });

  test("search tables by part of their name, ignoring case, with no wildcards", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();
    async function search(text: string) {
      const page = targetTablePage.parse(
        (await callTool("list_tables", { connectionId: shop.id, search: text }, cookie))
          .structuredContent,
      );
      return page.tables.map((t) => t.name).toSorted();
    }

    expect(await search("bill")).toEqual(["Billing_Runs", "accounting_billing"].toSorted());
    expect(await search("a_b")).toEqual(["a_b"]);
    expect(await search("%")).toEqual([]);
    expect(await search("  ")).toHaveLength(200);
  });

  test("list a connection's schemas, with how many tables each has", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();

    const listed = targetSchemaList.parse(
      (await callTool("list_schemas", { connectionId: shop.id }, cookie)).structuredContent,
    );
    expect(listed.schemas).toEqual([
      { name: "accounting", tables: 4 },
      { name: "bulk", tables: 205 },
      { name: "shop", tables: 2 },
    ]);
  });

  test("read only connections the caller can explore", async () => {
    const { cookie } = await signedInAs("viewer");
    const hidden = await addTarget(false);

    for (const tool of ["list_schemas", "list_tables"]) {
      const refused = await callTool(tool, { connectionId: hidden.id }, cookie);
      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toContain("There's no such connection");
    }
  });

  test("check_fdw says whether fdw queries work, and only that", async () => {
    const { cookie } = await signedInAs("viewer");
    const result = await callTool("check_fdw", {}, cookie);
    expect(result.isError).toBeUndefined();
    const keys = Object.keys(result.structuredContent ?? {});
    expect(keys).toContain("available");
    expect(keys.every((k) => k === "available" || k === "reason")).toBe(true);
  });
});

describe("run_saved_query", () => {
  test("runs a saved query where it's saved, to check it", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();
    const created = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          {
            name: "Sold by product",
            sql: `SELECT p.name, sum(o.quantity) AS sold
                    FROM shop.orders o JOIN shop.products p ON p.id = o.product_id
                   GROUP BY p.name ORDER BY p.name`,
            connectionId: shop.id,
            display: { type: "chart", kind: "bar" },
          },
          cookie,
        )
      ).structuredContent,
    );

    const result = queryResult.parse(
      (await callTool("run_saved_query", { id: created.id }, cookie)).structuredContent,
    );
    expect(result.columns).toEqual([
      { name: "name", type: "text" },
      { name: "sold", type: "bigint" },
    ]);
    expect(result.rows).toEqual([
      ["Kettle", "3"],
      ["Toaster", "5"],
    ]);
    expect(result.truncated).toBe(false);

    const page = queryResult.parse(
      (await callTool("run_saved_query", { id: created.id, offset: 1 }, cookie)).structuredContent,
    );
    expect(page.rows).toEqual([["Toaster", "5"]]);
  });

  test("answers why a query fails, so it can be fixed", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget();
    const broken = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Broken", sql: "SELECT nope FROM shop.orders", connectionId: shop.id },
          cookie,
        )
      ).structuredContent,
    );

    const failed = await callTool("run_saved_query", { id: broken.id }, cookie);
    expect(failed.isError).toBe(true);
    expect(failed.content[0]?.text).toContain('column "nope" does not exist');

    await callTool(
      "update_saved_query",
      { id: broken.id, sql: "SELECT count(*) FROM shop.orders" },
      cookie,
    );
    const fixed = queryResult.parse(
      (await callTool("run_saved_query", { id: broken.id }, cookie)).structuredContent,
    );
    expect(fixed.rows).toEqual([["3"]]);
  });

  test("runs read-only", async () => {
    const { cookie } = await signedInAs("admin");
    const shop = await addTarget();
    const writes = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Writes", sql: "DELETE FROM shop.orders", connectionId: shop.id },
          cookie,
        )
      ).structuredContent,
    );

    const refused = await callTool("run_saved_query", { id: writes.id }, cookie);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("read-only transaction");
  });

  test("runs only what the caller sees, on a connection they can explore", async () => {
    const admin = await signedInAs("admin");
    const viewer = await signedInAs("viewer");
    const hidden = await addTarget(false);
    const shop = await addTarget();

    const mine = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Mine", sql: "select 1", connectionId: shop.id },
          admin.cookie,
        )
      ).structuredContent,
    );
    const notTheirs = await callTool("run_saved_query", { id: mine.id }, viewer.cookie);
    expect(notTheirs.isError).toBe(true);
    expect(notTheirs.content[0]?.text).toContain("There's no such saved query");

    const saved = await request("/api/saved-queries", {
      method: "POST",
      body: JSON.stringify({
        name: "On a hidden one",
        sql: "select 1",
        connectionId: hidden.id,
        scope: "global",
      }),
      headers: { cookie: admin.cookie },
    });
    const onHidden = savedQuery.parse(await saved.json());
    const refused = await callTool("run_saved_query", { id: onHidden.id }, viewer.cookie);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("no database you can explore");
  });
});

test("GET and DELETE /api/mcp answer 405, since there are no MCP sessions", async () => {
  expect((await request("/api/mcp")).status).toBe(405);
  expect((await request("/api/mcp", { method: "DELETE" })).status).toBe(405);
});
