import { UNREAD_ACTIVITY_LIMIT } from "@pg_select1/shared";
import { BellIcon } from "lucide-react";
import type { MouseEvent } from "react";

import { cn } from "@/lib/utils";
import { navigate } from "@/router";

import { useUnreadActivity } from "./unread";

/**
 * The bell at the right of the header, beside the account menu, which goes to the activity page,
 * with what the alerts the signed-in user sees did. It counts what's new there since they last
 * looked, "99+" past 99. While that page is open, `current`, it's marked, without the count, which
 * it asks for again once the page is left.
 */
export function ActivityLink({ current }: { current: boolean }) {
  const count = useUnreadActivity(current);
  const shown = !current && count ? count : 0;
  const label = shown >= UNREAD_ACTIVITY_LIMIT ? `${UNREAD_ACTIVITY_LIMIT - 1}+` : String(shown);
  return (
    <a
      href="/activity"
      aria-label={shown ? `Activity, ${label} new` : "Activity"}
      aria-current={current ? "page" : undefined}
      className={cn(
        "relative flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        current && "bg-accent text-foreground",
      )}
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        navigate("/activity");
      }}
    >
      <BellIcon aria-hidden="true" className="size-4" />
      {shown > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 left-[calc(50%+2px)] flex h-4 min-w-4 animate-fade-in items-center justify-center rounded-full bg-highlight px-1 text-[10px] leading-none font-semibold text-highlight-foreground tabular-nums ring-2 ring-background"
        >
          {label}
        </span>
      )}
    </a>
  );
}
