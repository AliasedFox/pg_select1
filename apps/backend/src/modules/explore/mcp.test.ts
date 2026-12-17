import { describe, expect, test } from "bun:test";

import { tableStructure, targetSchemaList, targetTablePage } from "@pg_select1/shared";
import { Client } from "pg";

import { signedInAs } from "../../../test/api";
import { addTarget, callTool, createTarget } from "../../../test/mcp";
import { refreshCatalogs } from "./catalog";

const target = await createTarget("mcp_explore");

describe("schema tools", () => {
  test("list a database's tables and describe one, to write SQL on it", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget(target);

    // A search looks in tables' names, not their schemas'.
    const listed = targetTablePage.parse(
      (await callTool("list_tables", { databaseId: shop.id, search: "shop" }, cookie))
        .structuredContent,
    );
    expect(listed.tables).toEqual([]);
    const found = targetTablePage.parse(
      (await callTool("list_tables", { databaseId: shop.id, search: "ORDERS" }, cookie))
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
          { databaseId: shop.id, schema: "shop", table: "orders" },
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
      { databaseId: shop.id, schema: "shop", table: "nope" },
      cookie,
    );
    expect(missing.isError).toBe(true);
  });

  test("list a database's tables a page of at most 200 at a time", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget(target);
    async function page(args: Record<string, unknown>) {
      return targetTablePage.parse(
        (await callTool("list_tables", { databaseId: shop.id, ...args }, cookie)).structuredContent,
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
      { databaseId: shop.id, from: 5, to: 5 },
      cookie,
    );
    expect(backwards.isError).toBe(true);
  });

  test("list tables as pg_select1 last read them, not asking the database each time", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget(target);
    async function late() {
      const page = targetTablePage.parse(
        (await callTool("list_tables", { databaseId: shop.id, search: "late" }, cookie))
          .structuredContent,
      );
      return page.tables.map((t) => t.name);
    }

    expect(await late()).toEqual([]);
    const reader = new Client({ ...target, database: target.dbname, user: target.username });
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
    const shop = await addTarget(target);
    async function search(text: string) {
      const page = targetTablePage.parse(
        (await callTool("list_tables", { databaseId: shop.id, search: text }, cookie))
          .structuredContent,
      );
      return page.tables.map((t) => t.name).toSorted();
    }

    expect(await search("bill")).toEqual(["Billing_Runs", "accounting_billing"].toSorted());
    expect(await search("a_b")).toEqual(["a_b"]);
    expect(await search("%")).toEqual([]);
    expect(await search("  ")).toHaveLength(200);
  });

  test("list a database's schemas, with how many tables each has", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget(target);

    const listed = targetSchemaList.parse(
      (await callTool("list_schemas", { databaseId: shop.id }, cookie)).structuredContent,
    );
    expect(listed.schemas).toEqual([
      { name: "accounting", tables: 4 },
      { name: "bulk", tables: 205 },
      { name: "shop", tables: 2 },
    ]);
  });

  test("read only databases the caller can explore", async () => {
    const { cookie } = await signedInAs("viewer");
    const hidden = await addTarget(target, false);

    for (const tool of ["list_schemas", "list_tables"]) {
      const refused = await callTool(tool, { databaseId: hidden.id }, cookie);
      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toContain("There's no such database");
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
