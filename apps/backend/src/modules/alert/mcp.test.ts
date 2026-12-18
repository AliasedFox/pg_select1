import { describe, expect, test } from "bun:test";

import { alert, alertEventList, alertList, savedQuery } from "@pg_select1/shared";

import { request, signedInAs } from "../../../test/api";
import { addDatabase, callTool } from "../../../test/mcp";
import { db } from "../../db";
import { alertEvents } from "../../schema";

async function save(cookie: string, scope = "private") {
  const shop = await addDatabase(true);
  const res = await request("/api/saved-queries", {
    method: "POST",
    body: JSON.stringify({ name: "Orders", sql: "select 1", databaseId: shop.id, scope }),
    headers: { cookie },
  });
  return savedQuery.parse(await res.json());
}

describe("alert tools", () => {
  test("make, list, get, change and delete an alert, and list its events", async () => {
    const { cookie } = await signedInAs("editor");
    const query = await save(cookie);

    const created = alert.parse(
      (
        await callTool(
          "create_alert",
          { name: "Orders", savedQueryId: query.id, intervalMinutes: 5, triggerWhen: "rows" },
          cookie,
        )
      ).structuredContent,
    );
    expect(created).toMatchObject({ name: "Orders", scope: "private", state: null });

    const listed = alertList.parse((await callTool("list_alerts", {}, cookie)).structuredContent);
    expect(listed.alerts.map((a) => a.id)).toContain(created.id);

    const got = alert.parse(
      (await callTool("get_alert", { id: created.id }, cookie)).structuredContent,
    );
    expect(got).toEqual(created);

    const changed = alert.parse(
      (
        await callTool(
          "update_alert",
          { id: created.id, intervalMinutes: 1440, triggerWhen: "empty" },
          cookie,
        )
      ).structuredContent,
    );
    expect(changed).toMatchObject({ intervalMinutes: 1440, triggerWhen: "empty" });

    const events = alertEventList
      .omit({ next: true })
      .parse(
        (await callTool("list_alert_events", { alertId: created.id }, cookie)).structuredContent,
      );
    expect(events.events).toEqual([]);

    const deleted = await callTool("delete_alert", { id: created.id }, cookie);
    expect(deleted.structuredContent).toEqual({ deleted: created.id });
    const gone = await callTool("get_alert", { id: created.id }, cookie);
    expect(gone.isError).toBe(true);
    expect(gone.content[0]?.text).toContain("There's no such alert");
  });

  test("see and change only what the caller could in the web app", async () => {
    const owner = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const query = await save(owner.cookie, "public");
    const fields = { savedQueryId: query.id, intervalMinutes: 5, triggerWhen: "rows" };
    const mine = alert.parse(
      (await callTool("create_alert", { name: "Mine", ...fields }, owner.cookie)).structuredContent,
    );
    const ours = alert.parse(
      (await callTool("create_alert", { name: "Ours", scope: "public", ...fields }, owner.cookie))
        .structuredContent,
    );

    const listed = alertList.parse(
      (await callTool("list_alerts", {}, viewer.cookie)).structuredContent,
    );
    expect(listed.alerts.map((a) => a.id)).toContain(ours.id);
    expect(listed.alerts.map((a) => a.id)).not.toContain(mine.id);

    expect((await callTool("get_alert", { id: mine.id }, viewer.cookie)).isError).toBe(true);
    expect((await callTool("delete_alert", { id: ours.id }, viewer.cookie)).isError).toBe(true);
  });

  test("list an alert's events a page at a time", async () => {
    const { cookie } = await signedInAs("viewer");
    const query = await save(cookie);
    const created = alert.parse(
      (
        await callTool(
          "create_alert",
          { name: "Orders", savedQueryId: query.id, intervalMinutes: 5, triggerWhen: "rows" },
          cookie,
        )
      ).structuredContent,
    );
    await db.insert(alertEvents).values(
      Array.from({ length: 5 }, (_, index) => ({
        alertId: created.id,
        kind: "triggered" as const,
        rowCount: index,
        createdAt: new Date(Date.UTC(2026, 0, 1, index)),
      })),
    );

    const pages: number[][] = [];
    let before: string | undefined;
    do {
      const page = alertEventList.parse(
        (await callTool("list_alert_events", { alertId: created.id, before, limit: 2 }, cookie))
          .structuredContent,
      );
      pages.push(page.events.map((e) => e.rowCount ?? -1));
      before = page.next ?? undefined;
    } while (before);
    expect(pages).toEqual([[4, 3], [2, 1], [0]]);

    const wrong = await callTool("list_alert_events", { before: "nope" }, cookie);
    expect(wrong.isError).toBe(true);
    expect(wrong.content[0]?.text).toContain("That's not where any events start");
  });
});
