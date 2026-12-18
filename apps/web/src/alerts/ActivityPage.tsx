import { type MouseEvent } from "react";

import { Loading } from "@/components/Loading";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { explorePath } from "@/queries/api";
import { navigate } from "@/router";

import { fetchAlertEvents } from "./api";
import { Dot } from "./Dot";
import { EVENT_KINDS, formatTime, rowsLabel } from "./labels";

/**
 * Lists what the alerts the signed-in user sees did, newest first, up to the latest 200, each
 * with whether its alert is private or public: each time one triggered, with how many rows its query returned, resolved, or its query started
 * failing, with the error. Clicking one opens its alert's saved query in the explorer, when the
 * user sees it. Opened from the bell in the header.
 */
export function ActivityPage() {
  const events = useLoaded(fetchAlertEvents);

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-lg font-semibold">Activity</h1>
        <p className="text-sm text-muted-foreground">
          Each time an alert triggered, resolved or failed, newest first.
        </p>
      </div>
      {events.kind === "failed" && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load the activity: {events.message}
        </p>
      )}
      {events.kind === "loading" && <Loading />}
      {events.kind === "loaded" && events.value.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nothing yet. Alerts show up here when they trigger.
        </div>
      )}
      {events.kind === "loaded" && events.value.length > 0 && (
        <div className="rounded-lg border">
          <Table className="min-w-xl table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-48">When</TableHead>
                <TableHead>Alert</TableHead>
                <TableHead className="w-28">Visibility</TableHead>
                <TableHead>What happened</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.value.map((event) => {
                const kind = EVENT_KINDS[event.kind];
                const href = event.savedQuery && explorePath(undefined, event.savedQuery.id);
                return (
                  <TableRow
                    key={event.id}
                    className={cn(href && "cursor-pointer")}
                    onClick={() => {
                      if (href) navigate(href);
                    }}
                  >
                    <TableCell className="text-muted-foreground">
                      <time dateTime={event.createdAt}>{formatTime(event.createdAt)}</time>
                    </TableCell>
                    <TableCell className="break-words whitespace-normal">
                      {/* A link, for the keyboard; the whole row takes a click too. */}
                      {href ? (
                        <a
                          href={href}
                          className="font-medium underline-offset-4 hover:underline"
                          onClick={(click: MouseEvent) => {
                            // The row would go there too.
                            click.stopPropagation();
                            click.preventDefault();
                            navigate(href);
                          }}
                        >
                          {event.alert.name}
                        </a>
                      ) : (
                        <p className="font-medium">{event.alert.name}</p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {event.savedQuery ? (
                          event.savedQuery.name
                        ) : (
                          <span className="italic">A query you can't see</span>
                        )}
                      </p>
                    </TableCell>
                    <TableCell>
                      {/* With the dot the alerts page's headings have for each. */}
                      <p className="flex items-center gap-2 text-muted-foreground">
                        <Dot
                          className={
                            event.alert.scope === "public" ? "bg-highlight" : "bg-muted-foreground"
                          }
                        />
                        {event.alert.scope === "public" ? "Public" : "Private"}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <p className="flex items-center gap-2">
                        <Dot className={kind.dot} />
                        {kind.label}
                        {event.rowCount !== null && (
                          <span className="text-muted-foreground">
                            · {rowsLabel(event.rowCount, event.truncated)}
                          </span>
                        )}
                      </p>
                      {event.error && (
                        <p className="line-clamp-2 text-xs text-destructive" title={event.error}>
                          {event.error}
                        </p>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
