import { describe, expect, test } from "bun:test";

import {
  alert,
  database,
  dashboard,
  errorResponse,
  folder,
  folderList,
  savedQuery,
} from "@pg_select1/shared";

import { request, signedInAs } from "../../../test/api";
import { db } from "../../db";

function json(body: unknown, cookie: string, method = "POST"): RequestInit {
  return { method, body: JSON.stringify(body), headers: { cookie } };
}

const url = new URL(process.env.DATABASE_URL ?? "");
const admin = await signedInAs("admin");

const shopRes = await request(
  "/api/databases",
  json(
    {
      name: `folders_${crypto.randomUUID().slice(0, 8)}`,
      host: url.hostname,
      port: Number(url.port),
      dbname: url.pathname.slice(1),
      username: "nobody",
      sslMode: "disable",
      visible: true,
    },
    admin.cookie,
  ),
);
const shop = database.parse(await shopRes.json());

async function make(cookie: string, overrides: Record<string, unknown> = {}) {
  const res = await request(
    "/api/folders",
    json(
      {
        name: `Folder ${crypto.randomUUID().slice(0, 8)}`,
        kind: "query",
        scope: "private",
        ...overrides,
      },
      cookie,
    ),
  );
  expect(res.status).toBe(201);
  return folder.parse(await res.json());
}

async function list(cookie: string) {
  const res = await request("/api/folders", { headers: { cookie } });
  expect(res.status).toBe(200);
  return folderList.parse(await res.json()).folders;
}

async function patch(id: string, body: unknown, cookie: string) {
  return request(`/api/folders/${id}`, json(body, cookie, "PATCH"));
}

async function remove(id: string, cookie: string) {
  return request(`/api/folders/${id}`, { method: "DELETE", headers: { cookie } });
}

async function saveQuery(cookie: string, overrides: Record<string, unknown> = {}) {
  return request(
    "/api/saved-queries",
    json(
      {
        name: `Query ${crypto.randomUUID().slice(0, 8)}`,
        sql: "select 1",
        databaseId: shop.id,
        ...overrides,
      },
      cookie,
    ),
  );
}

async function errorOf(res: Response) {
  return errorResponse.parse(await res.json()).error;
}

describe("making", () => {
  test("answers 401 to nobody", async () => {
    expect((await request("/api/folders")).status).toBe(401);
  });

  test("a folder says what it holds, who sees it and where it is", async () => {
    const viewer = await signedInAs("viewer");

    const top = await make(viewer.cookie, { name: "  Reports ", kind: "dashboard" });
    const inside = await make(viewer.cookie, {
      kind: "dashboard",
      parentId: top.id,
    });

    expect(top).toMatchObject({
      name: "Reports",
      kind: "dashboard",
      scope: "private",
      parentId: null,
      owner: { id: viewer.id },
      canEdit: true,
    });
    expect(inside.parentId).toBe(top.id);
  });

  test("who sees a folder has to be chosen, and only editors and admins share one", async () => {
    const viewer = await signedInAs("viewer");
    const editor = await signedInAs("editor");

    const unchosen = await request(
      "/api/folders",
      json({ name: "Somewhere", kind: "query" }, editor.cookie),
    );
    const byViewer = await request(
      "/api/folders",
      json({ name: "Shared", kind: "query", scope: "public" }, viewer.cookie),
    );
    const byEditor = await make(editor.cookie, { scope: "public" });

    expect(unchosen.status).toBe(400);
    expect(byViewer.status).toBe(403);
    expect(byEditor.scope).toBe("public");
  });

  test("a folder goes only in one of the same kind and scope", async () => {
    const editor = await signedInAs("editor");
    const queries = await make(editor.cookie);
    const shared = await make(editor.cookie, { scope: "public" });

    const otherKind = await request(
      "/api/folders",
      json({ name: "x", kind: "dashboard", scope: "private", parentId: queries.id }, editor.cookie),
    );
    const otherScope = await request(
      "/api/folders",
      json({ name: "x", kind: "query", scope: "private", parentId: shared.id }, editor.cookie),
    );

    expect(otherKind.status).toBe(400);
    expect(await errorOf(otherKind)).toBe("That folder is for queries, not dashboards");
    expect(otherScope.status).toBe(400);
  });
});

describe("who sees what", () => {
  test("a private folder is its owner's alone; a public one everyone's", async () => {
    const owner = await signedInAs("editor");
    const other = await signedInAs("viewer");
    const privateOne = await make(owner.cookie);
    const shared = await make(owner.cookie, { scope: "public" });

    const theirs = (await list(other.cookie)).map((f) => f.id);
    const inSomeoneElses = await request(
      "/api/folders",
      json({ name: "x", kind: "query", scope: "private", parentId: privateOne.id }, other.cookie),
    );

    expect(theirs).toContain(shared.id);
    expect(theirs).not.toContain(privateOne.id);
    expect(inSomeoneElses.status).toBe(404);
    expect((await patch(privateOne.id, { name: "Mine" }, other.cookie)).status).toBe(404);
  });

  test("editors and admins change anyone's public folder; a viewer can't", async () => {
    const owner = await signedInAs("editor");
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const shared = await make(owner.cookie, { scope: "public" });

    const asViewer = (await list(viewer.cookie)).find((f) => f.id === shared.id);
    const byViewer = await patch(shared.id, { name: "Viewer's" }, viewer.cookie);
    const byEditor = await patch(shared.id, { name: "Editor's" }, editor.cookie);

    expect(asViewer?.canEdit).toBe(false);
    expect(byViewer.status).toBe(403);
    expect(folder.parse(await byEditor.json()).name).toBe("Editor's");
    expect((await remove(shared.id, viewer.cookie)).status).toBe(403);
  });
});

describe("renaming and moving", () => {
  test("a folder is renamed and moved, but keeps who sees it and what it holds", async () => {
    const editor = await signedInAs("editor");
    const parent = await make(editor.cookie);
    const moving = await make(editor.cookie);

    const res = await patch(
      moving.id,
      { name: "Weekly", parentId: parent.id, scope: "public", kind: "dashboard" },
      editor.cookie,
    );
    const moved = folder.parse(await res.json());
    const back = folder.parse(
      await (await patch(moving.id, { parentId: null }, editor.cookie)).json(),
    );

    expect(moved).toMatchObject({
      name: "Weekly",
      parentId: parent.id,
      scope: "private",
      kind: "query",
    });
    expect(back).toMatchObject({ name: "Weekly", parentId: null });
  });

  test("a folder can't go inside itself or a folder inside it", async () => {
    const editor = await signedInAs("editor");
    const top = await make(editor.cookie);
    const middle = await make(editor.cookie, { parentId: top.id });
    const bottom = await make(editor.cookie, { parentId: middle.id });

    const intoItself = await patch(top.id, { parentId: top.id }, editor.cookie);
    const intoGrandchild = await patch(top.id, { parentId: bottom.id }, editor.cookie);

    expect(intoItself.status).toBe(400);
    expect(intoGrandchild.status).toBe(400);
    expect(await errorOf(intoGrandchild)).toBe("A folder can't go inside itself");
  });

  test("a folder moves only into one of the same kind and scope", async () => {
    const editor = await signedInAs("editor");
    const moving = await make(editor.cookie);
    const dashboards = await make(editor.cookie, { kind: "dashboard" });
    const shared = await make(editor.cookie, { scope: "public" });

    expect((await patch(moving.id, { parentId: dashboards.id }, editor.cookie)).status).toBe(400);
    expect((await patch(moving.id, { parentId: shared.id }, editor.cookie)).status).toBe(400);
  });
});

describe("deleting", () => {
  test("only an empty folder is deleted", async () => {
    const editor = await signedInAs("editor");
    const withFolder = await make(editor.cookie);
    await make(editor.cookie, { parentId: withFolder.id });
    const withQuery = await make(editor.cookie);
    expect((await saveQuery(editor.cookie, { folderId: withQuery.id })).status).toBe(201);
    const empty = await make(editor.cookie);

    const refusedFolder = await remove(withFolder.id, editor.cookie);
    const refusedQuery = await remove(withQuery.id, editor.cookie);
    const deleted = await remove(empty.id, editor.cookie);

    expect(refusedFolder.status).toBe(409);
    expect(await errorOf(refusedFolder)).toBe(
      "Only an empty folder can be deleted: move what's in it out first",
    );
    expect(refusedQuery.status).toBe(409);
    expect(deleted.status).toBe(204);
    expect(await db.query.folders.findFirst({ where: { id: empty.id } })).toBeUndefined();
  });

  test("deleting a user deletes their private folders and keeps their public ones", async () => {
    const leaving = await signedInAs("editor");
    const privateOne = await make(leaving.cookie);
    await make(leaving.cookie, { parentId: privateOne.id });
    expect((await saveQuery(leaving.cookie, { folderId: privateOne.id })).status).toBe(201);
    const shared = await make(leaving.cookie, { scope: "public" });

    const res = await request(`/api/users/${leaving.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie },
    });

    expect(res.status).toBe(204);
    expect(await db.query.folders.findFirst({ where: { id: privateOne.id } })).toBeUndefined();
    const kept = (await list(admin.cookie)).find((f) => f.id === shared.id);
    expect(kept?.owner).toBeNull();
  });
});

describe("what's in a folder", () => {
  test("a saved query is saved in a folder, moved to another and out to the top", async () => {
    const editor = await signedInAs("editor");
    const first = await make(editor.cookie);
    const second = await make(editor.cookie, { parentId: first.id });

    const saved = savedQuery.parse(
      await (await saveQuery(editor.cookie, { folderId: first.id })).json(),
    );
    const moved = await request(
      `/api/saved-queries/${saved.id}`,
      json({ folderId: second.id }, editor.cookie, "PATCH"),
    );
    const renamed = await request(
      `/api/saved-queries/${saved.id}`,
      json({ name: "Renamed" }, editor.cookie, "PATCH"),
    );
    const out = await request(
      `/api/saved-queries/${saved.id}`,
      json({ folderId: null }, editor.cookie, "PATCH"),
    );

    expect(saved.folderId).toBe(first.id);
    expect(savedQuery.parse(await moved.json()).folderId).toBe(second.id);
    expect(savedQuery.parse(await renamed.json()).folderId).toBe(second.id);
    expect(savedQuery.parse(await out.json()).folderId).toBeNull();
  });

  test("something goes only in a folder of its kind and scope", async () => {
    const editor = await signedInAs("editor");
    const dashboards = await make(editor.cookie, { kind: "dashboard" });
    const shared = await make(editor.cookie, { scope: "public" });

    const otherKind = await saveQuery(editor.cookie, { folderId: dashboards.id });
    const otherScope = await saveQuery(editor.cookie, { folderId: shared.id });
    const dashboardInQueries = await request(
      "/api/dashboards",
      json({ name: "Board", scope: "public", folderId: shared.id }, editor.cookie),
    );

    expect(otherKind.status).toBe(400);
    expect(otherScope.status).toBe(400);
    expect(await errorOf(otherScope)).toBe("Something of your own goes in a private folder");
    expect(dashboardInQueries.status).toBe(400);
  });

  test("sharing something takes it out of its private folder, unless it moves to a public one", async () => {
    const editor = await signedInAs("editor");
    const privateOne = await make(editor.cookie, { kind: "dashboard" });
    const shared = await make(editor.cookie, { kind: "dashboard", scope: "public" });
    const made = async () => {
      const res = await request(
        "/api/dashboards",
        json({ name: "Board", folderId: privateOne.id }, editor.cookie),
      );
      return dashboard.parse(await res.json());
    };
    const first = await made();
    const second = await made();

    const out = await request(
      `/api/dashboards/${first.id}`,
      json({ scope: "public" }, editor.cookie, "PATCH"),
    );
    const across = await request(
      `/api/dashboards/${second.id}`,
      json({ scope: "public", folderId: shared.id }, editor.cookie, "PATCH"),
    );

    expect(first.folderId).toBe(privateOne.id);
    expect(dashboard.parse(await out.json())).toMatchObject({ scope: "public", folderId: null });
    expect(dashboard.parse(await across.json())).toMatchObject({
      scope: "public",
      folderId: shared.id,
    });
  });

  test("an alert is made in a folder, moved, shared out of it, and keeps its folder", async () => {
    const editor = await signedInAs("editor");
    const watch = await make(editor.cookie, { kind: "alert" });
    const nightly = await make(editor.cookie, { kind: "alert", parentId: watch.id });
    const queries = await make(editor.cookie);
    const query = savedQuery.parse(
      await (await saveQuery(editor.cookie, { scope: "public" })).json(),
    );
    const create = (folderId: string) =>
      request(
        "/api/alerts",
        json(
          {
            name: "Stuck orders",
            savedQueryId: query.id,
            intervalMinutes: 60,
            triggerWhen: "rows",
            folderId,
          },
          editor.cookie,
        ),
      );

    const made = alert.parse(await (await create(watch.id)).json());
    const otherKind = await create(queries.id);
    const moved = await request(
      `/api/alerts/${made.id}`,
      json({ folderId: nightly.id }, editor.cookie, "PATCH"),
    );
    const refused = await remove(nightly.id, editor.cookie);
    const shared = await request(
      `/api/alerts/${made.id}`,
      json({ scope: "public" }, editor.cookie, "PATCH"),
    );
    const emptied = await remove(nightly.id, editor.cookie);

    expect(made.folderId).toBe(watch.id);
    expect(otherKind.status).toBe(400);
    expect(await errorOf(otherKind)).toBe("That folder is for queries, not alerts");
    expect(alert.parse(await moved.json()).folderId).toBe(nightly.id);
    expect(refused.status).toBe(409);
    expect(alert.parse(await shared.json())).toMatchObject({ scope: "public", folderId: null });
    expect(emptied.status).toBe(204);
  });

  test("a viewer can't put something in a public folder", async () => {
    const editor = await signedInAs("editor");
    const shared = await make(editor.cookie, { scope: "public" });
    const query = savedQuery.parse(
      await (await saveQuery(editor.cookie, { scope: "public" })).json(),
    );
    const viewer = await signedInAs("viewer");
    // A viewer who owns a public query, as one who was an editor would.
    const demoted = await signedInAs("editor");
    const theirs = savedQuery.parse(
      await (await saveQuery(demoted.cookie, { scope: "public" })).json(),
    );
    await request(`/api/users/${demoted.id}`, json({ role: "viewer" }, admin.cookie, "PATCH"));

    const bySomeoneElse = await request(
      `/api/saved-queries/${query.id}`,
      json({ folderId: shared.id }, viewer.cookie, "PATCH"),
    );
    const byItsOwner = await request(
      `/api/saved-queries/${theirs.id}`,
      json({ folderId: shared.id }, demoted.cookie, "PATCH"),
    );

    expect(bySomeoneElse.status).toBe(403);
    expect(byItsOwner.status).toBe(403);
  });
});
