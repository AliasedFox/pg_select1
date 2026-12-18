import {
  ALERT_INTERVAL_MINUTES,
  type AlertCondition,
  type AlertEventKind,
  type AlertIntervalMinutes,
  type AlertState,
} from "@pg_select1/shared";

/** How often an alert runs, in words, by its minutes. */
export const INTERVAL_LABELS: Record<AlertIntervalMinutes, string> = {
  5: "Every 5 minutes",
  15: "Every 15 minutes",
  30: "Every 30 minutes",
  60: "Every hour",
  240: "Every 4 hours",
  1440: "Every day",
};

/** When an alert triggers, in words. */
export const CONDITION_LABELS: Record<AlertCondition, string> = {
  rows: "Returns rows",
  empty: "Returns no rows",
};

/** How often an alert runs, in words, or its minutes for one the labels don't have. */
export function intervalLabel(minutes: number): string {
  const known = ALERT_INTERVAL_MINUTES.find((m) => m === minutes);
  return known ? INTERVAL_LABELS[known] : `Every ${minutes} minutes`;
}

/**
 * What an alert's state says, and the color of its dot: red for what needs looking at, green for
 * what's fine, grey for an alert not run yet.
 */
export const STATES: Record<AlertState | "pending", { label: string; dot: string }> = {
  triggered: { label: "Triggered", dot: "bg-destructive" },
  ok: { label: "OK", dot: "bg-success" },
  error: { label: "Failed", dot: "bg-destructive" },
  pending: { label: "Not run yet", dot: "bg-muted-foreground/40" },
};

/**
 * What an alert's event says happened, and the color of its dot: red for triggered or failed,
 * green for resolved.
 */
export const EVENT_KINDS: Record<AlertEventKind, { label: string; dot: string }> = {
  triggered: { label: "Triggered", dot: "bg-destructive" },
  resolved: { label: "Resolved", dot: "bg-success" },
  error: { label: "Failed", dot: "bg-destructive" },
};

/** A time an alert ran or did something, as a date and time in the browser's locale. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** How many rows an alert's query answered, past the row cap the cap and more. */
export function rowsLabel(count: number, truncated: boolean): string {
  if (truncated) return `${count}+ rows`;
  return count === 1 ? "1 row" : `${count} rows`;
}
