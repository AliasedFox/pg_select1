import type { AlertEvent } from "@pg_select1/shared";
import { BellIcon } from "lucide-react";
import { useState } from "react";

import { Loading } from "@/components/Loading";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLoaded } from "@/lib/loaded";
import { navigate } from "@/router";

import { fetchAlertEvents } from "./api";
import { Dot } from "./Dot";
import { EVENT_KINDS, formatTime, rowsLabel } from "./labels";

// How many of the latest events the menu shows; the activity page has the rest.
const SHOWN = 8;

/**
 * The bell at the right of the header, beside the account menu, opening the latest things the
 * alerts the signed-in user sees did, newest first, and a link to all of them on the activity
 * page. They're asked for each time it opens, so it shows what happened since.
 */
export function ActivityMenu() {
  // A new function each time it opens, so `useLoaded` asks again.
  const [load, setLoad] = useState<(() => Promise<AlertEvent[]>) | null>(null);
  const events = useLoaded(load);

  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (open) setLoad(() => () => fetchAlertEvents());
      }}
    >
      <DropdownMenuTrigger
        aria-label="Activity"
        className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:bg-accent data-[state=open]:text-foreground"
      >
        <BellIcon aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Activity</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {events.kind === "loading" && <Loading className="min-h-0 py-4" />}
        {events.kind === "failed" && (
          <p role="alert" className="animate-fade-in px-2 py-1.5 text-sm text-destructive">
            Couldn't load the activity: {events.message}
          </p>
        )}
        {events.kind === "loaded" && events.value.length === 0 && (
          <p className="animate-fade-in px-2 py-3 text-center text-sm text-muted-foreground">
            Nothing yet. Alerts show up here when they trigger.
          </p>
        )}
        {events.kind === "loaded" &&
          events.value.slice(0, SHOWN).map((event) => {
            const kind = EVENT_KINDS[event.kind];
            return (
              <DropdownMenuItem
                key={event.id}
                className="animate-fade-in items-start gap-2.5"
                onSelect={() => {
                  navigate("/activity");
                }}
              >
                <Dot className={`mt-1.5 ${kind.dot}`} />
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-medium">{event.alert.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {kind.label}
                    {event.rowCount !== null && ` · ${rowsLabel(event.rowCount, event.truncated)}`}
                    {event.error && ` · ${event.error}`}
                  </span>
                  <time dateTime={event.createdAt} className="text-xs text-muted-foreground">
                    {formatTime(event.createdAt)}
                  </time>
                </span>
              </DropdownMenuItem>
            );
          })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="justify-center text-sm"
          onSelect={() => {
            navigate("/activity");
          }}
        >
          All activity
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
