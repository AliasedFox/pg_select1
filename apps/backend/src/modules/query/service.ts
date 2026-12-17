import {
  type ChartKind,
  type createSavedQueryRequest,
  type ExplorableDatabase,
  type QueryDisplay,
  type QueryDisplayType,
  type QueryResult,
  type QueryScope,
  type SavedQuery,
  type SavedQueryField,
  savedQueryField,
  type SavedQueryRevision,
  type updateSavedQueryRequest,
} from "@pg_select1/shared";
import { eq } from "drizzle-orm";
import type { z } from "zod";

import type { SessionUser } from "../../auth";
import { db, insertedRow } from "../../db";
import { HttpError } from "../../endpoint";
import { savedQueries, savedQueryRevisions } from "../../schema";
import { findExplorableDatabase } from "../database/service";
import { runFdwQuery } from "../explore/fdw";
import { runQuery } from "../explore/service";
import { folderFor } from "../folder/service";

// How a saved query's display is kept in its row.
interface DisplayColumns {
  display: QueryDisplayType;
  chartKind: ChartKind | null;
}

interface SavedQueryRow extends DisplayColumns {
  id: string;
  name: string;
  description: string | null;
  sql: string;
  scope: QueryScope;
  fdw: boolean;
  folderId: string | null;
  ownerId: string | null;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; name: string } | null;
  database: { id: string; name: string; visible: boolean } | null;
}

// What a saved query's row comes with: who owns it, and the database it runs on.
const withOwnerAndDatabase = {
  owner: { columns: { id: true, name: true } },
  database: { columns: { id: true, name: true, visible: true } },
} as const;

// A private query is its owner's alone; a public one is everyone's.
function canSee(row: SavedQueryRow, user: SessionUser): boolean {
  return row.scope === "public" || row.ownerId === user.id;
}

// Its owner can change a query; editors and admins can change any public one too.
function canEdit(row: SavedQueryRow, user: SessionUser): boolean {
  return row.ownerId === user.id || (row.scope === "public" && user.role !== "viewer");
}

function ensureCanShare(scope: QueryScope, user: SessionUser): void {
  if (scope === "public" && user.role === "viewer") {
    throw new HttpError(403, "Only editors and admins can share a query with everyone");
  }
}

// The database a saved query runs on, unless `user` can't explore it: a hidden one, for anyone
// but an admin.
function databaseOf(row: SavedQueryRow, user: SessionUser): ExplorableDatabase | null {
  const { database } = row;
  if (!database || (!database.visible && user.role !== "admin")) return null;
  return { id: database.id, name: database.name };
}

// Where a query runs once `changes` are made to it: on every database with `fdw`, which takes
// it off its database, or on `databaseId`, which must be one `user` can explore. Taken off
// fdw or off its database, it needs another; else it keeps the one it has, or has none.
async function placeOf(
  row: { fdw: boolean; databaseId: string | null },
  changes: { fdw?: boolean; databaseId?: string | null },
  user: SessionUser,
): Promise<{ fdw: boolean; databaseId: string | null }> {
  const fdw = changes.fdw ?? row.fdw;
  if (fdw) return { fdw, databaseId: null };
  if (changes.databaseId) {
    return { fdw, databaseId: (await findExplorableDatabase(changes.databaseId, user)).id };
  }
  if (row.fdw || changes.databaseId === null) throw new HttpError(400, "Pick a database");
  return { fdw, databaseId: row.databaseId };
}

// Whether `changes` would run a query somewhere other than `row` does.
function movesPlace(
  row: { fdw: boolean; databaseId: string | null },
  changes: { fdw?: boolean; databaseId?: string | null },
): boolean {
  return (
    (changes.fdw !== undefined && changes.fdw !== row.fdw) ||
    (changes.databaseId !== undefined && changes.databaseId !== row.databaseId)
  );
}

// The fields of a query its history keeps, as it keeps them.
type Tracked = Record<SavedQueryField, string | null>;

function trackedOf(query: {
  sql: string;
  name: string;
  description: string | null;
  scope: QueryScope;
}): Tracked {
  return {
    sql: query.sql,
    name: query.name,
    description: query.description,
    scope: query.scope,
  };
}

// Keeps in a query's history its going from `before`, `null` for a new one, to `after`: a
// revision for each field that changed, by `user`. A new one's missing description isn't one.
async function record(
  tx: Pick<typeof db, "insert">,
  savedQueryId: string,
  before: Tracked | null,
  after: Tracked,
  user: SessionUser,
): Promise<void> {
  const changed = savedQueryField.options.filter((field) =>
    before ? before[field] !== after[field] : after[field] !== null,
  );
  if (changed.length === 0) return;
  await tx
    .insert(savedQueryRevisions)
    .values(
      changed.map((field) => ({ savedQueryId, field, value: after[field], userId: user.id })),
    );
}

// The change that sets `field` back to a value its history kept. Only a description is ever
// kept as `null`; `description` is always there, as a request parses it, `undefined` to keep it.
function changeTo(
  field: SavedQueryField,
  value: string | null,
): z.output<typeof updateSavedQueryRequest> {
  if (field === "sql") return { sql: value ?? "", description: undefined };
  if (field === "name") return { name: value ?? "", description: undefined };
  if (field === "description") return { description: value };
  return { scope: value === "public" ? "public" : "private", description: undefined };
}

// The columns that keep `display`: a chart's kind only for a chart.
function displayColumns(display: QueryDisplay): DisplayColumns {
  return { display: display.type, chartKind: display.type === "chart" ? display.kind : null };
}

// The display a row keeps. A chart missing its kind, which only a hand-written row would be, is
// drawn as bars, the chart's first kind.
function displayOf(row: DisplayColumns): QueryDisplay {
  if (row.display !== "chart") return { type: row.display };
  return { type: "chart", kind: row.chartKind ?? "bar" };
}

function toSavedQuery(row: SavedQueryRow, user: SessionUser): SavedQuery {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sql: row.sql,
    scope: row.scope,
    fdw: row.fdw,
    database: databaseOf(row, user),
    display: displayOf(row),
    folderId: row.folderId,
    owner: row.owner,
    canEdit: canEdit(row, user),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findVisible(id: string, user: SessionUser): Promise<SavedQueryRow> {
  const row = await db.query.savedQueries.findFirst({
    where: { id },
    with: withOwnerAndDatabase,
  });
  // Someone else's private query is as good as missing.
  if (!row || !canSee(row, user)) throw new HttpError(404, "There's no such saved query");
  return row;
}

async function answer(id: string, user: SessionUser): Promise<SavedQuery> {
  return toSavedQuery(await findVisible(id, user), user);
}

/** Answers the saved queries `user` sees, by name: every public one, and their private ones. */
export async function listSavedQueries(user: SessionUser): Promise<SavedQuery[]> {
  const rows = await db.query.savedQueries.findMany({
    where: { OR: [{ scope: "public" }, { ownerId: user.id }] },
    orderBy: { name: "asc" },
    with: withOwnerAndDatabase,
  });
  return rows.map((row) => toSavedQuery(row, user));
}

/**
 * Answers the saved queries among `ids` that `user` sees, by id. Those they don't, or that
 * don't exist, are left out, as a dashboard needs when it shows someone else's private query.
 */
export async function findVisibleSavedQueries(
  ids: readonly string[],
  user: SessionUser,
): Promise<Map<string, SavedQuery>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = (
    await db.query.savedQueries.findMany({
      where: { id: { in: unique } },
      with: withOwnerAndDatabase,
    })
  ).filter((row) => canSee(row, user));
  return new Map(rows.map((row) => [row.id, toSavedQuery(row, user)]));
}

/**
 * Answers one saved query `user` sees.
 *
 * @throws {HttpError} a 404 when there's no such query, or it's someone else's private one.
 */
export async function getSavedQuery(id: string, user: SessionUser): Promise<SavedQuery> {
  return answer(id, user);
}

/**
 * Runs a saved query `user` sees where it's saved to run, on its database or, with fdw, on
 * every database at once, and answers a page of its rows as {@link runQuery} does, so a query
 * can be checked as it's saved, before it's on a dashboard.
 *
 * @throws {HttpError} a 404 when there's no such query, or it's someone else's private one, a
 *   400 when its database is gone or hidden from `user`, and as {@link runQuery} and
 *   {@link runFdwQuery} do.
 */
export async function runSavedQuery(
  id: string,
  user: SessionUser,
  offset = 0,
): Promise<QueryResult> {
  const row = await findVisible(id, user);
  if (row.fdw) return runFdwQuery(row.sql, user, offset);
  const database = databaseOf(row, user);
  if (!database) throw new HttpError(400, "This query has no database you can explore");
  return runQuery(database.id, row.sql, user, offset);
}

/**
 * Saves a query for `user`, on a database they can explore or on every database at once. It
 * isn't run: a query that fails can be saved to fix later, and a multi-database one can be saved
 * where postgres_fdw isn't there.
 *
 * @throws {HttpError} a 403 when a viewer shares it with everyone, a 404 when its database
 *   isn't one `user` can explore, and as {@link folderFor} does for its folder.
 */
export async function createSavedQuery(
  input: z.output<typeof createSavedQueryRequest>,
  user: SessionUser,
): Promise<SavedQuery> {
  ensureCanShare(input.scope, user);
  const place = await placeOf({ fdw: false, databaseId: null }, input, user);
  const folderId = await folderFor(
    { kind: "query", scope: input.scope, scopeChanged: false, current: null },
    input.folderId,
    user,
  );
  const created = await db.transaction(async (tx) => {
    const row = await tx
      .insert(savedQueries)
      .values({
        name: input.name,
        description: input.description ?? null,
        sql: input.sql,
        scope: input.scope,
        ...place,
        ...displayColumns(input.display),
        folderId,
        ownerId: user.id,
      })
      .returning()
      .then(insertedRow);
    await record(tx, row.id, null, trackedOf(row), user);
    return row;
  });
  return answer(created.id, user);
}

/**
 * Changes a saved query: its name, description, SQL, who sees it, how its result is shown or
 * the folder it's in, and keeps a revision in its history for each of its SQL, name,
 * description and who sees it that changed. Changing who sees it takes it out of its folder,
 * unless it's moved into one of its new scope at the same time. Where it runs is kept as it was
 * saved, so its history's SQL is for the same database; only a query whose database was
 * deleted is given another.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it or a new database isn't one they can
 *   explore, a 403 when they can't change it, when someone other than its owner changes who sees
 *   it, and when a viewer shares it with everyone, a 400 when it would run elsewhere, or with
 *   no database, and as {@link folderFor} does for its folder.
 */
export async function updateSavedQuery(
  id: string,
  changes: z.output<typeof updateSavedQueryRequest>,
  user: SessionUser,
): Promise<SavedQuery> {
  const row = await findVisible(id, user);
  if (!canEdit(row, user)) {
    throw new HttpError(403, "Only its owner, or an editor or admin, can change this query");
  }
  if (changes.scope !== undefined && changes.scope !== row.scope) {
    // Making it private would hide it in someone else's list, and only they could undo that.
    if (row.ownerId !== user.id) {
      throw new HttpError(403, "Only the user who saved this query can change who sees it");
    }
    ensureCanShare(changes.scope, user);
  }
  const current = { fdw: row.fdw, databaseId: row.database?.id ?? null };
  const placed = current.fdw || current.databaseId !== null;
  if (placed && movesPlace(current, changes)) {
    throw new HttpError(
      400,
      "A saved query keeps the database it was saved on: save it as a new query to run it elsewhere",
    );
  }
  const place = placed ? current : await placeOf(current, changes, user);
  const scope = changes.scope ?? row.scope;
  const folderId = await folderFor(
    { kind: "query", scope, scopeChanged: scope !== row.scope, current: row.folderId },
    changes.folderId,
    user,
  );

  await db.transaction(async (tx) => {
    // Its row as it is now, locked, so a change saved at the same time isn't left out of its
    // history.
    const [before] = await tx
      .select()
      .from(savedQueries)
      .where(eq(savedQueries.id, id))
      .for("update");
    if (!before) throw new HttpError(404, "There's no such saved query");
    // Every field is written, so `updatedAt` moves even when only where it runs changes.
    const [after] = await tx
      .update(savedQueries)
      .set({
        name: changes.name ?? before.name,
        description: changes.description === undefined ? before.description : changes.description,
        sql: changes.sql ?? before.sql,
        scope,
        ...place,
        ...displayColumns(changes.display ?? displayOf(before)),
        folderId,
      })
      .where(eq(savedQueries.id, id))
      .returning();
    if (after) await record(tx, id, trackedOf(before), trackedOf(after), user);
  });
  return answer(id, user);
}

/**
 * Answers a saved query's history, newest first: each value its SQL, name, description and who
 * sees it took, who saved it and when. Whoever sees the query sees all of it, from before it was
 * shared too.
 *
 * @throws {HttpError} a 404 when there's no such query, or it's someone else's private one.
 */
export async function listSavedQueryRevisions(
  id: string,
  user: SessionUser,
): Promise<SavedQueryRevision[]> {
  await findVisible(id, user);
  const rows = await db.query.savedQueryRevisions.findMany({
    where: { savedQueryId: id },
    // Ids are UUIDv7s, so they break a tie between revisions saved together in their order.
    orderBy: { createdAt: "desc", id: "desc" },
    with: { user: { columns: { id: true, name: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    field: row.field,
    value: row.value,
    user: row.user,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Sets a saved query's field back to the value it took in one revision of its history, as
 * {@link updateSavedQuery} changes it, so the same people can, and it's kept as a new revision
 * on top.
 *
 * @throws {HttpError} a 404 when there's no such query or revision of it, and as
 *   {@link updateSavedQuery} does.
 */
export async function restoreSavedQueryRevision(
  id: string,
  revisionId: string,
  user: SessionUser,
): Promise<SavedQuery> {
  await findVisible(id, user);
  const revision = await db.query.savedQueryRevisions.findFirst({
    where: { id: revisionId, savedQueryId: id },
  });
  if (!revision) throw new HttpError(404, "There's no such revision of this query");
  return updateSavedQuery(id, changeTo(revision.field, revision.value), user);
}

/**
 * Deletes a saved query.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it, and a 403 when they can't change it.
 */
export async function deleteSavedQuery(id: string, user: SessionUser): Promise<void> {
  const row = await findVisible(id, user);
  if (!canEdit(row, user)) {
    throw new HttpError(403, "Only its owner, or an editor or admin, can delete this query");
  }
  await db.delete(savedQueries).where(eq(savedQueries.id, id));
}
