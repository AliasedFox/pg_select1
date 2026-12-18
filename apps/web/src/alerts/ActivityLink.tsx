import { BellIcon } from "lucide-react";
import type { MouseEvent } from "react";

import { cn } from "@/lib/utils";
import { navigate } from "@/router";

/**
 * The bell at the right of the header, beside the account menu, which goes to the activity page,
 * with what the alerts the signed-in user sees did. It's marked while that page is open,
 * `current`.
 */
export function ActivityLink({ current }: { current: boolean }) {
  return (
    <a
      href="/activity"
      aria-label="Activity"
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        current && "bg-accent text-foreground",
      )}
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        navigate("/activity");
      }}
    >
      <BellIcon aria-hidden="true" className="size-4" />
    </a>
  );
}
