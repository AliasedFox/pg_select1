import type {
  ChartKind,
  createSavedQueryRequest,
  ExplorableConnection,
  QueryDisplay,
  QueryDisplayType,
  QueryResult,
  QueryScope,
  SavedQuery,
  updateSavedQueryRequest,
} from "@pg_select1/shared";
import { eq } from "drizzle-orm";
import type { z } from "zod";

import type { SessionUser } from "../../auth";
import { db, insertedRow } from "../../db";
import { HttpError } from "../../endpoint";
import { savedQueries } from "../../schema";
import { findExplorableConnection } from "../connection/service";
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
  connection: { id: string; name: string; visible: boolean } | null;
}

// What a saved query's row comes with: who owns it, and the connection it runs on.
const withOwnerAndConnection = {
  owner: { columns: { id: true, name: true } },
  connection: { columns: { id: true, name: true, visible: true } },
} as const;

// A personal query is its owner's alone; a global one is everyone's.
function canSee(row: SavedQueryRow, user: SessionUser): boolean {
  return row.scope === "global" || row.ownerId === user.id;
}

// Its owner can change a query; editors and admins can change any global one too.
function canEdit(row: SavedQueryRow, user: SessionUser): boolean {
  return row.ownerId === user.id || (row.scope === "global" && user.role !== "viewer");
}

function ensureCanShare(scope: QueryScope, user: SessionUser): void {
  if (scope === "global" && user.role === "viewer") {
    throw new HttpError(403, "Only editors and admins can share a query with everyone");
  }
}

// The connection a saved query runs on, unless `user` can't explore it: a hidden one, for anyone
// but an admin.
function connectionOf(row: SavedQueryRow, user: SessionUser): ExplorableConnection | null {
  const { connection } = row;
  if (!connection || (!connection.visible && user.role !== "admin")) return null;
  return { id: connection.id, name: connection.name };
}

// Where a query runs once `changes` are made to it: on every connection with `fdw`, which takes
// it off its connection, or on `connectionId`, which must be one `user` can explore. Taken off
// fdw or off its connection, it needs another; else it keeps the one it has, or has none.
async function placeOf(
  row: { fdw: boolean; connectionId: string | null },
  changes: { fdw?: boolean; connectionId?: string | null },
  user: SessionUser,
): Promise<{ fdw: boolean; connectionId: string | null }> {
  const fdw = changes.fdw ?? row.fdw;
  if (fdw) return { fdw, connectionId: null };
  if (changes.connectionId) {
    return { fdw, connectionId: (await findExplorableConnection(changes.connectionId, user)).id };
  }
  if (row.fdw || changes.connectionId === null) throw new HttpError(400, "Pick a database");
  return { fdw, connectionId: row.connectionId };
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
    connection: connectionOf(row, user),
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
    with: withOwnerAndConnection,
  });
  // Someone else's personal query is as good as missing.
  if (!row || !canSee(row, user)) throw new HttpError(404, "There's no such saved query");
  return row;
}

async function answer(id: string, user: SessionUser): Promise<SavedQuery> {
  return toSavedQuery(await findVisible(id, user), user);
}

/** Answers the saved queries `user` sees, by name: every global one, and their personal ones. */
export async function listSavedQueries(user: SessionUser): Promise<SavedQuery[]> {
  const rows = await db.query.savedQueries.findMany({
    where: { OR: [{ scope: "global" }, { ownerId: user.id }] },
    orderBy: { name: "asc" },
    with: withOwnerAndConnection,
  });
  return rows.map((row) => toSavedQuery(row, user));
}

/**
 * Answers the saved queries among `ids` that `user` sees, by id. Those they don't, or that
 * don't exist, are left out, as a dashboard needs when it shows someone else's personal query.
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
      with: withOwnerAndConnection,
    })
  ).filter((row) => canSee(row, user));
  return new Map(rows.map((row) => [row.id, toSavedQuery(row, user)]));
}

/**
 * Answers one saved query `user` sees.
 *
 * @throws {HttpError} a 404 when there's no such query, or it's someone else's personal one.
 */
export async function getSavedQuery(id: string, user: SessionUser): Promise<SavedQuery> {
  return answer(id, user);
}

/**
 * Runs a saved query `user` sees where it's saved to run, on its connection or, with fdw, on
 * every connection at once, and answers a page of its rows as {@link runQuery} does, so a query
 * can be checked as it's saved, before it's on a dashboard.
 *
 * @throws {HttpError} a 404 when there's no such query, or it's someone else's personal one, a
 *   400 when its connection is gone or hidden from `user`, and as {@link runQuery} and
 *   {@link runFdwQuery} do.
 */
export async function runSavedQuery(
  id: string,
  user: SessionUser,
  offset = 0,
): Promise<QueryResult> {
  const row = await findVisible(id, user);
  if (row.fdw) return runFdwQuery(row.sql, user, offset);
  const connection = connectionOf(row, user);
  if (!connection) throw new HttpError(400, "This query has no database you can explore");
  return runQuery(connection.id, row.sql, user, offset);
}

/**
 * Saves a query for `user`, on a connection they can explore or on every connection at once. It
 * isn't run: a query that fails can be saved to fix later, and a multi-database one can be saved
 * where postgres_fdw isn't there.
 *
 * @throws {HttpError} a 403 when a viewer shares it with everyone, a 404 when its connection
 *   isn't one `user` can explore, and as {@link folderFor} does for its folder.
 */
export async function createSavedQuery(
  input: z.output<typeof createSavedQueryRequest>,
  user: SessionUser,
): Promise<SavedQuery> {
  ensureCanShare(input.scope, user);
  const place = await placeOf({ fdw: false, connectionId: null }, input, user);
  const folderId = await folderFor(
    { kind: "query", scope: input.scope, scopeChanged: false, current: null },
    input.folderId,
    user,
  );
  const created = await db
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
    .returning({ id: savedQueries.id })
    .then(insertedRow);
  return answer(created.id, user);
}

/**
 * Changes a saved query: its name, description, SQL, where it runs, who sees it, how its
 * result is shown or the folder it's in. Changing who sees it takes it out of its folder, unless
 * it's moved into one of its new scope at the same time.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it or a new connection isn't one they can
 *   explore, a 403 when they can't change it, when someone other than its owner changes who sees
 *   it, and when a viewer shares it with everyone, a 400 when it's taken off fdw with no
 *   connection, and as {@link folderFor} does for its folder.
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
    // Making it personal would hide it in someone else's list, and only they could undo that.
    if (row.ownerId !== user.id) {
      throw new HttpError(403, "Only the user who saved this query can change who sees it");
    }
    ensureCanShare(changes.scope, user);
  }
  const place = await placeOf(
    { fdw: row.fdw, connectionId: row.connection?.id ?? null },
    changes,
    user,
  );
  const scope = changes.scope ?? row.scope;
  const folderId = await folderFor(
    { kind: "query", scope, scopeChanged: scope !== row.scope, current: row.folderId },
    changes.folderId,
    user,
  );

  // Every field is written, so `updatedAt` moves even when only where it runs changes.
  await db
    .update(savedQueries)
    .set({
      name: changes.name ?? row.name,
      description: changes.description === undefined ? row.description : changes.description,
      sql: changes.sql ?? row.sql,
      scope,
      ...place,
      ...displayColumns(changes.display ?? displayOf(row)),
      folderId,
    })
    .where(eq(savedQueries.id, id));
  return answer(id, user);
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
