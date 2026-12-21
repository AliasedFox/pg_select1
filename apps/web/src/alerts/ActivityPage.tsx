import type { AlertEvent, AlertEventList } from "@pg_select1/shared";
import { type MouseEvent, useEffect, useState } from "react";

import { Loading } from "@/components/Loading";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { describeError } from "@/lib/api";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { explorePath } from "@/queries/api";
import { navigate } from "@/router";

import { fetchAlertEvents, fetchUnreadActivity } from "./api";
import { Dot } from "./Dot";
import { EVENT_KINDS, formatTime, rowsLabel } from "./labels";
import { markActivitySeen } from "./unread";

// The first page of events, and when the newest the user had seen before was made, to draw the
// line under what's new by: `null` when that's not known, and then there's no line.
async function loadFirst(): Promise<{ page: AlertEventList; seenAt: number | null }> {
  const [page, unread] = await Promise.all([
    fetchAlertEvents(),
    fetchUnreadActivity().catch(() => null),
  ]);
  return { page, seenAt: unread ? Date.parse(unread.seenAt) : null };
}

// Whether an event was made since the user last looked.
function isNew(event: AlertEvent | undefined, seenAt: number | null): boolean {
  return event !== undefined && seenAt !== null && Date.parse(event.createdAt) > seenAt;
}

/**
 * Lists what the alerts the signed-in user sees did, newest first, each with whether its alert
 * is private or public: each time one triggered, with how many rows its query returned, resolved,
 * or its query started failing, with the error. It loads the latest 200, then 100 more each time
 * it's scrolled near its end, until there are none left. Clicking one opens its alert's saved
 * query in the explorer, when the user sees it. Opened from the bell in the header.
 *
 * A red line runs under the events made since the user last looked, which it then counts as
 * seen, so the bell's count goes; the line stays until the page is left.
 */
export function ActivityPage() {
  const first = useLoaded(loadFirst);
  // The pages loaded after the first, as the list was scrolled to its end.
  const [later, setLater] = useState<AlertEventList[]>([]);
  const [more, setMore] = useState<
    { kind: "idle" } | { kind: "loading" } | { kind: "failed"; message: string }
  >({ kind: "idle" });
  // What's at the end of the list, to see it come near.
  const [end, setEnd] = useState<HTMLDivElement | null>(null);

  const pages = first.kind === "loaded" ? [first.value.page, ...later] : [];
  const seenAt = first.kind === "loaded" ? first.value.seenAt : null;
  const newest = pages[0]?.events[0];
  const events = pages.flatMap((page) => page.events);
  const firstCount = pages[0]?.events.length ?? 0;
  const next = pages.at(-1)?.next ?? null;
  const idle = more.kind === "idle";

  // Loads the next page once the end of the list comes near, and the one after as soon as that's
  // in, if the end is still near, as on a tall screen.
  useEffect(() => {
    if (!end || !next || !idle) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setMore({ kind: "loading" });
        fetchAlertEvents(next).then(
          (page) => {
            setLater((loaded) => [...loaded, page]);
            setMore({ kind: "idle" });
          },
          (error: unknown) => {
            setMore({ kind: "failed", message: describeError(error) });
          },
        );
      },
      { rootMargin: "400px" },
    );
    observer.observe(end);
    return () => {
      observer.disconnect();
    };
  }, [end, next, idle]);

  // Once there's something new on screen, it's been seen.
  const newestUnseen = isNew(newest, seenAt) ? newest?.createdAt : undefined;
  useEffect(() => {
    if (!newestUnseen) return;
    markActivitySeen(newestUnseen).catch(() => {
      // The bell keeps counting them, and they're new again next time.
    });
  }, [newestUnseen]);

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-lg font-semibold">Activity</h1>
        <p className="text-sm text-muted-foreground">
          Each time an alert triggered, resolved or failed, newest first.
        </p>
      </div>
      {first.kind === "failed" && (
        <p role="alert" className="animate-fade-in text-sm text-destructive">
          Couldn't load the activity: {first.message}
        </p>
      )}
      {first.kind === "loading" && <Loading />}
      {first.kind === "loaded" && events.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nothing yet. Alerts show up here when they trigger.
        </div>
      )}
      {events.length > 0 && (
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
              {events.map((event, index) => {
                const kind = EVENT_KINDS[event.kind];
                const href = event.savedQuery && explorePath(undefined, event.savedQuery.id);
                // The last of the new events, with the line under it, once the next is loaded.
                const lastNew =
                  isNew(event, seenAt) &&
                  index + 1 < events.length &&
                  !isNew(events[index + 1], seenAt);
                return (
                  <TableRow
                    key={event.id}
                    // Those that come in as the list is scrolled fade in; the first are the page's.
                    className={cn(
                      index >= firstCount && "animate-fade-in",
                      href && "cursor-pointer",
                      lastNew && "border-b-2 border-b-destructive",
                    )}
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
                    <TableCell className={cn("whitespace-normal", lastNew && "relative")}>
                      {lastNew && (
                        // On the line, at its end, saying what's above it.
                        <span className="absolute right-3 -bottom-2 z-10 bg-background px-1 text-xs leading-4 font-medium text-destructive">
                          New
                        </span>
                      )}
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
          <div ref={setEnd} />
        </div>
      )}
      {more.kind === "loading" && (
        <div className="flex animate-fade-in justify-center">
          <Spinner className="size-5 text-muted-foreground" />
        </div>
      )}
      {more.kind === "failed" && (
        <div className="flex animate-fade-in flex-wrap items-center justify-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            Couldn't load more of the activity: {more.message}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMore({ kind: "idle" });
            }}
          >
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
