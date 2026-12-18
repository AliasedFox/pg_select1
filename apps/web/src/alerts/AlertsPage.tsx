import type { Alert, AlertState, Me, QueryScope, SavedQuery } from "@pg_select1/shared";
import { BellIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
import { type MouseEvent, useState } from "react";

import { IconButton } from "@/components/IconButton";
import { Loading } from "@/components/Loading";
import { ScopeSection } from "@/components/ScopeSection";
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
import { type Loaded, useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { explorePathOf, fetchSavedQueries } from "@/queries/api";
import { navigate } from "@/router";

import { DeleteAlertDialog, EditAlertDialog, NewAlertDialog } from "./AlertDialogs";
import { fetchAlerts } from "./api";
import { Dot } from "./Dot";
import { CONDITION_LABELS, formatTime, intervalLabel } from "./labels";

// The one dialog open at a time.
type Open =
  | { kind: "none" }
  | { kind: "new" }
  | { kind: "edit"; alert: Alert }
  | { kind: "delete"; alert: Alert };

// What an alert's state says, and the color of its dot: red for what needs looking at, green
// for what's fine, grey for an alert not run yet.
const states: Record<AlertState | "pending", { label: string; dot: string }> = {
  triggered: { label: "Triggered", dot: "bg-destructive" },
  ok: { label: "OK", dot: "bg-success" },
  error: { label: "Failed", dot: "bg-destructive" },
  pending: { label: "Not run yet", dot: "bg-muted-foreground/40" },
};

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

// One scope's alerts, as a table. Its columns are fixed widths, so the private and public tables
// line up one above the other.
function AlertsTable({
  alerts,
  queries,
  fresh,
  onEdit,
  onDelete,
}: {
  alerts: Alert[];
  queries: Map<string, SavedQuery>;
  fresh: ReadonlySet<string>;
  onEdit: (alert: Alert) => void;
  onDelete: (alert: Alert) => void;
}) {
  return (
    <Table className="min-w-xl table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="w-56">Runs</TableHead>
          <TableHead className="w-48">Status</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {alerts.map((alert) => {
          const state = states[alert.state ?? "pending"];
          return (
            <TableRow key={alert.id} className={cn(fresh.has(alert.id) && "animate-fade-in")}>
              <TableCell className="break-words whitespace-normal">
                <div className="flex items-start gap-1.5">
                  <BellIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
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
 * its last run went. Alerts are made, changed and deleted here, by those who can change them.
 * What they did is on the activity page, from the bell in the header.
 */
export function AlertsPage({ user }: { user: Me }) {
  const loaded = useLoaded(fetchAlerts);
  const queries = useLoaded(fetchSavedQueries);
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
  const closeDialog = (nextOpen: boolean) => {
    if (!nextOpen) setOpen({ kind: "none" });
  };
  const table = (scope: QueryScope) => (
    <AlertsTable
      alerts={alerts?.filter((a) => a.scope === scope) ?? []}
      queries={byId}
      fresh={fresh}
      onEdit={(alert) => {
        setOpen({ kind: "edit", alert });
      }}
      onDelete={(alert) => {
        setOpen({ kind: "delete", alert });
      }}
    />
  );
  const count = (scope: QueryScope) => alerts?.filter((a) => a.scope === scope).length ?? 0;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Alerts</h1>
          <p className="text-sm text-muted-foreground">
            Saved queries run on a schedule, read-only, that trigger when they return rows, or none.
            Yours first, then those shared with everyone.
          </p>
        </div>
        <IconButton
          label="New alert"
          icon={<PlusIcon />}
          onClick={() => {
            setOpen({ kind: "new" });
          }}
        />
      </div>

      {loaded.kind === "failed" ? (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load alerts: {loaded.message}
        </p>
      ) : (
        !alerts && <Loading />
      )}
      {alerts?.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No alerts yet. Make one to hear when a saved query finds something, or stops finding it.
        </div>
      )}
      {alerts && alerts.length > 0 && (
        <>
          <ScopeSection
            scope="private"
            count={count("private")}
            empty="None yet. Alerts you make are yours alone until you share them."
          >
            {table("private")}
          </ScopeSection>
          <ScopeSection
            scope="public"
            count={count("public")}
            empty="None yet. Alerts shared with everyone show here."
          >
            {table("public")}
          </ScopeSection>
        </>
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
