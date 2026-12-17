import { describe, expect, test } from "bun:test";

import { queryResult, savedQuery, savedQueryList } from "@pg_select1/shared";

import { request, signedInAs } from "../../../test/api";
import { addDatabase, addTarget, callTool, createTarget } from "../../../test/mcp";

const target = await createTarget("mcp_query");

describe("saved query tools", () => {
  test("save, list, get and change a query, private only", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addDatabase(true);

    const created = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          {
            name: "Orders by day",
            sql: "select 1",
            databaseId: shop.id,
            display: { type: "chart", kind: "line" },
          },
          cookie,
        )
      ).structuredContent,
    );
    expect(created).toMatchObject({
      name: "Orders by day",
      scope: "private",
      fdw: false,
      database: shop,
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
          { id: created.id, sql: "select 2", description: "Orders, by day" },
          cookie,
        )
      ).structuredContent,
    );
    expect(changed).toMatchObject({
      sql: "select 2",
      fdw: false,
      database: shop,
      description: "Orders, by day",
      scope: "private",
    });

    // Where it runs stays as it was saved.
    const moved = await callTool("update_saved_query", { id: created.id, fdw: true }, cookie);
    expect(moved.isError).toBe(true);
  });

  test("can't share a query with everyone", async () => {
    const { cookie } = await signedInAs("admin");
    const shop = await addDatabase(true);

    const created = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Shared?", sql: "select 1", databaseId: shop.id, scope: "public" },
          cookie,
        )
      ).structuredContent,
    );
    expect(created.scope).toBe("private");

    const changed = savedQuery.parse(
      (await callTool("update_saved_query", { id: created.id, scope: "public" }, cookie))
        .structuredContent,
    );
    expect(changed.scope).toBe("private");
  });

  test("checks where a query runs as the web app does", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addDatabase(true);

    const nowhere = await callTool("create_saved_query", { name: "Q", sql: "select 1" }, cookie);
    expect(nowhere.isError).toBe(true);
    expect(nowhere.content[0]?.text).toContain("Pick a database");

    const both = await callTool(
      "create_saved_query",
      { name: "Q", sql: "select 1", fdw: true, databaseId: shop.id },
      cookie,
    );
    expect(both.isError).toBe(true);
    expect(both.content[0]?.text).toContain("pick none");
  });

  test("see and change only what the caller could in the web app", async () => {
    const owner = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const hidden = await addDatabase(false);
    const shop = await addDatabase(true);
    const mine = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Mine", sql: "select 1", databaseId: shop.id },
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
      { name: "Hidden", sql: "select 1", databaseId: hidden.id },
      viewer.cookie,
    );
    expect(onHidden.isError).toBe(true);
  });
});

describe("run_saved_query", () => {
  test("runs a saved query where it's saved, to check it", async () => {
    const { cookie } = await signedInAs("viewer");
    const shop = await addTarget(target);
    const created = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          {
            name: "Sold by product",
            sql: `SELECT p.name, sum(o.quantity) AS sold
                    FROM shop.orders o JOIN shop.products p ON p.id = o.product_id
                   GROUP BY p.name ORDER BY p.name`,
            databaseId: shop.id,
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
    const shop = await addTarget(target);
    const broken = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Broken", sql: "SELECT nope FROM shop.orders", databaseId: shop.id },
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
    const shop = await addTarget(target);
    const writes = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Writes", sql: "DELETE FROM shop.orders", databaseId: shop.id },
          cookie,
        )
      ).structuredContent,
    );

    const refused = await callTool("run_saved_query", { id: writes.id }, cookie);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("read-only transaction");
  });

  test("runs only what the caller sees, on a database they can explore", async () => {
    const admin = await signedInAs("admin");
    const viewer = await signedInAs("viewer");
    const hidden = await addTarget(target, false);
    const shop = await addTarget(target);

    const mine = savedQuery.parse(
      (
        await callTool(
          "create_saved_query",
          { name: "Mine", sql: "select 1", databaseId: shop.id },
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
        databaseId: hidden.id,
        scope: "public",
      }),
      headers: { cookie: admin.cookie },
    });
    const onHidden = savedQuery.parse(await saved.json());
    const refused = await callTool("run_saved_query", { id: onHidden.id }, viewer.cookie);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("no database you can explore");
  });
});
