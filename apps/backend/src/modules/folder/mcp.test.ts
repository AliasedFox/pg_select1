import { describe, expect, test } from "bun:test";

import { folder } from "@pg_select1/shared";
import { z } from "zod";

import { signedInAs } from "../../../test/api";
import { addDatabase, callTool } from "../../../test/mcp";

describe("folder tools", () => {
  // The folder path the tools answer beside a saved query, dashboard or alert.
  const located = z.object({ folderId: z.string().nullable(), folderPath: z.string().nullable() });

  async function makeFolder(args: Record<string, unknown>, cookie: string) {
    return folder.parse((await callTool("create_folder", args, cookie)).structuredContent);
  }

  test("make, list, rename, move and delete a folder", async () => {
    const { cookie } = await signedInAs("editor");
    const reports = await makeFolder({ name: "Reports", kind: "query", scope: "private" }, cookie);
    const chat = await makeFolder(
      { name: "Chat", kind: "query", scope: "private", parentId: reports.id },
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
    const shop = await addDatabase(true);
    const reports = await makeFolder({ name: "Reports", kind: "query", scope: "private" }, cookie);
    const chat = await makeFolder(
      { name: "Chat", kind: "query", scope: "private", parentId: reports.id },
      cookie,
    );
    const boards = await makeFolder({ name: "Boards", kind: "dashboard", scope: "public" }, cookie);

    const query = located
      .extend({ id: z.string() })
      .parse(
        (
          await callTool(
            "create_saved_query",
            { name: "Messages", sql: "select 1", databaseId: shop.id, folderId: chat.id },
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
            { name: "Sales", scope: "public", folderId: boards.id },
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

  test("put alerts in folders, and answer the folder they're in", async () => {
    const { cookie } = await signedInAs("editor");
    const shop = await addDatabase(true);
    const watch = await makeFolder({ name: "Watch", kind: "alert", scope: "private" }, cookie);
    const nightly = await makeFolder(
      { name: "Nightly", kind: "alert", scope: "private", parentId: watch.id },
      cookie,
    );
    const query = z
      .object({ id: z.string() })
      .parse(
        (
          await callTool(
            "create_saved_query",
            { name: "Stuck orders", sql: "select 1", databaseId: shop.id },
            cookie,
          )
        ).structuredContent,
      );

    const alert = located.extend({ id: z.string() }).parse(
      (
        await callTool(
          "create_alert",
          {
            name: "Stuck orders",
            savedQueryId: query.id,
            intervalMinutes: 60,
            triggerWhen: "rows",
            folderId: nightly.id,
          },
          cookie,
        )
      ).structuredContent,
    );
    expect(alert).toMatchObject({ folderId: nightly.id, folderPath: "Watch / Nightly" });

    const listed = z
      .object({ alerts: z.array(located.extend({ id: z.string() })) })
      .parse((await callTool("list_alerts", {}, cookie)).structuredContent);
    expect(listed.alerts.find((a) => a.id === alert.id)?.folderPath).toBe("Watch / Nightly");

    const moved = located.parse(
      (await callTool("update_alert", { id: alert.id, folderId: watch.id }, cookie))
        .structuredContent,
    );
    expect(moved).toEqual({ folderId: watch.id, folderPath: "Watch" });
    expect(
      located.parse((await callTool("get_alert", { id: alert.id }, cookie)).structuredContent),
    ).toEqual({ folderId: watch.id, folderPath: "Watch" });

    const notEmpty = await callTool("delete_folder", { id: watch.id }, cookie);
    expect(notEmpty.isError).toBe(true);
    expect(notEmpty.content[0]?.text).toContain("Only an empty folder");
  });

  test("put things only in folders of their kind and scope that the caller can change", async () => {
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const shop = await addDatabase(true);
    const shared = await makeFolder(
      { name: "Shared", kind: "query", scope: "public" },
      editor.cookie,
    );
    const theirs = await makeFolder(
      { name: "Theirs", kind: "query", scope: "private" },
      editor.cookie,
    );
    const boards = await makeFolder(
      { name: "Boards", kind: "dashboard", scope: "private" },
      viewer.cookie,
    );

    async function save(folderId: string) {
      return callTool(
        "create_saved_query",
        { name: "Q", sql: "select 1", databaseId: shop.id, folderId },
        viewer.cookie,
      );
    }
    // A saved query made here is private, so it can't go in a public folder.
    expect((await save(shared.id)).content[0]?.text).toContain("goes in a private folder");
    expect((await save(theirs.id)).content[0]?.text).toContain("There's no such folder");
    expect((await save(boards.id)).content[0]?.text).toContain("is for dashboards");

    const sharing = await callTool(
      "create_folder",
      { name: "Everyone's", kind: "query", scope: "public" },
      viewer.cookie,
    );
    expect(sharing.isError).toBe(true);
    expect(sharing.content[0]?.text).toContain("Only editors and admins");
  });
});
