import type { Alert, Me, SavedQuery } from "@pg_select1/shared";
import { BellIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { type MouseEvent, useMemo, useState } from "react";

import { Loading } from "@/components/Loading";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { describeError } from "@/lib/api";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { ScopeBadge } from "@/queries/SavedQueryDialogs";
import { navigate } from "@/router";

import { AlertForm } from "./AlertDialogs";
import { createAlert, deleteAlert, fetchAlertsOn } from "./api";
import { Dot } from "./Dot";
import { CONDITION_LABELS, formatTime, intervalLabel, STATES } from "./labels";

/**
 * Shows the alerts that run a saved query, by name: `user`'s own private ones and everyone's
 * public ones, each with who sees it, how often it runs, when it triggers, how its last run went
 * and, when it isn't `user`'s, who made it. A new one is made on the query right there, in a form
 * the dialog grows to show, and joins the list, and one `user` can change is deleted there too,
 * once they've confirmed it in its place in the list; they're changed on the Alerts page, which it
 * links to.
 */
export function SavedQueryAlertsDialog({
  user,
  query,
  onOpenChange,
}: {
  user: Me;
  query: SavedQuery;
  onOpenChange: (open: boolean) => void;
}) {
  const load = useMemo(() => () => fetchAlertsOn(query.id), [query.id]);
  const loaded = useLoaded(load);
  // Those made here since it loaded, which fade in as they join the list.
  const [made, setMade] = useState<Alert[]>([]);
  const [adding, setAdding] = useState(false);
  // Those deleted here since it loaded.
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  // The one asked to be deleted, waiting to be confirmed or deleting, and why it couldn't be.
  const [deleting, setDeleting] = useState<{
    id: string;
    busy: boolean;
    error: string | null;
  } | null>(null);
  const alerts =
    loaded.kind === "loaded"
      ? [...loaded.value, ...made]
          .filter((a) => !deleted.has(a.id))
          .sort((a, b) => a.name.localeCompare(b.name))
      : undefined;

  async function confirmDelete(id: string) {
    setDeleting({ id, busy: true, error: null });
    try {
      await deleteAlert(id);
      setDeleted((current) => new Set(current).add(id));
      setDeleting(null);
    } catch (failure) {
      setDeleting({ id, busy: false, error: describeError(failure) });
    }
  }
  const fresh = new Set(made.map((a) => a.id));

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Alerts on {query.name}</DialogTitle>
          <DialogDescription>
            The alerts that run this query: your private ones and those shared with everyone. Change
            them on the{" "}
            <a
              href="/alerts"
              className="underline underline-offset-4 hover:text-foreground"
              onClick={(event: MouseEvent) => {
                event.preventDefault();
                onOpenChange(false);
                navigate("/alerts");
              }}
            >
              Alerts page
            </a>
            .
          </DialogDescription>
        </DialogHeader>
        {loaded.kind === "loading" && <Loading />}
        {loaded.kind === "failed" && (
          <p role="alert" className="animate-fade-in text-sm text-destructive">
            Couldn't load its alerts: {loaded.message}
          </p>
        )}
        {alerts?.length === 0 && !adding && (
          <p className="animate-fade-in text-sm text-muted-foreground">
            No alerts run this query yet.
          </p>
        )}
        {alerts && alerts.length > 0 && (
          <ul
            aria-label="Alerts"
            className={cn(
              "-mx-1 grid gap-1 overflow-y-auto px-1",
              adding ? "max-h-[30vh]" : "max-h-[60vh]",
              made.length === 0 && "animate-fade-in",
            )}
          >
            {alerts.map((alert) => {
              const state = STATES[alert.state ?? "pending"];
              const asked = deleting?.id === alert.id ? deleting : null;
              return (
                <li
                  key={alert.id}
                  className={cn(
                    "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-b py-3 last:border-b-0",
                    fresh.has(alert.id) && "animate-fade-in",
                  )}
                >
                  <BellIcon aria-hidden className="mt-0.5 size-4 text-muted-foreground" />
                  <div className="grid min-w-0 gap-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      <span className="font-medium break-words">{alert.name}</span>
                      <ScopeBadge scope={alert.scope} />
                      <span className="ml-auto flex items-center gap-2">
                        <Dot className={state.dot} />
                        {state.label}
                      </span>
                      {alert.canEdit && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${alert.name}`}
                          title="Delete"
                          disabled={asked !== null}
                          className="-my-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => {
                            setDeleting({ id: alert.id, busy: false, error: null });
                          }}
                        >
                          <Trash2Icon aria-hidden />
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {intervalLabel(alert.intervalMinutes)}, when it{" "}
                      {CONDITION_LABELS[alert.triggerWhen].toLowerCase()}
                      {alert.lastRunAt && (
                        <>
                          {" "}
                          · Checked{" "}
                          <time dateTime={alert.lastRunAt}>{formatTime(alert.lastRunAt)}</time>
                        </>
                      )}
                      {alert.owner?.id !== user.id && (
                        <> · By {alert.owner?.name ?? "a deleted user"}</>
                      )}
                    </p>
                    {alert.state === "error" && alert.lastError && (
                      <p className="line-clamp-2 text-xs text-destructive" title={alert.lastError}>
                        {alert.lastError}
                      </p>
                    )}
                    {asked && (
                      <fieldset
                        aria-label={`Delete ${alert.name}`}
                        className="mt-1 flex animate-fade-in flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"
                      >
                        <span className="mr-auto">
                          Delete it?{" "}
                          <span className="text-muted-foreground">
                            {alert.scope === "public"
                              ? "It's gone for everyone, with its activity."
                              : "Its activity goes with it."}
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={asked.busy}
                          onClick={() => {
                            setDeleting(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={asked.busy}
                          onClick={() => void confirmDelete(alert.id)}
                        >
                          {asked.busy ? "Deleting…" : "Delete"}
                        </Button>
                        {asked.error && (
                          <p
                            role="alert"
                            className="w-full animate-fade-in text-xs text-destructive"
                          >
                            Couldn't delete it: {asked.error}
                          </p>
                        )}
                      </fieldset>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {adding ? (
          <section aria-label="New alert" className="grid animate-fade-in gap-3 border-t pt-4">
            <h3 className="text-sm font-medium">New alert</h3>
            <AlertForm
              initial={{
                name: query.name,
                scope: "private",
                savedQueryId: query.id,
                intervalMinutes: 15,
                triggerWhen: "rows",
              }}
              query={query}
              canShare={user.role !== "viewer"}
              showScope
              label="New alert"
              submitLabel="Create"
              onSubmit={async (fields) => {
                const created = await createAlert(fields);
                setMade((current) => [...current, created]);
                setAdding(false);
              }}
              onCancel={() => {
                setAdding(false);
              }}
            />
          </section>
        ) : (
          loaded.kind === "loaded" && (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setAdding(true);
                }}
              >
                <PlusIcon aria-hidden />
                New alert
              </Button>
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
