import type { Folder, FolderKind, Me } from "@pg_select1/shared";
import {
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  FolderIcon,
  FolderOpenIcon,
  MoreHorizontalIcon,
} from "lucide-react";

import { IconButton } from "@/components/IconButton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { updateFolder } from "./api";
import {
  DeleteFolderDialog,
  MoveDialog,
  NewFolderDialog,
  RenameFolderDialog,
} from "./FolderDialogs";
import { destinationsOf, type Entry, type Filed, indentOf } from "./tree";
import type { RowDrag } from "./useFolderDrag";
import type { useFolders } from "./useFolders";

/** Something to do to a folder, in its dialog: make one in it, rename, move or delete it. */
export type FolderAction =
  | { kind: "new"; parent?: Folder }
  | { kind: "rename"; folder: Folder }
  | { kind: "move"; folder: Folder }
  | { kind: "delete"; folder: Folder };

/**
 * Buttons that open or close every folder in a list of saved queries, dashboards or alerts at once, for
 * its header beside the one that makes a folder. Each is disabled when there's nothing for it to
 * do: no folder is closed, or none is open, and both while the list is searched, `searching`,
 * which opens the folders what it finds is in. There are none while there are no folders.
 */
export function ExpandFoldersButtons({
  filing,
  searching = false,
}: {
  filing: ReturnType<typeof useFolders>;
  searching?: boolean;
}) {
  const { folders, open } = filing;
  if (!folders || folders.length === 0) return null;
  const openCount = folders.filter((f) => open.has(f.id)).length;
  return (
    <>
      <IconButton
        label="Expand all folders"
        icon={<ChevronsUpDownIcon />}
        disabled={searching || openCount === folders.length}
        onClick={filing.expandAll}
      />
      <IconButton
        label="Collapse all folders"
        icon={<ChevronsDownUpIcon />}
        disabled={searching || openCount === 0}
        onClick={filing.collapseAll}
      />
    </>
  );
}

/**
 * A folder's row in a list of saved queries, dashboards or alerts, spanning its columns but the last,
 * which has what can be done to it, for those who can change it. Its name opens and closes it,
 * and says how many folders and things are right inside it. Only an empty one can be deleted.
 * `drag`, from {@link useFolderDrag}, lets it be dragged into another folder and dropped on.
 */
export function FolderRow<T extends Filed>({
  entry,
  span,
  onToggle,
  onAction,
  drag,
}: {
  entry: Extract<Entry<T>, { kind: "folder" }>;
  span: number;
  onToggle: (id: string) => void;
  onAction: (action: FolderAction) => void;
  drag?: RowDrag;
}) {
  const { folder, depth, fresh, size, open } = entry;
  const Icon = open ? FolderOpenIcon : FolderIcon;
  return (
    <TableRow {...drag} className={cn(fresh && "animate-fade-in", drag?.className)}>
      <TableCell colSpan={span} className="break-words whitespace-normal">
        <div style={indentOf(depth)}>
          <button
            type="button"
            aria-expanded={open}
            className="-ml-1 flex cursor-pointer items-center gap-1.5 rounded-sm px-1 text-left font-medium transition-colors hover:bg-muted [&_svg]:size-4 [&_svg]:shrink-0"
            onClick={() => {
              onToggle(folder.id);
            }}
          >
            <ChevronRightIcon
              aria-hidden
              className={cn("text-muted-foreground", open && "rotate-90")}
            />
            <Icon aria-hidden className="text-muted-foreground" />
            {folder.name}
            <span className="font-normal text-muted-foreground tabular-nums">
              <span className="sr-only">, </span>
              {size}
              <span className="sr-only"> inside</span>
            </span>
          </button>
        </div>
      </TableCell>
      <TableCell>
        {folder.canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for folder ${folder.name}`}>
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  onAction({ kind: "new", parent: folder });
                }}
              >
                New folder inside
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  onAction({ kind: "rename", folder });
                }}
              >
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  onAction({ kind: "move", folder });
                }}
              >
                Move to folder…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={size > 0}
                onSelect={() => {
                  onAction({ kind: "delete", folder });
                }}
              >
                {size > 0 ? "Delete (empty it first)" : "Delete"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </TableCell>
    </TableRow>
  );
}

/**
 * The dialog for what's being done to a folder of `kind`, `action`, which puts what it made or
 * changed in `filing`'s folders and opens where it went.
 */
export function FolderActionDialog({
  user,
  kind,
  action,
  filing,
  onClose,
}: {
  user: Me;
  kind: FolderKind;
  action: FolderAction;
  filing: ReturnType<typeof useFolders>;
  onClose: () => void;
}) {
  const onOpenChange = (open: boolean) => {
    if (!open) onClose();
  };
  const saved = (folder: Folder) => {
    filing.change(folder.id, folder);
    filing.reveal(folder.parentId);
  };
  if (action.kind === "new") {
    return (
      <NewFolderDialog
        user={user}
        kind={kind}
        parent={action.parent}
        onOpenChange={onOpenChange}
        onCreated={saved}
      />
    );
  }
  if (action.kind === "rename") {
    return (
      <RenameFolderDialog folder={action.folder} onOpenChange={onOpenChange} onSaved={saved} />
    );
  }
  if (action.kind === "move") {
    return (
      <MoveDialog
        name={action.folder.name}
        current={action.folder.parentId}
        destinations={destinationsOf(
          (filing.folders ?? []).filter((f) => f.scope === action.folder.scope),
          action.folder,
        )}
        onOpenChange={onOpenChange}
        onMove={async (parentId) => {
          saved(await updateFolder(action.folder.id, { parentId }));
        }}
      />
    );
  }
  return (
    <DeleteFolderDialog
      folder={action.folder}
      onOpenChange={onOpenChange}
      onDeleted={(id) => {
        filing.change(id, null);
      }}
    />
  );
}
