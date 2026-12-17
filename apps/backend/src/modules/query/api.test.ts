import { describe, expect, test } from "bun:test";

import {
  database,
  errorResponse,
  savedQuery,
  savedQueryList,
  savedQueryRevisionList,
} from "@pg_select1/shared";
import { DrizzleQueryError, eq } from "drizzle-orm";

import { request, signedInAs } from "../../../test/api";
import { db } from "../../db";
import { savedQueries } from "../../schema";

function json(body: unknown, cookie: string, method = "POST"): RequestInit {
  return { method, body: JSON.stringify(body), headers: { cookie } };
}

const url = new URL(process.env.DATABASE_URL ?? "");
const admin = await signedInAs("admin");

let names = 0;
async function addDatabase(visible: boolean) {
  names += 1;
  const res = await request(
    "/api/databases",
    json(
      {
        name: `saved${names}_${crypto.randomUUID().slice(0, 8)}`,
        host: url.hostname,
        port: Number(url.port),
        dbname: url.pathname.slice(1),
        username: "nobody",
        sslMode: "disable",
        visible,
      },
      admin.cookie,
    ),
  );
  expect(res.status).toBe(201);
  return database.parse(await res.json());
}

const shop = await addDatabase(true);
const hidden = await addDatabase(false);

async function save(cookie: string, overrides: Record<string, unknown> = {}) {
  const res = await request(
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
  expect(res.status).toBe(201);
  return savedQuery.parse(await res.json());
}

async function list(cookie: string) {
  const res = await request("/api/saved-queries", { headers: { cookie } });
  expect(res.status).toBe(200);
  return savedQueryList.parse(await res.json()).savedQueries;
}

async function errorOf(res: Response) {
  return errorResponse.parse(await res.json()).error;
}

describe("saving", () => {
  test("answers 401 to nobody", async () => {
    expect((await request("/api/saved-queries")).status).toBe(401);
  });

  test("a query is private unless shared, and names its database and owner", async () => {
    const viewer = await signedInAs("viewer");

    const saved = await save(viewer.cookie, {
      name: "  Daily signups ",
      description: "",
      sql: "select count(*) from users",
    });

    expect(saved).toMatchObject({
      name: "Daily signups",
      description: null,
      sql: "select count(*) from users",
      scope: "private",
      fdw: false,
      database: { id: shop.id, name: shop.name },
      display: { type: "table" },
      owner: { id: viewer.id },
      canEdit: true,
    });
  });

  test("a query is shown as it's saved: a table, a number, or a chart of its kind", async () => {
    const viewer = await signedInAs("viewer");
    const chart = { type: "chart", kind: "line" } as const;

    const charted = await save(viewer.cookie, { display: chart });
    const counted = await save(viewer.cookie, { display: { type: "number" } });

    expect(charted.display).toEqual(chart);
    expect(counted.display).toEqual({ type: "number" });
  });

  test("a chart needs a kind it can draw", async () => {
    const editor = await signedInAs("editor");
    const tries = [{ type: "chart" }, { type: "chart", kind: "scatter" }, { type: "map" }];

    for (const display of tries) {
      const res = await request(
        "/api/saved-queries",
        json({ name: "Q", sql: "select 1", databaseId: shop.id, display }, editor.cookie),
      );
      expect(res.status).toBe(400);
    }
  });

  test("a query needs a name, SQL and a database, unless it's multi-database", async () => {
    const editor = await signedInAs("editor");
    const tries = [
      { name: "", sql: "select 1", databaseId: shop.id },
      { name: "Q", sql: "  ", databaseId: shop.id },
      { name: "Q", sql: "select 1" },
      { name: "Q", sql: "select 1", databaseId: null },
      { name: "Q", sql: "select 1", fdw: true, databaseId: shop.id },
    ];

    for (const body of tries) {
      const res = await request("/api/saved-queries", json(body, editor.cookie));
      expect(res.status).toBe(400);
    }
  });

  test("a viewer can't share a query with everyone, but an editor can", async () => {
    const viewer = await signedInAs("viewer");
    const editor = await signedInAs("editor");

    const refused = await request(
      "/api/saved-queries",
      json({ name: "Q", sql: "select 1", scope: "public", databaseId: shop.id }, viewer.cookie),
    );
    const shared = await save(editor.cookie, { scope: "public" });

    expect(refused.status).toBe(403);
    expect(shared.scope).toBe("public");
  });

  test("a hidden database is only an admin's to save a query on", async () => {
    const editor = await signedInAs("editor");

    const refused = await request(
      "/api/saved-queries",
      json({ name: "Q", sql: "select 1", databaseId: hidden.id }, editor.cookie),
    );
    const saved = await save(admin.cookie, { databaseId: hidden.id });

    expect(refused.status).toBe(404);
    expect(saved.database).toEqual({ id: hidden.id, name: hidden.name });
  });

  test("a multi-database query runs on every database, so it has none", async () => {
    const viewer = await signedInAs("viewer");

    const saved = await save(viewer.cookie, { fdw: true, databaseId: undefined });

    expect(saved).toMatchObject({ fdw: true, database: null });
  });
});

describe("who sees what", () => {
  test("a private query is its owner's alone; a public one everyone's, sorted by name", async () => {
    const owner = await signedInAs("editor");
    const other = await signedInAs("viewer");
    const mine = await save(owner.cookie, { name: "b mine" });
    const shared = await save(owner.cookie, { name: "a shared", scope: "public" });

    const ownerIds = (await list(owner.cookie)).map((q) => q.id);
    const otherIds = (await list(other.cookie)).map((q) => q.id);
    const adminIds = (await list(admin.cookie)).map((q) => q.id);

    expect(ownerIds.indexOf(shared.id)).toBeLessThan(ownerIds.indexOf(mine.id));
    expect(otherIds).toContain(shared.id);
    expect(otherIds).not.toContain(mine.id);
    // Not even an admin sees someone else's private query.
    expect(adminIds).not.toContain(mine.id);
    const res = await request(`/api/saved-queries/${mine.id}`, {
      headers: { cookie: admin.cookie },
    });
    expect(res.status).toBe(404);
  });

  test("someone who can't explore a query's database doesn't see it in the query", async () => {
    const viewer = await signedInAs("viewer");
    const saved = await save(admin.cookie, { scope: "public", databaseId: hidden.id });

    const res = await request(`/api/saved-queries/${saved.id}`, {
      headers: { cookie: viewer.cookie },
    });

    expect(savedQuery.parse(await res.json()).database).toBeNull();
  });
});

describe("changing and deleting", () => {
  test("its owner changes a query, and a blank description removes it", async () => {
    const viewer = await signedInAs("viewer");
    const saved = await save(viewer.cookie, { description: "old" });

    const res = await request(
      `/api/saved-queries/${saved.id}`,
      json({ name: "Renamed", sql: "select 2", description: "" }, viewer.cookie, "PATCH"),
    );

    expect(res.status).toBe(200);
    const changed = savedQuery.parse(await res.json());
    expect(changed).toMatchObject({ name: "Renamed", sql: "select 2", description: null });
    expect(Date.parse(changed.updatedAt)).toBeGreaterThanOrEqual(Date.parse(saved.updatedAt));
  });

  test("how it's shown can be changed, and a chart's kind goes when it's no longer one", async () => {
    const saved = await save(admin.cookie, { display: { type: "chart", kind: "bar" } });
    const change = async (body: unknown) => {
      const res = await request(
        `/api/saved-queries/${saved.id}`,
        json(body, admin.cookie, "PATCH"),
      );
      expect(res.status).toBe(200);
      return savedQuery.parse(await res.json()).display;
    };

    // A change to something else keeps how it's shown.
    expect(await change({ name: "Renamed" })).toEqual({ type: "chart", kind: "bar" });
    expect(await change({ display: { type: "table" } })).toEqual({ type: "table" });
    expect(await change({ display: { type: "chart", kind: "area" } })).toEqual({
      type: "chart",
      kind: "area",
    });
    await change({ display: { type: "number" } });
    expect(
      await db.query.savedQueries.findFirst({
        columns: { display: true, chartKind: true },
        where: { id: saved.id },
      }),
    ).toEqual({ display: "number", chartKind: null });
  });

  test("where it runs stays as it was saved", async () => {
    const saved = await save(admin.cookie);
    const multi = await save(admin.cookie, { fdw: true, databaseId: undefined });
    const change = (id: string, body: unknown) =>
      request(`/api/saved-queries/${id}`, json(body, admin.cookie, "PATCH"));

    const otherDatabase = await change(saved.id, { databaseId: hidden.id });
    const toMulti = await change(saved.id, { fdw: true });
    const offMulti = await change(multi.id, { fdw: false, databaseId: shop.id });
    // As the explorer saves it: the same place, said again.
    const same = await change(saved.id, { sql: "select 2", fdw: false, databaseId: shop.id });
    const sameMulti = await change(multi.id, { sql: "select 2", fdw: true, databaseId: null });

    for (const refused of [otherDatabase, toMulti, offMulti]) {
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toContain("save it as a new query");
    }
    expect(savedQuery.parse(await same.json())).toMatchObject({
      sql: "select 2",
      database: { id: shop.id, name: shop.name },
    });
    expect(savedQuery.parse(await sameMulti.json())).toMatchObject({ fdw: true, database: null });
  });

  test("one whose database was deleted is given another", async () => {
    const doomed = await addDatabase(true);
    const saved = await save(admin.cookie, { databaseId: doomed.id });
    await request(`/api/databases/${doomed.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie },
    });
    const change = (body: unknown) =>
      request(`/api/saved-queries/${saved.id}`, json(body, admin.cookie, "PATCH"));

    const renamed = await change({ name: "Still nowhere" });
    const withNone = await change({ fdw: false, databaseId: null });
    const placed = await change({ databaseId: shop.id });

    expect(savedQuery.parse(await renamed.json()).database).toBeNull();
    expect(withNone.status).toBe(400);
    expect(await errorOf(withNone)).toBe("Pick a database");
    expect(savedQuery.parse(await placed.json()).database).toEqual({
      id: shop.id,
      name: shop.name,
    });
  });

  test("pg_select1's database refuses a multi-database query on one database", async () => {
    const saved = await save(admin.cookie, { fdw: true, databaseId: undefined });

    const error = await db
      .update(savedQueries)
      .set({ databaseId: shop.id })
      .where(eq(savedQueries.id, saved.id))
      .then(
        () => undefined,
        (reason: unknown) => reason,
      );

    // Drizzle wraps Postgres's error, which names the check, as its cause.
    expect(error).toBeInstanceOf(DrizzleQueryError);
    const cause = error instanceof DrizzleQueryError ? error.cause : undefined;
    expect(String(cause)).toContain("saved_queries_fdw_no_database");
  });

  test("an editor changes and deletes anyone's public query; a viewer can't", async () => {
    const owner = await signedInAs("editor");
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const saved = await save(owner.cookie, { scope: "public" });

    const byViewer = await request(
      `/api/saved-queries/${saved.id}`,
      json({ name: "Nope" }, viewer.cookie, "PATCH"),
    );
    const deleteByViewer = await request(`/api/saved-queries/${saved.id}`, {
      method: "DELETE",
      headers: { cookie: viewer.cookie },
    });
    const viewerSees = (await list(viewer.cookie)).find((q) => q.id === saved.id);
    const byEditor = await request(
      `/api/saved-queries/${saved.id}`,
      json({ name: "Better name" }, editor.cookie, "PATCH"),
    );

    expect(byViewer.status).toBe(403);
    expect(deleteByViewer.status).toBe(403);
    expect(viewerSees?.canEdit).toBe(false);
    expect(byEditor.status).toBe(200);
    expect(savedQuery.parse(await byEditor.json()).name).toBe("Better name");

    const deleted = await request(`/api/saved-queries/${saved.id}`, {
      method: "DELETE",
      headers: { cookie: editor.cookie },
    });
    expect(deleted.status).toBe(204);
    expect((await list(owner.cookie)).map((q) => q.id)).not.toContain(saved.id);
  });

  test("only its owner changes who sees a query, and a viewer can't share it", async () => {
    const owner = await signedInAs("editor");
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const shared = await save(owner.cookie, { scope: "public" });
    const viewers = await save(viewer.cookie);

    const byEditor = await request(
      `/api/saved-queries/${shared.id}`,
      json({ scope: "private" }, editor.cookie, "PATCH"),
    );
    const byViewer = await request(
      `/api/saved-queries/${viewers.id}`,
      json({ scope: "public" }, viewer.cookie, "PATCH"),
    );
    const byOwner = await request(
      `/api/saved-queries/${shared.id}`,
      json({ scope: "private" }, owner.cookie, "PATCH"),
    );

    expect(byEditor.status).toBe(403);
    expect(await errorOf(byEditor)).toContain("who sees it");
    expect(byViewer.status).toBe(403);
    expect(byOwner.status).toBe(200);
    expect((await list(editor.cookie)).map((q) => q.id)).not.toContain(shared.id);
  });

  test("someone else's private query is missing to them", async () => {
    const owner = await signedInAs("viewer");
    const other = await signedInAs("editor");
    const saved = await save(owner.cookie);

    const res = await request(
      `/api/saved-queries/${saved.id}`,
      json({ name: "Mine now" }, other.cookie, "PATCH"),
    );

    expect(res.status).toBe(404);
  });
});

async function historyOf(id: string, cookie: string) {
  const res = await request(`/api/saved-queries/${id}/revisions`, { headers: { cookie } });
  expect(res.status).toBe(200);
  return savedQueryRevisionList.parse(await res.json()).revisions;
}

function restore(id: string, revisionId: string, cookie: string) {
  return request(`/api/saved-queries/${id}/revisions/${revisionId}/restore`, {
    method: "POST",
    headers: { cookie },
  });
}

function byField(a: { field: string }, b: { field: string }) {
  return a.field.localeCompare(b.field);
}

describe("history", () => {
  test("a query starts its history with what it's saved as, a description only if it has one", async () => {
    const owner = await signedInAs("editor");
    const saved = await save(owner.cookie, { name: "First", sql: "select 1" });

    const history = await historyOf(saved.id, owner.cookie);

    expect(history.map(({ field, value }) => ({ field, value })).toSorted(byField)).toEqual([
      { field: "name", value: "First" },
      { field: "scope", value: "private" },
      { field: "sql", value: "select 1" },
    ]);
    expect(history.every((r) => r.user?.id === owner.id)).toBe(true);
  });

  test("each change keeps what changed, by whom, newest first; the rest keeps nothing", async () => {
    const owner = await signedInAs("editor");
    const editor = await signedInAs("editor");
    const saved = await save(owner.cookie, { scope: "public", description: "Old" });
    const change = (body: unknown, cookie: string) =>
      request(`/api/saved-queries/${saved.id}`, json(body, cookie, "PATCH"));

    await change({ sql: "select 2", description: "" }, editor.cookie);
    // Only how it's shown, and the SQL it has already: nothing for its history.
    await change({ sql: "select 2", display: { type: "number" } }, editor.cookie);
    await change({ name: "Renamed" }, owner.cookie);

    const history = await historyOf(saved.id, owner.cookie);
    expect(history).toHaveLength(7);
    const latest = history.map(({ field, value, user }) => ({ field, value, by: user?.id }));
    expect(latest[0]).toEqual({ field: "name", value: "Renamed", by: owner.id });
    // Saved together, in either order.
    expect(latest.slice(1, 3).toSorted(byField)).toEqual([
      { field: "description", value: null, by: editor.id },
      { field: "sql", value: "select 2", by: editor.id },
    ]);
    expect(history.map((r) => r.createdAt)).toEqual(
      history
        .map((r) => r.createdAt)
        .toSorted()
        .toReversed(),
    );
  });

  test("restoring a value saves it again, on top", async () => {
    const owner = await signedInAs("editor");
    const saved = await save(owner.cookie, { sql: "select 1", description: "Kept" });
    await request(
      `/api/saved-queries/${saved.id}`,
      json({ sql: "select 2", description: null }, owner.cookie, "PATCH"),
    );
    const before = await historyOf(saved.id, owner.cookie);
    const firstSql = before.find((r) => r.field === "sql" && r.value === "select 1");
    const firstDescription = before.find((r) => r.field === "description" && r.value === "Kept");

    const sqlBack = await restore(saved.id, firstSql?.id ?? "", owner.cookie);
    const descriptionBack = await restore(saved.id, firstDescription?.id ?? "", owner.cookie);

    expect(sqlBack.status).toBe(200);
    expect(savedQuery.parse(await descriptionBack.json())).toMatchObject({
      sql: "select 1",
      description: "Kept",
    });
    const after = await historyOf(saved.id, owner.cookie);
    expect(after).toHaveLength(before.length + 2);
    expect(after.slice(0, 2).map(({ field, value }) => ({ field, value }))).toEqual([
      { field: "description", value: "Kept" },
      { field: "sql", value: "select 1" },
    ]);
  });

  test("restoring goes as changing: a viewer sees a public query's history but can't restore it", async () => {
    const owner = await signedInAs("editor");
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const saved = await save(owner.cookie, { scope: "public" });
    await request(
      `/api/saved-queries/${saved.id}`,
      json({ scope: "private" }, owner.cookie, "PATCH"),
    );
    await request(
      `/api/saved-queries/${saved.id}`,
      json({ scope: "public" }, owner.cookie, "PATCH"),
    );
    const history = await historyOf(saved.id, viewer.cookie);
    const wasPrivate = history.find((r) => r.field === "scope" && r.value === "private");

    const byViewer = await restore(saved.id, wasPrivate?.id ?? "", viewer.cookie);
    // Only its owner changes who sees it, from its history too.
    const byEditor = await restore(saved.id, wasPrivate?.id ?? "", editor.cookie);

    expect(byViewer.status).toBe(403);
    expect(byEditor.status).toBe(403);
    expect(await errorOf(byEditor)).toContain("who sees it");
  });

  test("someone else's private query's history is missing to them, and so is another query's revision", async () => {
    const owner = await signedInAs("viewer");
    const other = await signedInAs("editor");
    const saved = await save(owner.cookie);
    const elsewhere = await save(owner.cookie);
    const [revision] = await historyOf(elsewhere.id, owner.cookie);

    const res = await request(`/api/saved-queries/${saved.id}/revisions`, {
      headers: { cookie: other.cookie },
    });
    const mixedUp = await restore(saved.id, revision?.id ?? "", owner.cookie);

    expect(res.status).toBe(404);
    expect(mixedUp.status).toBe(404);
  });

  test("a revision outlives who made it, and goes with its query", async () => {
    const leaving = await signedInAs("editor");
    const saved = await save(admin.cookie, { scope: "public" });
    await request(
      `/api/saved-queries/${saved.id}`,
      json({ sql: "select 2" }, leaving.cookie, "PATCH"),
    );

    await request(`/api/users/${leaving.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie },
    });
    const [latest] = await historyOf(saved.id, admin.cookie);
    await request(`/api/saved-queries/${saved.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie },
    });

    expect(latest).toMatchObject({ field: "sql", value: "select 2", user: null });
    expect(
      await db.query.savedQueryRevisions.findMany({ where: { savedQueryId: saved.id } }),
    ).toEqual([]);
  });
});

describe("what goes with what", () => {
  test("deleting a database takes it off its saved queries", async () => {
    const doomed = await addDatabase(true);
    const saved = await save(admin.cookie, { databaseId: doomed.id });

    await request(`/api/databases/${doomed.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie },
    });
    const res = await request(`/api/saved-queries/${saved.id}`, {
      headers: { cookie: admin.cookie },
    });

    expect(savedQuery.parse(await res.json()).database).toBeNull();
  });

  test("deleting a user deletes their private queries and keeps their public ones", async () => {
    const leaving = await signedInAs("editor");
    const privateOne = await save(leaving.cookie);
    const shared = await save(leaving.cookie, { scope: "public" });

    const res = await request(`/api/users/${leaving.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie },
    });

    expect(res.status).toBe(204);
    expect(await db.query.savedQueries.findFirst({ where: { id: privateOne.id } })).toBeUndefined();
    const kept = (await list(admin.cookie)).find((q) => q.id === shared.id);
    expect(kept?.owner).toBeNull();
  });
});
