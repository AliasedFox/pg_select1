import { describe, expect, test } from "bun:test";

import type { Folder } from "@pg_select1/shared";

import { canMove, destinationsOf, entriesOf, foundEntriesOf, pathTo } from "./tree";

function folder(id: string, name: string, parentId: string | null = null, canEdit = true): Folder {
  return {
    id,
    name,
    kind: "query",
    scope: "public",
    parentId,
    owner: null,
    canEdit,
    createdAt: "2026-01-01T09:00:00.000Z",
    updatedAt: "2026-01-01T09:00:00.000Z",
  };
}

const reports = folder("r", "Reports");
const weekly = folder("w", "Weekly", "r");
const archive = folder("a", "Archive");
const folders = [weekly, reports, archive];
const items = [
  { id: "1", name: "Signups", folderId: "w" },
  { id: "2", name: "Revenue", folderId: "r" },
  { id: "3", name: "Bounces", folderId: null },
  { id: "4", name: "Lost", folderId: "gone" },
];

// Each entry as its name, indented two spaces for each folder it's in, a folder's with a slash.
function outline(open: string[]) {
  return entriesOf(folders, items, new Set(open)).map((entry) =>
    entry.kind === "folder"
      ? `${"  ".repeat(entry.depth)}${entry.folder.name}/ ${entry.size}`
      : `${"  ".repeat(entry.depth)}${entry.item.name}`,
  );
}

describe("entriesOf", () => {
  test("lays out folders first, then things, each by name, with only open folders' insides", () => {
    expect(outline([])).toEqual(["Archive/ 0", "Reports/ 2", "Bounces", "Lost"]);
    expect(outline(["r", "w"])).toEqual([
      "Archive/ 0",
      "Reports/ 2",
      "  Weekly/ 1",
      "    Signups",
      "  Revenue",
      "Bounces",
      "Lost",
    ]);
  });

  test("hides what's in a folder inside a closed one", () => {
    expect(outline(["w"])).toEqual(["Archive/ 0", "Reports/ 2", "Bounces", "Lost"]);
  });

  test("says what's in a folder opened since the list loaded, so it fades in", () => {
    const entries = entriesOf(folders, items, new Set(["r", "w"]), new Set(["w"]));
    const fresh = entries.filter((e) => e.fresh).map((e) => (e.kind === "item" ? e.item.id : ""));
    expect(fresh).toEqual(["1"]);
  });

  test("ends at a loop of folders", () => {
    const loop = [folder("x", "X", "y"), folder("y", "Y", "x")];
    expect(entriesOf(loop, [], new Set(["x", "y"]))).toEqual([]);
  });
});

describe("foundEntriesOf", () => {
  // What was found, as `outline` lays it out, with the folders closed during the search.
  const found = (ids: string[], closed: string[] = []) =>
    foundEntriesOf(
      folders,
      items.filter((item) => ids.includes(item.id)),
      new Set(closed),
    ).map((entry) =>
      entry.kind === "folder"
        ? `${"  ".repeat(entry.depth)}${entry.folder.name}/ ${entry.size}`
        : `${"  ".repeat(entry.depth)}${entry.item.name}`,
    );

  test("shows only the folders what was found is in, open", () => {
    expect(found(["1", "3"])).toEqual(["Reports/ 1", "  Weekly/ 1", "    Signups", "Bounces"]);
    expect(found(["2"])).toEqual(["Reports/ 1", "  Revenue"]);
    expect(found([])).toEqual([]);
  });

  test("keeps a folder closed during the search closed", () => {
    expect(found(["1"], ["w"])).toEqual(["Reports/ 1", "  Weekly/ 1"]);
  });

  test("says every row is fresh, so what's found fades in", () => {
    const entries = foundEntriesOf(folders, items, new Set());
    expect(entries.every((entry) => entry.fresh)).toBe(true);
  });
});

describe("destinationsOf", () => {
  test("lists the top, then every folder as its path", () => {
    expect(destinationsOf(folders).map((d) => d.path)).toEqual([
      "Top level",
      "Archive",
      "Reports",
      "Reports / Weekly",
    ]);
  });

  test("leaves out the folder being moved and what's inside it", () => {
    expect(destinationsOf(folders, reports).map((d) => d.id)).toEqual([null, "a"]);
  });

  test("leaves out folders the user can't put things in, but not those inside them", () => {
    const locked = [folder("r", "Reports", null, false), weekly];
    expect(destinationsOf(locked).map((d) => d.path)).toEqual(["Top level", "Reports / Weekly"]);
  });
});

test("pathTo answers a folder and every one it's in", () => {
  expect(pathTo(folders, "w")).toEqual(["w", "r"]);
  expect(pathTo(folders, "gone")).toEqual([]);
});

test("canMove says whether something has a folder to go in or out of", () => {
  const atTop = { id: "1", name: "Signups", folderId: null };
  expect(canMove(folders, atTop)).toBe(true);
  expect(canMove([], atTop)).toBe(false);
  expect(canMove([folder("r", "Reports", null, false)], atTop)).toBe(false);
  expect(canMove([], { ...atTop, folderId: "gone" })).toBe(true);
});
