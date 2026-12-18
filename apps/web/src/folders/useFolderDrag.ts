import type { Folder, QueryScope } from "@pg_select1/shared";
import { type ComponentProps, type DragEvent, useState } from "react";

import { describeError } from "@/lib/api";
import { cn } from "@/lib/utils";

import { updateFolder } from "./api";
import { canMove, destinationsOf, type Entry, type Filed } from "./tree";
import type { useFolders } from "./useFolders";

/** A saved query, a dashboard or an alert, as far as dragging it into a folder goes. */
export interface Draggable extends Filed {
  scope: QueryScope;
  canEdit: boolean;
}

/** What a row of a list of folders and what's in them is given to be dragged and dropped on. */
export type RowDrag = Pick<
  ComponentProps<"tr">,
  "draggable" | "onDragStart" | "onDragEnd" | "onDragOver" | "onDrop" | "className"
>;

// What's being dragged, its scope, and the folders it can be dropped into, `null` for the top.
interface Dragging<T> {
  what: { kind: "item"; item: T } | { kind: "folder"; folder: Folder };
  scope: QueryScope;
  targets: ReadonlySet<string | null>;
}

/**
 * Drags saved queries, dashboards or alerts, and folders, into other folders of their kind and
 * scope in a list of them, wherever the Move dialog could put them: a row dropped on a folder
 * goes into it, on anything else in a folder into that folder, on anything at the top or the
 * header to the top. Only what the signed-in user can change can be dragged. `moveItem` saves where a thing
 * went and puts it in the list; where a folder went is saved here, into `filing`, and the folder
 * it went into opens. `error` says why the last move failed, until the next drag.
 *
 * `row` and `top` hand each row and a scope's header what to drop on them and highlight the
 * folder a drop would go into, or the header for the top; `table` clears that once a drag leaves
 * the table.
 */
export function useFolderDrag<T extends Draggable>({
  filing,
  moveItem,
}: {
  filing: ReturnType<typeof useFolders>;
  moveItem: (item: T, folderId: string | null) => Promise<void>;
}): {
  row: (entry: Entry<T>) => RowDrag;
  top: (scope: QueryScope) => RowDrag;
  table: Pick<ComponentProps<"table">, "onDragLeave">;
  error: string | null;
} {
  const [dragging, setDragging] = useState<Dragging<T> | null>(null);
  // The folder a drop would put it in, `null` for the top, while over a place it can go.
  const [over, setOver] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const folders = filing.folders ?? [];
  const known = new Set(folders.map((f) => f.id));
  // Where something is, `null` at the top, as when its folder was just deleted.
  const placeOf = (folderId: string | null) => (folderId && known.has(folderId) ? folderId : null);
  const scoped = (scope: QueryScope) => folders.filter((f) => f.scope === scope);

  const end = () => {
    setDragging(null);
    setOver(undefined);
  };

  const drop = async (what: Dragging<T>["what"], folderId: string | null) => {
    const name = what.kind === "item" ? what.item.name : what.folder.name;
    try {
      if (what.kind === "item") {
        await moveItem(what.item, folderId);
      } else {
        const saved = await updateFolder(what.folder.id, { parentId: folderId });
        filing.change(saved.id, saved);
      }
      filing.reveal(folderId);
    } catch (failure) {
      setError(`Couldn't move ${name}: ${describeError(failure)}`);
    }
  };

  const source = (
    what: Dragging<T>["what"],
    scope: QueryScope,
    from: string | null,
  ): Pick<RowDrag, "draggable" | "onDragStart" | "onDragEnd"> => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      const targets = new Set(
        destinationsOf(scoped(scope), what.kind === "folder" ? what.folder : undefined).map(
          (d) => d.id,
        ),
      );
      // Dropped where it already is, it doesn't move.
      targets.delete(placeOf(from));
      event.dataTransfer.effectAllowed = "move";
      // Firefox drags only what carries some data.
      event.dataTransfer.setData(
        "text/plain",
        what.kind === "item" ? what.item.name : what.folder.name,
      );
      setError(null);
      setDragging({ what, scope, targets });
    },
    onDragEnd: end,
  });

  const target = (
    scope: QueryScope,
    folderId: string | null,
  ): Pick<RowDrag, "onDragOver" | "onDrop" | "className"> => {
    const allowed = dragging?.scope === scope && dragging.targets.has(folderId);
    return {
      onDragOver: (event: DragEvent) => {
        // Something dragged in from elsewhere, like a file, isn't for here.
        if (!dragging) return;
        setOver(allowed ? folderId : undefined);
        if (!allowed) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      },
      onDrop: (event: DragEvent) => {
        if (!dragging || !allowed) return;
        event.preventDefault();
        end();
        void drop(dragging.what, folderId);
      },
      className: cn(
        allowed &&
          over === folderId &&
          "bg-muted outline-2 -outline-offset-2 outline-ring hover:bg-muted",
      ),
    };
  };

  return {
    row: (entry) => {
      if (entry.kind === "folder") {
        const { folder } = entry;
        return {
          ...(folder.canEdit && source(entry, folder.scope, folder.parentId)),
          ...target(folder.scope, folder.id),
        };
      }
      const { item } = entry;
      const movable = item.canEdit && canMove(scoped(item.scope), item);
      return {
        ...(movable && source(entry, item.scope, item.folderId)),
        // Dropped on a thing, it goes where that thing is, so a thing's row doesn't light up
        // itself but the folder it's in.
        ...target(item.scope, placeOf(item.folderId)),
        className: undefined,
      };
    },
    top: (scope) => target(scope, null),
    table: {
      onDragLeave: (event) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) setOver(undefined);
      },
    },
    error,
  };
}
