import type { Folder } from "@pg_select1/shared";
import type { CSSProperties } from "react";

/** A saved query, a dashboard or an alert, as far as folders go: what it's called and its folder. */
export interface Filed {
  id: string;
  name: string;
  folderId: string | null;
}

/**
 * One row of a list of folders and what's in them, as {@link entriesOf} lays them out: a folder,
 * with how many folders and things are right inside it and whether it's open, or a thing in it.
 * `depth` is how many folders it's in, and `fresh` whether the folder it's in was opened since
 * the list loaded, so it fades in.
 */
export type Entry<T extends Filed> =
  | { kind: "folder"; folder: Folder; depth: number; fresh: boolean; size: number; open: boolean }
  | { kind: "item"; item: T; depth: number; fresh: boolean };

// Each folder's id, or `null` for the top, with the folders and things right inside it. A folder
// or thing whose folder isn't among `folders`, as when it was just deleted, goes at the top.
function childrenOf<T extends Filed>(folders: readonly Folder[], items: readonly T[]) {
  const ids = new Set(folders.map((f) => f.id));
  const parentOf = (id: string | null) => (id && ids.has(id) ? id : null);
  const subfolders = new Map<string | null, Folder[]>();
  const things = new Map<string | null, T[]>();
  for (const folder of folders) {
    const parent = parentOf(folder.parentId);
    subfolders.set(parent, [...(subfolders.get(parent) ?? []), folder]);
  }
  for (const item of items) {
    const parent = parentOf(item.folderId);
    things.set(parent, [...(things.get(parent) ?? []), item]);
  }
  return { subfolders, things };
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * Lays out folders and the things in them as the rows of a list: at each level its folders
 * first, then its things, each by name, with what's in an open folder right under it. `folders`
 * and `items` are of one kind and scope; a folder is closed unless its id is in `open`, and
 * what's in one is `fresh` when its id is in `opened`.
 */
export function entriesOf<T extends Filed>(
  folders: readonly Folder[],
  items: readonly T[],
  open: ReadonlySet<string>,
  opened: ReadonlySet<string> = new Set(),
): Entry<T>[] {
  const { subfolders, things } = childrenOf(folders, items);
  const entries: Entry<T>[] = [];
  // A folder is laid out once, so a loop, which only a hand-written row would make, ends.
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    const fresh = parent !== null && opened.has(parent);
    for (const folder of [...(subfolders.get(parent) ?? [])].sort(byName)) {
      if (seen.has(folder.id)) continue;
      seen.add(folder.id);
      const size = (subfolders.get(folder.id)?.length ?? 0) + (things.get(folder.id)?.length ?? 0);
      const isOpen = open.has(folder.id);
      entries.push({ kind: "folder", folder, depth, fresh, size, open: isOpen });
      if (isOpen) walk(folder.id, depth + 1);
    }
    for (const item of [...(things.get(parent) ?? [])].sort(byName)) {
      entries.push({ kind: "item", item, depth, fresh });
    }
  };
  walk(null, 0);
  return entries;
}

/**
 * Lays out what a search found, `items`, as {@link entriesOf} does, under the folders they're in,
 * which are open unless their id is in `closed`. Folders with nothing found in them are left out,
 * so a folder's size is what was found right inside it. Every row is `fresh`, so what a search
 * finds fades in.
 */
export function foundEntriesOf<T extends Filed>(
  folders: readonly Folder[],
  items: readonly T[],
  closed: ReadonlySet<string> = new Set(),
): Entry<T>[] {
  const holding = new Set(
    items.flatMap((item) => (item.folderId ? pathTo(folders, item.folderId) : [])),
  );
  const open = new Set([...holding].filter((id) => !closed.has(id)));
  return entriesOf(
    folders.filter((f) => holding.has(f.id)),
    items,
    open,
  ).map((entry) => ({ ...entry, fresh: true }));
}

/** A folder something can be moved into: its id, `null` for the top, and its path, to show. */
export interface Destination {
  id: string | null;
  path: string;
}

/**
 * The folders something of one kind and scope can be moved into, as paths from the top in the
 * order they're listed, after the top itself: those among `folders` the signed-in user can put
 * things in. Moving a folder, `moving`, it can't go into itself or a folder inside it.
 */
export function destinationsOf(folders: readonly Folder[], moving?: Folder): Destination[] {
  const { subfolders } = childrenOf(folders, []);
  const destinations: Destination[] = [{ id: null, path: "Top level" }];
  const seen = new Set<string>();
  const walk = (parent: string | null, path: string) => {
    for (const folder of [...(subfolders.get(parent) ?? [])].sort(byName)) {
      if (seen.has(folder.id) || folder.id === moving?.id) continue;
      seen.add(folder.id);
      const here = path ? `${path} / ${folder.name}` : folder.name;
      if (folder.canEdit) destinations.push({ id: folder.id, path: here });
      walk(folder.id, here);
    }
  };
  walk(null, "");
  return destinations;
}

/**
 * Whether a saved query, dashboard or alert has anywhere to move: out of its folder, or into one of
 * `folders`, of its kind and scope, that the signed-in user can put things in.
 */
export function canMove(folders: readonly Folder[], item: Filed): boolean {
  return item.folderId !== null || folders.some((f) => f.canEdit);
}

/** The ids of the folder `id` and every folder it's in, up to the top, for opening them all. */
export function pathTo(folders: readonly Folder[], id: string): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: string[] = [];
  for (let at = byId.get(id); at && !path.includes(at.id); at = byId.get(at.parentId ?? "")) {
    path.push(at.id);
  }
  return path;
}

/**
 * How far in a row's name goes for how many folders it's in, so what's in a folder lines up
 * under its name, past its arrow.
 */
export function indentOf(depth: number): CSSProperties {
  return { paddingInlineStart: `${depth * 1.5}rem` };
}
