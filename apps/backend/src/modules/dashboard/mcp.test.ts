import { describe, expect, test } from "bun:test";

import { dashboard, dashboardList, savedQuery } from "@pg_select1/shared";

import { request, signedInAs } from "../../../test/api";
import { addDatabase, callTool } from "../../../test/mcp";

describe("dashboard tools", () => {
  test("make, list, get, change and delete a dashboard", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addDatabase(true);
    const saved = await request("/api/saved-queries", {
      method: "POST",
      body: JSON.stringify({ name: "Orders", sql: "select 1", databaseId: shop.id }),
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
    expect(created).toMatchObject({ name: "Sales", scope: "private", itemCount: 1 });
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
    const privateOne = dashboard.parse(
      (await callTool("create_dashboard", { name: "Mine" }, owner.cookie)).structuredContent,
    );
    const shared = dashboard.parse(
      (await callTool("create_dashboard", { name: "Ours", scope: "public" }, owner.cookie))
        .structuredContent,
    );

    const listed = dashboardList.parse(
      (await callTool("list_dashboards", {}, viewer.cookie)).structuredContent,
    );
    expect(listed.dashboards.map((d) => d.id)).toContain(shared.id);
    expect(listed.dashboards.map((d) => d.id)).not.toContain(privateOne.id);

    const hidden = await callTool("get_dashboard", { id: privateOne.id }, viewer.cookie);
    expect(hidden.isError).toBe(true);

    const refused = await callTool("delete_dashboard", { id: shared.id }, viewer.cookie);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("can delete this dashboard");

    const sharing = await callTool(
      "create_dashboard",
      { name: "Everyone's", scope: "public" },
      viewer.cookie,
    );
    expect(sharing.isError).toBe(true);
  });
});
