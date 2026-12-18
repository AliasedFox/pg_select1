import type {
  AlertCondition,
  AlertEventKind,
  AlertState,
  QueryResult,
  QueryScope,
} from "@pg_select1/shared";
import { and, eq, isNull, or, sql } from "drizzle-orm";

import type { SessionUser } from "../../auth";
import { db } from "../../db";
import type { Job } from "../../job";
import { cronEvery } from "../../jobs";
import { alertEvents, alerts } from "../../schema";
import { runSavedQuery } from "../query/service";

// An alert's row, as the check reads it.
type AlertRow = typeof alerts.$inferSelect;

// Whom a public alert's query runs as: anyone signed in, a viewer who owns nothing, so it reads
// only what everyone who sees the alert could, and its errors say only what they'd be told.
const EVERYONE: SessionUser = {
  id: "",
  email: "",
  name: "Everyone",
  role: "viewer",
  theme: "system",
};

// Whom an alert's query runs as: its owner, for a private one, as they are now; everyone, for a
// public one. `null` for a private one whose owner is gone, which deleting them deletes too.
async function runnerOf(row: { scope: QueryScope; ownerId: string | null }) {
  if (row.scope === "public") return EVERYONE;
  if (!row.ownerId) return null;
  const owner = await db.query.users.findFirst({
    columns: { id: true, email: true, name: true, role: true, theme: true },
    where: { id: row.ownerId },
  });
  return owner ?? null;
}

// How a run went: its new state, and the event to keep when it changed state.
interface Outcome {
  state: AlertState;
  error: string | null;
  event: { kind: AlertEventKind; rowCount: number | null; truncated: boolean } | null;
}

function outcomeOf(
  previous: AlertState | null,
  triggerWhen: AlertCondition,
  result: QueryResult,
): Outcome {
  const rowCount = result.rows.length;
  const triggered = triggerWhen === "rows" ? rowCount > 0 : rowCount === 0;
  const state = triggered ? "triggered" : "ok";
  const kind = triggered ? "triggered" : "resolved";
  // Resolved only after it had triggered; an alert fine from the start, or again after an
  // error, has nothing to say.
  const changed = triggered ? previous !== "triggered" : previous === "triggered";
  return {
    state,
    error: null,
    event: changed ? { kind, rowCount, truncated: result.truncated } : null,
  };
}

function failureOf(previous: AlertState | null, error: string): Outcome {
  return {
    state: "error",
    error,
    event: previous === "error" ? null : { kind: "error", rowCount: null, truncated: false },
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "The query failed";
}

// Runs one alert's query and keeps how it went, with an event when its state changed, all at
// once, as of `now`. Its query runs as `runSavedQuery` runs it, read-only, with its timeout and
// row cap, as its owner for a private alert and as any viewer for a public one, so what it reads
// and its errors are no more than everyone who sees it could. Nothing is kept when the alert was
// changed, deleted or run by another check while its query ran.
async function runAlert(row: AlertRow, now: Date): Promise<void> {
  const runner = await runnerOf(row);
  let outcome: Outcome;
  try {
    if (!runner) throw new Error("This alert's owner is gone");
    const result = await runSavedQuery(row.savedQueryId, runner);
    outcome = outcomeOf(row.state, row.triggerWhen, result);
  } catch (error) {
    outcome = failureOf(row.state, messageOf(error));
  }

  await db.transaction(async (tx) => {
    const [kept] = await tx
      .update(alerts)
      // `updatedAt` is kept as it is: it's when someone last changed the alert.
      .set({
        state: outcome.state,
        lastRunAt: now,
        lastError: outcome.error,
        updatedAt: row.updatedAt,
      })
      .where(
        and(
          eq(alerts.id, row.id),
          eq(alerts.updatedAt, row.updatedAt),
          row.lastRunAt ? eq(alerts.lastRunAt, row.lastRunAt) : isNull(alerts.lastRunAt),
        ),
      )
      .returning({ id: alerts.id });
    if (!kept || !outcome.event) return;
    await tx.insert(alertEvents).values({
      alertId: row.id,
      ...outcome.event,
      error: outcome.error,
    });
  });
}

/**
 * Runs every alert that's due, one after another: those never run, and those whose interval has
 * passed since their last run, give or take a minute, as checks run every 5 minutes and pg-boss
 * may start one a little late. Each is kept as having run at the time the check started, so it's
 * due again on the check its interval later, however long the ones before it took.
 */
export async function checkAlerts(): Promise<void> {
  const now = new Date();
  const due = await db
    .select()
    .from(alerts)
    .where(
      or(
        isNull(alerts.lastRunAt),
        sql`${alerts.lastRunAt} <= ${now.toISOString()}::timestamptz - make_interval(mins => ${alerts.intervalMinutes} - 1)`,
      ),
    )
    .orderBy(sql`${alerts.lastRunAt} ASC NULLS FIRST`);
  for (const row of due) {
    try {
      await runAlert(row, now);
    } catch (error) {
      // Keeping it failed, as when pg_select1's database went away; it's still due next time.
      console.error(`Alert ${row.id} couldn't be checked:`, error);
    }
  }
}

/**
 * Runs the alerts that are due every 5 minutes, one check at a time: a check that runs long has
 * the next one wait, and drops any after it, which would only find the same alerts due.
 */
export const checkAlertsJob: Job = {
  name: "alert-check",
  schedule: cronEvery(5),
  queue: { policy: "stately" },
  handler: checkAlerts,
};
