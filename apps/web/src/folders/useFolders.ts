import type { Folder, FolderKind } from "@pg_select1/shared";
import { useState } from "react";

import { type Loaded, useLoaded } from "@/lib/loaded";

import { fetchFolders } from "./api";
import { pathTo } from "./tree";

/** Where the folders open in a list are kept between visits, in this browser only. */
export const OPEN_FOLDERS_STORAGE_KEY = "pg_select1.openFolders";

function storedOpen(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(OPEN_FOLDERS_STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function storeOpen(open: ReadonlySet<string>): void {
  try {
    localStorage.setItem(OPEN_FOLDERS_STORAGE_KEY, JSON.stringify([...open]));
  } catch {
    // Without storage, folders open again only until the page is left.
  }
}

/**
 * Loads the folders of one kind the signed-in user sees, with what was changed here since over
 * what loaded: `change` puts a folder made or changed in, or takes one deleted out with `null`.
 * It also keeps which of them are open, in this browser, so a list opens as it was left, and
 * which were opened since it loaded, `opened`, whose rows fade in. `expandAll` and `collapseAll`
 * open or close every folder of its kind, leaving the other kind's as they are.
 */
export function useFolders(kind: FolderKind): {
  loaded: Loaded<Folder[]>;
  folders: Folder[] | undefined;
  change: (id: string, folder: Folder | null) => void;
  open: ReadonlySet<string>;
  opened: ReadonlySet<string>;
  toggle: (id: string) => void;
  reveal: (id: string | null) => void;
  expandAll: () => void;
  collapseAll: () => void;
} {
  const loaded = useLoaded(fetchFolders);
  // What was made, changed or deleted here since it loaded, over what loaded.
  const [changed, setChanged] = useState<Map<string, Folder | null>>(new Map());
  const [open, setOpen] = useState(storedOpen);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  let folders: Folder[] | undefined;
  if (loaded.kind === "loaded") {
    const all = new Map(loaded.value.map((f) => [f.id, f]));
    for (const [id, folder] of changed) {
      if (folder) all.set(id, folder);
      else all.delete(id);
    }
    folders = [...all.values()]
      .filter((f) => f.kind === kind)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const update = (next: Set<string>) => {
    storeOpen(next);
    setOpen(next);
    setOpened(new Set([...opened, ...[...next].filter((id) => !open.has(id))]));
  };
  return {
    loaded,
    folders,
    change: (id, folder) => {
      setChanged((current) => new Map(current).set(id, folder));
    },
    open,
    opened,
    toggle: (id) => {
      const next = new Set(open);
      if (!next.delete(id)) next.add(id);
      update(next);
    },
    // Opens a folder and every one it's in, so what was just put in it shows.
    reveal: (id) => {
      if (!id || !folders) return;
      update(new Set([...open, ...pathTo(folders, id)]));
    },
    expandAll: () => {
      if (!folders) return;
      update(new Set([...open, ...folders.map((f) => f.id)]));
    },
    // Only this kind's: the other kind's folders share the stored list.
    collapseAll: () => {
      if (!folders) return;
      const ids = new Set(folders.map((f) => f.id));
      update(new Set([...open].filter((id) => !ids.has(id))));
    },
  };
}
