import type { Me, QueryScope, SavedQuery } from "@pg_select1/shared";
import { FileCodeIcon, FolderPlusIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
import { type MouseEvent, useState } from "react";

import { IconButton } from "@/components/IconButton";
import { Loading } from "@/components/Loading";
import { ScopeSection } from "@/components/ScopeSection";
import { SearchBox } from "@/components/SearchBox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MoveDialog } from "@/folders/FolderDialogs";
import {
  ExpandFoldersButtons,
  type FolderAction,
  FolderActionDialog,
  FolderRow,
} from "@/folders/FolderRows";
import { canMove, destinationsOf, type Entry, indentOf } from "@/folders/tree";
import { useFolderDrag } from "@/folders/useFolderDrag";
import { useFolders } from "@/folders/useFolders";
import { useSearch } from "@/folders/useSearch";
import { displayName } from "@/lib/display";
import { type Loaded, useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { navigate } from "@/router";

import { explorePathOf, fetchSavedQueries, updateSavedQuery } from "./api";
import { DeleteSavedQueryDialog, EditSavedQueryDialog } from "./SavedQueryDialogs";
import { SavedQueryHistoryDialog } from "./SavedQueryHistoryDialog";

// The one dialog open at a time.
type Open =
  | { kind: "none" }
  | { kind: "edit"; query: SavedQuery }
  | { kind: "history"; query: SavedQuery }
  | { kind: "move"; query: SavedQuery }
  | { kind: "delete"; query: SavedQuery }
  | { kind: "folder"; action: FolderAction };

// How a query's result is shown, as the explorer opens it and dashboards show it, with its icon.
function ShownAs({ query }: { query: SavedQuery }) {
  const { label, icon: Icon } = displayName(query.display);
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground [&_svg]:size-4">
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}

// One scope's folders and queries, as a table, each folder's queries under it while it's open.
// Its columns are fixed widths, so the private and public tables line up one above the other.
// Its rows are dragged into folders, and to the top on its header.
function SavedQueriesTable({
  scope,
  entries,
  drag,
  onToggle,
  onFolderAction,
  onEdit,
  onHistory,
  onMove,
  movable,
  onDelete,
}: {
  scope: QueryScope;
  entries: Entry<SavedQuery>[];
  drag: ReturnType<typeof useFolderDrag<SavedQuery>>;
  onToggle: (id: string) => void;
  onFolderAction: (action: FolderAction) => void;
  onEdit: (query: SavedQuery) => void;
  onHistory: (query: SavedQuery) => void;
  onMove: (query: SavedQuery) => void;
  movable: (query: SavedQuery) => boolean;
  onDelete: (query: SavedQuery) => void;
}) {
  return (
    <Table className="min-w-2xl table-fixed" {...drag.table}>
      <TableHeader>
        <TableRow {...drag.top(scope)}>
          <TableHead>Name</TableHead>
          <TableHead className="w-48">Database</TableHead>
          <TableHead className="w-36">Shown as</TableHead>
          <TableHead className="w-32">Updated</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          if (entry.kind === "folder") {
            return (
              <FolderRow
                key={entry.folder.id}
                entry={entry}
                span={4}
                onToggle={onToggle}
                onAction={onFolderAction}
                drag={drag.row(entry)}
              />
            );
          }
          const { item: query } = entry;
          return (
            <TableRow
              key={query.id}
              {...drag.row(entry)}
              className={cn(entry.fresh && "animate-fade-in")}
            >
              <TableCell className="break-words whitespace-normal">
                <div style={indentOf(entry.depth)} className="flex items-start gap-1.5">
                  {/* Past where a folder's chevron is, so it lines up with folders' icons. */}
                  <FileCodeIcon
                    aria-hidden
                    className="mt-0.5 ml-5.5 size-4 shrink-0 text-muted-foreground"
                  />
                  <div className="min-w-0">
                    <a
                      href={explorePathOf(query)}
                      // So dragging it drags its row into a folder.
                      draggable={false}
                      className="font-medium underline-offset-4 hover:underline"
                      onClick={(event: MouseEvent) => {
                        event.preventDefault();
                        navigate(explorePathOf(query));
                      }}
                    >
                      {query.name}
                    </a>
                    {query.description && (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {query.description}
                      </p>
                    )}
                  </div>
                </div>
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {query.fdw ? "multi-database" : (query.database?.name ?? "none")}
              </TableCell>
              <TableCell>
                <ShownAs query={query} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                <time dateTime={query.updatedAt}>
                  {new Date(query.updatedAt).toLocaleDateString(undefined, {
                    dateStyle: "medium",
                  })}
                </time>
              </TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label={`Actions for ${query.name}`}>
                      <MoreHorizontalIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() => {
                        navigate(explorePathOf(query));
                      }}
                    >
                      Open in explorer
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        onHistory(query);
                      }}
                    >
                      History
                    </DropdownMenuItem>
                    {query.canEdit && (
                      <>
                        <DropdownMenuItem
                          onSelect={() => {
                            onEdit(query);
                          }}
                        >
                          Edit details
                        </DropdownMenuItem>
                        {movable(query) && (
                          <DropdownMenuItem
                            onSelect={() => {
                              onMove(query);
                            }}
                          >
                            Move to folder…
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => {
                            onDelete(query);
                          }}
                        >
                          Delete
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * Lists the saved queries the signed-in user sees, by name: their own private ones first, then
 * everyone's public ones, each with how its result is shown, in folders of their scope or at the
 * top. Opening one takes it to the explorer, where its SQL is changed; its name, description,
 * who sees it and its folder are changed here, and it can be deleted, by those who can change
 * it. Its history is shown here too, for anyone who sees it, and its older values restored by
 * those who can change it. New queries are saved from the explorer. Folders are made here,
 * private or public for good, and renamed, moved and, once empty, deleted. Queries and folders are moved
 * with a dialog, or dragged into a folder or onto a table's header for the top.
 */
export function SavedQueriesPage({ user }: { user: Me }) {
  const loaded = useLoaded(fetchSavedQueries);
  const filing = useFolders("query");
  // What was changed or deleted here since it loaded, over what loaded.
  const [changed, setChanged] = useState<Map<string, SavedQuery | null>>(new Map());
  const [open, setOpen] = useState<Open>({ kind: "none" });

  const queries = withChanges(loaded, changed);
  const change = (id: string, query: SavedQuery | null) => {
    setChanged((current) => new Map(current).set(id, query));
  };
  const drag = useFolderDrag<SavedQuery>({
    filing,
    moveItem: async (query, folderId) => {
      const saved = await updateSavedQuery(query.id, { folderId });
      change(saved.id, saved);
    },
  });
  const { folders } = filing;
  const search = useSearch(filing);
  const entries = (scope: QueryScope) =>
    search.entriesOf(
      folders?.filter((f) => f.scope === scope) ?? [],
      queries?.filter((query) => query.scope === scope) ?? [],
      (query) => [query.name, query.description],
    );
  const privateEntries = entries("private");
  const publicEntries = entries("public");
  const ready = queries !== undefined && folders !== undefined;
  const failed =
    loaded.kind === "failed" ? loaded : filing.loaded.kind === "failed" ? filing.loaded : null;
  const edit = (query: SavedQuery) => {
    setOpen({ kind: "edit", query });
  };
  const showHistory = (query: SavedQuery) => {
    setOpen({ kind: "history", query });
  };
  const move = (query: SavedQuery) => {
    setOpen({ kind: "move", query });
  };
  const remove = (query: SavedQuery) => {
    setOpen({ kind: "delete", query });
  };
  const onFolderAction = (action: FolderAction) => {
    setOpen({ kind: "folder", action });
  };
  const table = (scope: QueryScope, scopeEntries: Entry<SavedQuery>[]) => (
    <SavedQueriesTable
      scope={scope}
      entries={scopeEntries}
      drag={drag}
      onToggle={search.toggle}
      onFolderAction={onFolderAction}
      onEdit={edit}
      onHistory={showHistory}
      onMove={move}
      movable={(query) => canMove(folders?.filter((f) => f.scope === query.scope) ?? [], query)}
      onDelete={remove}
    />
  );
  const closeDialog = (nextOpen: boolean) => {
    if (!nextOpen) setOpen({ kind: "none" });
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        {/* It wraps its own lines before the buttons go under it. */}
        <div className="min-w-0 flex-[1_1_16rem]">
          <h1 className="text-lg font-semibold">Saved queries</h1>
          <p className="text-sm text-muted-foreground">
            Queries saved to run again, yours first, then those shared with everyone.
          </p>
        </div>
        <div className="flex gap-2">
          <SearchBox
            label="Search saved queries"
            value={search.search}
            onChange={search.setSearch}
          />
          <ExpandFoldersButtons filing={filing} searching={search.keyword !== ""} />
          <IconButton
            label="New folder"
            icon={<FolderPlusIcon />}
            onClick={() => {
              onFolderAction({ kind: "new" });
            }}
          />
          <IconButton
            label="New query"
            icon={<PlusIcon />}
            onClick={() => {
              navigate("/explore");
            }}
          />
        </div>
      </div>

      {failed ? (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load saved queries: {failed.message}
        </p>
      ) : (
        !ready && <Loading />
      )}
      {drag.error && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          {drag.error}
        </p>
      )}
      {ready && queries.length === 0 && folders.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No saved queries yet. Write one in the explorer and save it to find it here.
        </div>
      )}
      {ready && (queries.length > 0 || folders.length > 0) && (
        // Keyed by the search, so the list fades in each time a search changes it, as a page does.
        <div
          key={search.keyword}
          className={cn("grid gap-4", search.searched && "animate-fade-in")}
        >
          <ScopeSection
            scope="private"
            count={privateEntries.length}
            keyword={search.keyword}
            empty="None yet. Queries you save are yours alone until you share them."
          >
            {table("private", privateEntries)}
          </ScopeSection>
          <ScopeSection
            scope="public"
            count={publicEntries.length}
            keyword={search.keyword}
            empty="None yet. Queries shared with everyone show here."
          >
            {table("public", publicEntries)}
          </ScopeSection>
        </div>
      )}

      {open.kind === "edit" && (
        <EditSavedQueryDialog
          user={user}
          query={open.query}
          onOpenChange={closeDialog}
          onSaved={(saved) => {
            change(saved.id, saved);
          }}
        />
      )}
      {open.kind === "history" && (
        <SavedQueryHistoryDialog
          user={user}
          query={open.query}
          onOpenChange={closeDialog}
          onRestored={(saved) => {
            change(saved.id, saved);
          }}
        />
      )}
      {open.kind === "move" && (
        <MoveDialog
          name={open.query.name}
          current={open.query.folderId}
          destinations={destinationsOf(folders?.filter((f) => f.scope === open.query.scope) ?? [])}
          onOpenChange={closeDialog}
          onMove={async (folderId) => {
            const saved = await updateSavedQuery(open.query.id, { folderId });
            change(saved.id, saved);
            filing.reveal(saved.folderId);
          }}
        />
      )}
      {open.kind === "folder" && (
        <FolderActionDialog
          user={user}
          kind="query"
          action={open.action}
          filing={filing}
          onClose={() => {
            setOpen({ kind: "none" });
          }}
        />
      )}
      {open.kind === "delete" && (
        <DeleteSavedQueryDialog
          query={open.query}
          onOpenChange={closeDialog}
          onDeleted={(id) => {
            change(id, null);
          }}
        />
      )}
    </div>
  );
}

// The queries as loaded, with the changes made since, still by name.
function withChanges(
  loaded: Loaded<SavedQuery[]>,
  changed: Map<string, SavedQuery | null>,
): SavedQuery[] | undefined {
  if (loaded.kind !== "loaded") return undefined;
  return loaded.value
    .map((query) => (changed.has(query.id) ? changed.get(query.id) : query))
    .filter((query): query is SavedQuery => query !== null && query !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
}
