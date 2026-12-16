import { fn } from "storybook/test";

import preview from "../../.storybook/preview";
import { admin, folders, viewer } from "../../test/fixtures";
import {
  DeleteFolderDialog,
  MoveDialog,
  NewFolderDialog,
  RenameFolderDialog,
} from "./FolderDialogs";
import { destinationsOf } from "./tree";

const [finance, monthEnd, scratch] = folders;

const meta = preview.meta({
  title: "Folders/FolderDialogs",
  component: NewFolderDialog,
  args: { user: admin, kind: "query" as const, onOpenChange: fn(), onCreated: fn() },
});

// At the top, who sees it has to be picked.
export const New = meta.story();

export const NewForAViewer = meta.story({ args: { user: viewer } });

// In a folder, it's seen by whoever sees that one.
export const NewInside = meta.story({ args: { parent: finance } });

export const Rename = meta.story({
  render: () => <RenameFolderDialog folder={scratch!} onOpenChange={fn()} onSaved={fn()} />,
});

export const Move = meta.story({
  render: () => (
    <MoveDialog
      name="Unpaid invoices"
      current={monthEnd!.id}
      destinations={destinationsOf(
        folders.filter((f) => f.kind === "query" && f.scope === "global"),
      )}
      onOpenChange={fn()}
      onMove={fn()}
    />
  ),
});

export const Delete = meta.story({
  render: () => <DeleteFolderDialog folder={monthEnd!} onOpenChange={fn()} onDeleted={fn()} />,
});
