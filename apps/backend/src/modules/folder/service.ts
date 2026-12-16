import type {
  createFolderRequest,
  Folder,
  FolderKind,
  QueryScope,
  updateFolderRequest,
} from "@pg_select1/shared";
import { count, eq, sql } from "drizzle-orm";
import type { z } from "zod";

import type { SessionUser } from "../../auth";
import { db, insertedRow } from "../../db";
import { HttpError } from "../../endpoint";
import { dashboards, folders, savedQueries } from "../../schema";

interface FolderRow {
  id: string;
  name: string;
  kind: FolderKind;
  scope: QueryScope;
  parentId: string | null;
  ownerId: string | null;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; name: string } | null;
}

// What a folder's row comes with: who owns it.
const withOwner = { owner: { columns: { id: true, name: true } } } as const;

// How each kind of folder names what it holds, in messages.
const holds: Record<FolderKind, string> = { query: "queries", dashboard: "dashboards" };

// As for what it holds: a personal folder is its owner's alone, a global one everyone's.
function canSee(row: FolderRow, user: SessionUser): boolean {
  return row.scope === "global" || row.ownerId === user.id;
}

// Its owner can change a folder; editors and admins can change any global one too.
function canEdit(row: FolderRow, user: SessionUser): boolean {
  return row.ownerId === user.id || (row.scope === "global" && user.role !== "viewer");
}

function toFolder(row: FolderRow, user: SessionUser): Folder {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    scope: row.scope,
    parentId: row.parentId,
    owner: row.owner,
    canEdit: canEdit(row, user),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findVisible(id: string, user: SessionUser): Promise<FolderRow> {
  const row = await db.query.folders.findFirst({ where: { id }, with: withOwner });
  // Someone else's personal folder is as good as missing.
  if (!row || !canSee(row, user)) throw new HttpError(404, "There's no such folder");
  return row;
}

async function answer(id: string, user: SessionUser): Promise<Folder> {
  return toFolder(await findVisible(id, user), user);
}

// The folder `id`, once checked that `user` may put something of `kind` and `scope` in it.
async function findTarget(
  id: string,
  kind: FolderKind,
  scope: QueryScope,
  user: SessionUser,
): Promise<FolderRow> {
  const folder = await findVisible(id, user);
  if (folder.kind !== kind) {
    throw new HttpError(400, `That folder is for ${holds[folder.kind]}, not ${holds[kind]}`);
  }
  if (folder.scope !== scope) {
    throw new HttpError(
      400,
      scope === "global"
        ? "Something shared with everyone goes in a global folder"
        : "Something of your own goes in a personal folder",
    );
  }
  if (!canEdit(folder, user)) {
    throw new HttpError(
      403,
      "Only its owner, or an editor or admin, can put things in this folder",
    );
  }
  return folder;
}

/**
 * Answers the folder a saved query or dashboard goes in once it's changed: `requested` when it's
 * given, a folder of `kind` and of the scope it will have that `user` can put things in, or
 * `null` for the top. Without one, it stays in its folder, `current`, unless its scope changes,
 * which takes it out, since a folder holds only what's of its own scope.
 *
 * @throws {HttpError} a 404 when `requested` isn't a folder `user` sees, a 400 when it's of
 *   another kind or scope, and a 403 when they can't change it.
 */
export async function folderFor(
  item: { kind: FolderKind; scope: QueryScope; scopeChanged: boolean; current: string | null },
  requested: string | null | undefined,
  user: SessionUser,
): Promise<string | null> {
  if (requested === undefined) return item.scopeChanged ? null : item.current;
  if (requested === null) return null;
  return (await findTarget(requested, item.kind, item.scope, user)).id;
}

/** Answers the folders `user` sees, of both kinds, by name: every global one, and their own. */
export async function listFolders(user: SessionUser): Promise<Folder[]> {
  const rows = await db.query.folders.findMany({
    where: { OR: [{ scope: "global" }, { ownerId: user.id }] },
    orderBy: { name: "asc" },
    with: withOwner,
  });
  return rows.map((row) => toFolder(row, user));
}

/**
 * Makes a folder for `user`, at the top or in another folder of the same kind and scope.
 *
 * @throws {HttpError} a 403 when a viewer makes a global one or `user` can't change its parent,
 *   a 404 when its parent isn't a folder they see, and a 400 when it's of another kind or scope.
 */
export async function createFolder(
  input: z.output<typeof createFolderRequest>,
  user: SessionUser,
): Promise<Folder> {
  if (input.scope === "global" && user.role === "viewer") {
    throw new HttpError(403, "Only editors and admins can make a folder for everyone");
  }
  if (input.parentId) await findTarget(input.parentId, input.kind, input.scope, user);
  const created = await db
    .insert(folders)
    .values({
      name: input.name,
      kind: input.kind,
      scope: input.scope,
      parentId: input.parentId,
      ownerId: user.id,
    })
    .returning({ id: folders.id })
    .then(insertedRow);
  return answer(created.id, user);
}

// A transaction, which reads what it's locked.
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Checks that `folder` can go into `parentId`: not into itself, nor into a folder inside it,
// which would leave them both nowhere.
async function ensureNotInside(
  tx: Transaction,
  folder: FolderRow,
  parentId: string,
): Promise<void> {
  const seen = new Set<string>();
  for (let id: string | null = parentId; id;) {
    if (id === folder.id) throw new HttpError(400, "A folder can't go inside itself");
    // A loop already there, which only a hand-written row would make, ends the climb.
    if (seen.has(id)) return;
    seen.add(id);
    const parent: { parentId: string | null } | undefined = await tx.query.folders.findFirst({
      columns: { parentId: true },
      where: { id },
    });
    id = parent?.parentId ?? null;
  }
}

/**
 * Renames a folder or moves it, with everything in it, into another folder of the same kind
 * and scope, or to the top. What it holds and who sees it never change.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it or its new parent, a 403 when they can't
 *   change either, and a 400 when the new parent is of another kind or scope, or it, or inside it.
 */
export async function updateFolder(
  id: string,
  changes: z.output<typeof updateFolderRequest>,
  user: SessionUser,
): Promise<Folder> {
  const row = await findVisible(id, user);
  if (!canEdit(row, user)) {
    throw new HttpError(403, "Only its owner, or an editor or admin, can change this folder");
  }
  const { parentId } = changes;
  if (parentId) await findTarget(parentId, row.kind, row.scope, user);
  await db.transaction(async (tx) => {
    if (parentId) {
      // One move at a time, so two that each check out alone, as A into B while B goes into A,
      // can't make a loop together.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('pg_select1 folder moves'))`);
      await ensureNotInside(tx, row, parentId);
    }
    // Every field is written, so `updatedAt` moves even when nothing else does.
    await tx
      .update(folders)
      .set({
        name: changes.name ?? row.name,
        parentId: parentId === undefined ? row.parentId : parentId,
      })
      .where(eq(folders.id, id));
  });
  return answer(id, user);
}

/**
 * Deletes a folder, once it's empty: no folders in it, and nothing it holds.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it, a 403 when they can't change it, and a
 *   409 when something is in it.
 */
export async function deleteFolder(id: string, user: SessionUser): Promise<void> {
  const row = await findVisible(id, user);
  if (!canEdit(row, user)) {
    throw new HttpError(403, "Only its owner, or an editor or admin, can delete this folder");
  }
  await db.transaction(async (tx) => {
    // Its row is locked first, so nothing goes in it while it's checked.
    await tx.select({ id: folders.id }).from(folders).where(eq(folders.id, id)).for("update");
    const [[subfolders], [held]] = await Promise.all([
      tx.select({ n: count() }).from(folders).where(eq(folders.parentId, id)),
      row.kind === "query"
        ? tx.select({ n: count() }).from(savedQueries).where(eq(savedQueries.folderId, id))
        : tx.select({ n: count() }).from(dashboards).where(eq(dashboards.folderId, id)),
    ]);
    if ((subfolders?.n ?? 0) > 0 || (held?.n ?? 0) > 0) {
      throw new HttpError(409, "Only an empty folder can be deleted: move what's in it out first");
    }
    await tx.delete(folders).where(eq(folders.id, id));
  });
}
