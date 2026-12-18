import type { DashboardSummary, Me, QueryScope } from "@pg_select1/shared";
import { FolderPlusIcon, LayoutDashboardIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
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
import { type Loaded, useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { navigate } from "@/router";

import { dashboardPath, fetchDashboards, updateDashboard } from "./api";
import { DeleteDashboardDialog, EditDashboardDialog, NewDashboardDialog } from "./DashboardDialogs";

// The one dialog open at a time.
type Open =
  | { kind: "none" }
  | { kind: "new" }
  | { kind: "edit"; dashboard: DashboardSummary }
  | { kind: "move"; dashboard: DashboardSummary }
  | { kind: "delete"; dashboard: DashboardSummary }
  | { kind: "folder"; action: FolderAction };

// One scope's folders and dashboards, as a table, each folder's dashboards under it while it's
// open. Its columns are fixed widths, so the private and public tables line up one above the
// other. Its rows are dragged into folders, and to the top on its header.
function DashboardsTable({
  scope,
  entries,
  drag,
  onToggle,
  onFolderAction,
  onEdit,
  onMove,
  movable,
  onDelete,
}: {
  scope: QueryScope;
  entries: Entry<DashboardSummary>[];
  drag: ReturnType<typeof useFolderDrag<DashboardSummary>>;
  onToggle: (id: string) => void;
  onFolderAction: (action: FolderAction) => void;
  onEdit: (dashboard: DashboardSummary) => void;
  onMove: (dashboard: DashboardSummary) => void;
  movable: (dashboard: DashboardSummary) => boolean;
  onDelete: (dashboard: DashboardSummary) => void;
}) {
  return (
    <Table className="min-w-xl table-fixed" {...drag.table}>
      <TableHeader>
        <TableRow {...drag.top(scope)}>
          <TableHead>Title</TableHead>
          <TableHead className="w-24">Queries</TableHead>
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
                span={3}
                onToggle={onToggle}
                onAction={onFolderAction}
                drag={drag.row(entry)}
              />
            );
          }
          const { item: dashboard } = entry;
          return (
            <TableRow
              key={dashboard.id}
              {...drag.row(entry)}
              className={cn(entry.fresh && "animate-fade-in")}
            >
              <TableCell className="break-words whitespace-normal">
                <div style={indentOf(entry.depth)} className="flex items-start gap-1.5">
                  {/* Past where a folder's chevron is, so it lines up with folders' icons. */}
                  <LayoutDashboardIcon
                    aria-hidden
                    className="mt-0.5 ml-5.5 size-4 shrink-0 text-muted-foreground"
                  />
                  <div className="min-w-0">
                    <a
                      href={dashboardPath(dashboard.id)}
                      // So dragging it drags its row into a folder.
                      draggable={false}
                      className="font-medium underline-offset-4 hover:underline"
                      onClick={(event: MouseEvent) => {
                        event.preventDefault();
                        navigate(dashboardPath(dashboard.id));
                      }}
                    >
                      {dashboard.name}
                    </a>
                    {dashboard.description && (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {dashboard.description}
                      </p>
                    )}
                  </div>
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                {dashboard.itemCount}
              </TableCell>
              <TableCell className="text-muted-foreground">
                <time dateTime={dashboard.updatedAt}>
                  {new Date(dashboard.updatedAt).toLocaleDateString(undefined, {
                    dateStyle: "medium",
                  })}
                </time>
              </TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Actions for ${dashboard.name}`}
                    >
                      <MoreHorizontalIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() => {
                        navigate(dashboardPath(dashboard.id));
                      }}
                    >
                      Open
                    </DropdownMenuItem>
                    {dashboard.canEdit && (
                      <>
                        <DropdownMenuItem
                          onSelect={() => {
                            onEdit(dashboard);
                          }}
                        >
                          Edit details
                        </DropdownMenuItem>
                        {movable(dashboard) && (
                          <DropdownMenuItem
                            onSelect={() => {
                              onMove(dashboard);
                            }}
                          >
                            Move to folder…
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => {
                            onDelete(dashboard);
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
 * Lists the dashboards the signed-in user sees, by title: their own private ones first, then
 * everyone's public ones, in folders of their scope or at the top. A new one is made here and
 * opens on its own page, where its queries are added; its title, description, who sees it and
 * its folder are changed here too, and it can be deleted, by those who can change it. Folders
 * are made here, private or public for good, and renamed, moved and, once empty, deleted.
 * Dashboards and folders are moved with a dialog, or dragged into a folder or onto a table's
 * header for the top.
 */
export function DashboardsPage({ user }: { user: Me }) {
  const loaded = useLoaded(fetchDashboards);
  const filing = useFolders("dashboard");
  // What was changed or deleted here since it loaded, over what loaded.
  const [changed, setChanged] = useState<Map<string, DashboardSummary | null>>(new Map());
  const [open, setOpen] = useState<Open>({ kind: "none" });

  const dashboards = withChanges(loaded, changed);
  const change = (id: string, dashboard: DashboardSummary | null) => {
    setChanged((current) => new Map(current).set(id, dashboard));
  };
  const drag = useFolderDrag<DashboardSummary>({
    filing,
    moveItem: async (dashboard, folderId) => {
      const saved = await updateDashboard(dashboard.id, { folderId });
      change(saved.id, saved);
    },
  });
  const { folders } = filing;
  const search = useSearch(filing);
  const entries = (scope: QueryScope) =>
    search.entriesOf(
      folders?.filter((f) => f.scope === scope) ?? [],
      dashboards?.filter((dashboard) => dashboard.scope === scope) ?? [],
      (dashboard) => [dashboard.name, dashboard.description],
    );
  const privateEntries = entries("private");
  const publicEntries = entries("public");
  const ready = dashboards !== undefined && folders !== undefined;
  const failed =
    loaded.kind === "failed" ? loaded : filing.loaded.kind === "failed" ? filing.loaded : null;
  const edit = (dashboard: DashboardSummary) => {
    setOpen({ kind: "edit", dashboard });
  };
  const move = (dashboard: DashboardSummary) => {
    setOpen({ kind: "move", dashboard });
  };
  const remove = (dashboard: DashboardSummary) => {
    setOpen({ kind: "delete", dashboard });
  };
  const onFolderAction = (action: FolderAction) => {
    setOpen({ kind: "folder", action });
  };
  const table = (scope: QueryScope, scopeEntries: Entry<DashboardSummary>[]) => (
    <DashboardsTable
      scope={scope}
      entries={scopeEntries}
      drag={drag}
      onToggle={search.toggle}
      onFolderAction={onFolderAction}
      onEdit={edit}
      onMove={move}
      movable={(dashboard) =>
        canMove(folders?.filter((f) => f.scope === dashboard.scope) ?? [], dashboard)
      }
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
          <h1 className="text-lg font-semibold">Dashboards</h1>
          <p className="text-sm text-muted-foreground">
            Saved queries shown together, run each time one is opened.
          </p>
        </div>
        <div className="flex gap-2">
          <SearchBox label="Search dashboards" value={search.search} onChange={search.setSearch} />
          <ExpandFoldersButtons filing={filing} searching={search.keyword !== ""} />
          <IconButton
            label="New folder"
            icon={<FolderPlusIcon />}
            onClick={() => {
              onFolderAction({ kind: "new" });
            }}
          />
          <IconButton
            label="New dashboard"
            icon={<PlusIcon />}
            onClick={() => {
              setOpen({ kind: "new" });
            }}
          />
        </div>
      </div>

      {failed ? (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load dashboards: {failed.message}
        </p>
      ) : (
        !ready && <Loading />
      )}
      {drag.error && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          {drag.error}
        </p>
      )}
      {ready && dashboards.length === 0 && folders.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No dashboards yet. Make one to see the rows of several saved queries on one page.
        </div>
      )}
      {ready && (dashboards.length > 0 || folders.length > 0) && (
        // Keyed by the search, so the list fades in each time a search changes it, as a page does.
        <div
          key={search.keyword}
          className={cn("grid gap-4", search.searched && "animate-fade-in")}
        >
          <ScopeSection
            scope="private"
            count={privateEntries.length}
            keyword={search.keyword}
            empty="None yet. Dashboards you make are yours alone until you share them."
          >
            {table("private", privateEntries)}
          </ScopeSection>
          <ScopeSection
            scope="public"
            count={publicEntries.length}
            keyword={search.keyword}
            empty="None yet. Dashboards shared with everyone show here."
          >
            {table("public", publicEntries)}
          </ScopeSection>
        </div>
      )}

      {open.kind === "new" && (
        <NewDashboardDialog
          user={user}
          onOpenChange={closeDialog}
          onCreated={(created) => {
            navigate(dashboardPath(created.id));
          }}
        />
      )}
      {open.kind === "edit" && (
        <EditDashboardDialog
          user={user}
          dashboard={open.dashboard}
          onOpenChange={closeDialog}
          onSaved={(saved) => {
            change(saved.id, saved);
          }}
        />
      )}
      {open.kind === "move" && (
        <MoveDialog
          name={open.dashboard.name}
          current={open.dashboard.folderId}
          destinations={destinationsOf(
            folders?.filter((f) => f.scope === open.dashboard.scope) ?? [],
          )}
          onOpenChange={closeDialog}
          onMove={async (folderId) => {
            const saved = await updateDashboard(open.dashboard.id, { folderId });
            change(saved.id, saved);
            filing.reveal(saved.folderId);
          }}
        />
      )}
      {open.kind === "folder" && (
        <FolderActionDialog
          user={user}
          kind="dashboard"
          action={open.action}
          filing={filing}
          onClose={() => {
            setOpen({ kind: "none" });
          }}
        />
      )}
      {open.kind === "delete" && (
        <DeleteDashboardDialog
          dashboard={open.dashboard}
          onOpenChange={closeDialog}
          onDeleted={(id) => {
            change(id, null);
          }}
        />
      )}
    </div>
  );
}

// The dashboards as loaded, with the changes made since, still by title.
function withChanges(
  loaded: Loaded<DashboardSummary[]>,
  changed: Map<string, DashboardSummary | null>,
): DashboardSummary[] | undefined {
  if (loaded.kind !== "loaded") return undefined;
  return loaded.value
    .map((dashboard) => (changed.has(dashboard.id) ? changed.get(dashboard.id) : dashboard))
    .filter(
      (dashboard): dashboard is DashboardSummary => dashboard !== null && dashboard !== undefined,
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}
