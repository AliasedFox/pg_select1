import type { Alert, Me, QueryScope, SavedQuery } from "@pg_select1/shared";
import { BellIcon, FolderPlusIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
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
import { explorePathOf, fetchSavedQueries } from "@/queries/api";
import { navigate } from "@/router";

import { DeleteAlertDialog, EditAlertDialog, NewAlertDialog } from "./AlertDialogs";
import { fetchAlerts, updateAlert } from "./api";
import { Dot } from "./Dot";
import { CONDITION_LABELS, formatTime, intervalLabel, STATES } from "./labels";

// The one dialog open at a time.
type Open =
  | { kind: "none" }
  | { kind: "new" }
  | { kind: "edit"; alert: Alert }
  | { kind: "move"; alert: Alert }
  | { kind: "delete"; alert: Alert }
  | { kind: "folder"; action: FolderAction };

// An alert's saved query, linking to it in the explorer when the signed-in user sees it.
function QueryLink({ alert, query }: { alert: Alert; query: SavedQuery | undefined }) {
  if (!alert.savedQuery) {
    return <span className="italic">A query you can't see</span>;
  }
  if (!query) return <span>{alert.savedQuery.name}</span>;
  return (
    <a
      href={explorePathOf(query)}
      className="underline-offset-4 hover:text-foreground hover:underline"
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        navigate(explorePathOf(query));
      }}
    >
      {alert.savedQuery.name}
    </a>
  );
}

// One scope's folders and alerts, as a table, each folder's alerts under it while it's open. Its
// columns are fixed widths, so the private and public tables line up one above the other. Its
// rows are dragged into folders, and to the top on its header.
function AlertsTable({
  scope,
  entries,
  queries,
  fresh,
  drag,
  onToggle,
  onFolderAction,
  onEdit,
  onMove,
  movable,
  onDelete,
}: {
  scope: QueryScope;
  entries: Entry<Alert>[];
  queries: Map<string, SavedQuery>;
  fresh: ReadonlySet<string>;
  drag: ReturnType<typeof useFolderDrag<Alert>>;
  onToggle: (id: string) => void;
  onFolderAction: (action: FolderAction) => void;
  onEdit: (alert: Alert) => void;
  onMove: (alert: Alert) => void;
  movable: (alert: Alert) => boolean;
  onDelete: (alert: Alert) => void;
}) {
  return (
    <Table className="min-w-xl table-fixed" {...drag.table}>
      <TableHeader>
        <TableRow {...drag.top(scope)}>
          <TableHead>Name</TableHead>
          <TableHead className="w-56">Runs</TableHead>
          <TableHead className="w-48">Status</TableHead>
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
          const { item: alert } = entry;
          const state = STATES[alert.state ?? "pending"];
          return (
            <TableRow
              key={alert.id}
              {...drag.row(entry)}
              className={cn((entry.fresh || fresh.has(alert.id)) && "animate-fade-in")}
            >
              <TableCell className="break-words whitespace-normal">
                <div style={indentOf(entry.depth)} className="flex items-start gap-1.5">
                  {/* Past where a folder's chevron is, so it lines up with folders' icons. */}
                  <BellIcon
                    aria-hidden
                    className="mt-0.5 ml-5.5 size-4 shrink-0 text-muted-foreground"
                  />
                  <div className="min-w-0">
                    <p className="font-medium">{alert.name}</p>
                    <p className="text-xs text-muted-foreground">
                      <QueryLink alert={alert} query={queries.get(alert.savedQueryId)} />
                    </p>
                  </div>
                </div>
              </TableCell>
              <TableCell className="whitespace-normal text-muted-foreground">
                <p>{intervalLabel(alert.intervalMinutes)}</p>
                <p className="text-xs">
                  When it {CONDITION_LABELS[alert.triggerWhen].toLowerCase()}
                </p>
              </TableCell>
              <TableCell className="whitespace-normal">
                <p className="flex items-center gap-2">
                  <Dot className={state.dot} />
                  {state.label}
                </p>
                {alert.lastRunAt && (
                  <p className="text-xs text-muted-foreground">
                    Checked <time dateTime={alert.lastRunAt}>{formatTime(alert.lastRunAt)}</time>
                  </p>
                )}
                {alert.state === "error" && alert.lastError && (
                  <p className="line-clamp-2 text-xs text-destructive" title={alert.lastError}>
                    {alert.lastError}
                  </p>
                )}
              </TableCell>
              <TableCell>
                {alert.canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`Actions for ${alert.name}`}>
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => {
                          onEdit(alert);
                        }}
                      >
                        Edit
                      </DropdownMenuItem>
                      {movable(alert) && (
                        <DropdownMenuItem
                          onSelect={() => {
                            onMove(alert);
                          }}
                        >
                          Move to folder…
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => {
                          onDelete(alert);
                        }}
                      >
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * Lists the alerts the signed-in user sees, by name: their own private ones first, then
 * everyone's public ones, each with its saved query, how often it runs, when it triggers and how
 * its last run went, in folders of their scope or at the top. Alerts are made, changed and
 * deleted here, by those who can change them. Folders are made here, private or public for
 * good, and renamed, moved and, once empty, deleted. Alerts and folders are moved with a dialog,
 * or dragged into a folder or onto a table's header for the top. What alerts did is on the
 * activity page, from the bell in the header.
 */
export function AlertsPage({ user }: { user: Me }) {
  const loaded = useLoaded(fetchAlerts);
  const queries = useLoaded(fetchSavedQueries);
  const filing = useFolders("alert");
  // What was made, changed or deleted here since it loaded, over what loaded.
  const [changed, setChanged] = useState<Map<string, Alert | null>>(new Map());
  const [open, setOpen] = useState<Open>({ kind: "none" });

  const alerts = withChanges(loaded, changed);
  const change = (id: string, alert: Alert | null) => {
    setChanged((current) => new Map(current).set(id, alert));
  };
  // Those made here, which fade in as they're added.
  const fresh = new Set(
    loaded.kind === "loaded"
      ? [...changed.keys()].filter((id) => !loaded.value.some((a) => a.id === id))
      : [],
  );
  const byId = new Map(
    queries.kind === "loaded" ? queries.value.map((q) => [q.id, q] as const) : [],
  );
  const drag = useFolderDrag<Alert>({
    filing,
    moveItem: async (alert, folderId) => {
      const saved = await updateAlert(alert.id, { folderId });
      change(saved.id, saved);
    },
  });
  const { folders } = filing;
  const search = useSearch(filing);
  const entries = (scope: QueryScope) =>
    search.entriesOf(
      folders?.filter((f) => f.scope === scope) ?? [],
      alerts?.filter((alert) => alert.scope === scope) ?? [],
      (alert) => [alert.name, alert.savedQuery?.name],
    );
  const privateEntries = entries("private");
  const publicEntries = entries("public");
  const ready = alerts !== undefined && folders !== undefined;
  const failed =
    loaded.kind === "failed" ? loaded : filing.loaded.kind === "failed" ? filing.loaded : null;
  const onFolderAction = (action: FolderAction) => {
    setOpen({ kind: "folder", action });
  };
  const closeDialog = (nextOpen: boolean) => {
    if (!nextOpen) setOpen({ kind: "none" });
  };
  const table = (scope: QueryScope, scopeEntries: Entry<Alert>[]) => (
    <AlertsTable
      scope={scope}
      entries={scopeEntries}
      queries={byId}
      fresh={fresh}
      drag={drag}
      onToggle={search.toggle}
      onFolderAction={onFolderAction}
      onEdit={(alert) => {
        setOpen({ kind: "edit", alert });
      }}
      onMove={(alert) => {
        setOpen({ kind: "move", alert });
      }}
      movable={(alert) => canMove(folders?.filter((f) => f.scope === alert.scope) ?? [], alert)}
      onDelete={(alert) => {
        setOpen({ kind: "delete", alert });
      }}
    />
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        {/* It wraps its own lines before the buttons go under it. */}
        <div className="min-w-0 flex-[1_1_16rem]">
          <h1 className="text-lg font-semibold">Alerts</h1>
          <p className="text-sm text-muted-foreground">
            Saved queries run on a schedule, triggered by rows or by none.
          </p>
        </div>
        <div className="flex gap-2">
          <SearchBox label="Search alerts" value={search.search} onChange={search.setSearch} />
          <ExpandFoldersButtons filing={filing} searching={search.keyword !== ""} />
          <IconButton
            label="New folder"
            icon={<FolderPlusIcon />}
            onClick={() => {
              onFolderAction({ kind: "new" });
            }}
          />
          <IconButton
            label="New alert"
            icon={<PlusIcon />}
            onClick={() => {
              setOpen({ kind: "new" });
            }}
          />
        </div>
      </div>

      {failed ? (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load alerts: {failed.message}
        </p>
      ) : (
        !ready && <Loading />
      )}
      {drag.error && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          {drag.error}
        </p>
      )}
      {ready && alerts.length === 0 && folders.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No alerts yet. Make one to hear when a saved query finds something, or stops finding it.
        </div>
      )}
      {ready && (alerts.length > 0 || folders.length > 0) && (
        // Keyed by the search, so the list fades in each time a search changes it, as a page does.
        <div
          key={search.keyword}
          className={cn("grid gap-4", search.searched && "animate-fade-in")}
        >
          <ScopeSection
            scope="private"
            count={privateEntries.length}
            keyword={search.keyword}
            empty="None yet. Alerts you make are yours alone until you share them."
          >
            {table("private", privateEntries)}
          </ScopeSection>
          <ScopeSection
            scope="public"
            count={publicEntries.length}
            keyword={search.keyword}
            empty="None yet. Alerts shared with everyone show here."
          >
            {table("public", publicEntries)}
          </ScopeSection>
        </div>
      )}

      {open.kind === "new" && (
        <NewAlertDialog
          user={user}
          queries={queries}
          onOpenChange={closeDialog}
          onCreated={(created) => {
            change(created.id, created);
          }}
        />
      )}
      {open.kind === "edit" && (
        <EditAlertDialog
          user={user}
          alert={open.alert}
          queries={queries}
          onOpenChange={closeDialog}
          onSaved={(saved) => {
            change(saved.id, saved);
          }}
        />
      )}
      {open.kind === "move" && (
        <MoveDialog
          name={open.alert.name}
          current={open.alert.folderId}
          destinations={destinationsOf(folders?.filter((f) => f.scope === open.alert.scope) ?? [])}
          onOpenChange={closeDialog}
          onMove={async (folderId) => {
            const saved = await updateAlert(open.alert.id, { folderId });
            change(saved.id, saved);
            filing.reveal(saved.folderId);
          }}
        />
      )}
      {open.kind === "folder" && (
        <FolderActionDialog
          user={user}
          kind="alert"
          action={open.action}
          filing={filing}
          onClose={() => {
            setOpen({ kind: "none" });
          }}
        />
      )}
      {open.kind === "delete" && (
        <DeleteAlertDialog
          alert={open.alert}
          onOpenChange={closeDialog}
          onDeleted={(id) => {
            change(id, null);
          }}
        />
      )}
    </div>
  );
}

// The alerts as loaded, with those made, changed and deleted since, still by name.
function withChanges(
  loaded: Loaded<Alert[]>,
  changed: Map<string, Alert | null>,
): Alert[] | undefined {
  if (loaded.kind !== "loaded") return undefined;
  const byId = new Map<string, Alert | null>(loaded.value.map((a) => [a.id, a]));
  for (const [id, alert] of changed) byId.set(id, alert);
  return [...byId.values()]
    .filter((alert): alert is Alert => alert !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}
