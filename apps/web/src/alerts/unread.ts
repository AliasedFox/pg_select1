import { useEffect, useState } from "react";

import { fetchUnreadActivity, sendActivitySeen } from "./api";

/** How often the bell asks again how much activity is new, while the tab is in sight. */
export const UNREAD_POLL_MS = 60_000;

// The bells counting what's new, to tell them what marking it seen left.
const listeners = new Set<(count: number) => void>();

/**
 * Tells the API the signed-in user has seen the events made up to `at`, the newest the activity
 * page showed, and the bell how many are still new.
 */
export async function markActivitySeen(at: string): Promise<void> {
  const { count } = await sendActivitySeen(at);
  for (const listener of listeners) listener(count);
}

/**
 * Answers how many events of the alerts the signed-in user sees are new since they last looked
 * at the activity page, `null` until known. Unless `paused`, as while that page is open, it asks
 * at once, again every {@link UNREAD_POLL_MS} while the tab is in sight, and as soon as it comes
 * back into sight. A count it can't get keeps the last one.
 */
export function useUnreadActivity(paused: boolean): number | null {
  const [count, setCount] = useState<number | null>(null);

  // What marking events seen leaves counts even while paused.
  useEffect(() => {
    listeners.add(setCount);
    return () => {
      listeners.delete(setCount);
    };
  }, []);

  useEffect(() => {
    if (paused) return undefined;
    let cancelled = false;
    const load = () => {
      fetchUnreadActivity().then(
        (unread) => {
          if (!cancelled) setCount(unread.count);
        },
        () => {
          // The next try will do; the bell isn't worth an error.
        },
      );
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, UNREAD_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [paused]);

  return count;
}
