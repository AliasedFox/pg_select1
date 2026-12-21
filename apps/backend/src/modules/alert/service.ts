import {
  type Alert,
  ALERT_EVENT_LIMIT,
  type AlertCondition,
  type AlertEvent,
  type AlertEventList,
  type AlertState,
  type createAlertRequest,
  type QueryScope,
  UNREAD_ACTIVITY_LIMIT,
  type UnreadActivity,
  type updateAlertRequest,
} from "@pg_select1/shared";
import { and, eq, gt, or, sql } from "drizzle-orm";
import { z } from "zod";

import type { SessionUser } from "../../auth";
import { db, insertedRow } from "../../db";
import { HttpError } from "../../endpoint";
import { alertEvents, alerts, users } from "../../schema";
import { folderFor } from "../folder/service";
import { findVisibleSavedQueries, getSavedQuery } from "../query/service";

interface AlertRow {
  id: string;
  name: string;
  scope: QueryScope;
  savedQueryId: string;
  intervalMinutes: number;
  triggerWhen: AlertCondition;
  state: AlertState | null;
  lastRunAt: Date | null;
  lastError: string | null;
  folderId: string | null;
  ownerId: string | null;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; name: string } | null;
}

// What an alert's row comes with: who owns it.
const withOwner = { owner: { columns: { id: true, name: true } } } as const;

// As for a saved query: a private alert is its owner's alone, a public one everyone's.
function canSee(row: AlertRow, user: SessionUser): boolean {
  return row.scope === "public" || row.ownerId === user.id;
}

// Its owner can change an alert; editors and admins can change any public one too.
function canEdit(row: AlertRow, user: SessionUser): boolean {
  return row.ownerId === user.id || (row.scope === "public" && user.role !== "viewer");
}

function ensureCanShare(scope: QueryScope, user: SessionUser): void {
  if (scope === "public" && user.role === "viewer") {
    throw new HttpError(403, "Only editors and admins can share an alert with everyone");
  }
}

// Checks that `user` sees the query an alert of `scope` runs, and that a public alert's is
// public, so everyone who sees the alert sees its query too.
async function ensureCanRun(savedQueryId: string, scope: QueryScope, user: SessionUser) {
  const query = await getSavedQuery(savedQueryId, user);
  if (scope === "public" && query.scope !== "public") {
    throw new HttpError(400, "A public alert runs only a public query");
  }
}

async function toAlerts(rows: readonly AlertRow[], user: SessionUser): Promise<Alert[]> {
  const queries = await findVisibleSavedQueries(
    rows.map((row) => row.savedQueryId),
    user,
  );
  return rows.map((row) => {
    const query = queries.get(row.savedQueryId);
    return {
      id: row.id,
      name: row.name,
      scope: row.scope,
      savedQueryId: row.savedQueryId,
      savedQuery: query ? { id: query.id, name: query.name } : null,
      intervalMinutes: row.intervalMinutes,
      triggerWhen: row.triggerWhen,
      state: row.state,
      lastRunAt: row.lastRunAt?.toISOString() ?? null,
      lastError: row.lastError,
      folderId: row.folderId,
      owner: row.owner,
      canEdit: canEdit(row, user),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

async function findVisible(id: string, user: SessionUser): Promise<AlertRow> {
  const row = await db.query.alerts.findFirst({ where: { id }, with: withOwner });
  // Someone else's private alert is as good as missing.
  if (!row || !canSee(row, user)) throw new HttpError(404, "There's no such alert");
  return row;
}

async function answer(id: string, user: SessionUser): Promise<Alert> {
  const [alert] = await toAlerts([await findVisible(id, user)], user);
  if (!alert) throw new HttpError(404, "There's no such alert");
  return alert;
}

/**
 * Answers the alerts `user` sees, by name: every public one, and their private ones. With
 * `savedQueryId`, only those that run that saved query.
 */
export async function listAlerts(user: SessionUser, savedQueryId?: string): Promise<Alert[]> {
  const rows = await db.query.alerts.findMany({
    where: {
      OR: [{ scope: "public" }, { ownerId: user.id }],
      ...(savedQueryId ? { savedQueryId } : {}),
    },
    orderBy: { name: "asc" },
    with: withOwner,
  });
  return toAlerts(rows, user);
}

/**
 * Answers one alert `user` sees.
 *
 * @throws {HttpError} a 404 when there's no such alert, or it's someone else's private one.
 */
export async function getAlert(id: string, user: SessionUser): Promise<Alert> {
  return answer(id, user);
}

/**
 * Makes an alert for `user` on a saved query they see. It first runs on the next check, within
 * 5 minutes.
 *
 * @throws {HttpError} a 403 when a viewer shares it with everyone, a 404 when `user` doesn't see
 *   the query, a 400 when a public alert's query is private, and as {@link folderFor} does for
 *   its folder.
 */
export async function createAlert(
  input: z.output<typeof createAlertRequest>,
  user: SessionUser,
): Promise<Alert> {
  ensureCanShare(input.scope, user);
  await ensureCanRun(input.savedQueryId, input.scope, user);
  const folderId = await folderFor(
    { kind: "alert", scope: input.scope, scopeChanged: false, current: null },
    input.folderId,
    user,
  );
  const row = await db
    .insert(alerts)
    .values({
      name: input.name,
      scope: input.scope,
      savedQueryId: input.savedQueryId,
      intervalMinutes: input.intervalMinutes,
      triggerWhen: input.triggerWhen,
      folderId,
      ownerId: user.id,
    })
    .returning({ id: alerts.id })
    .then(insertedRow);
  return answer(row.id, user);
}

/**
 * Changes an alert: its name, who sees it, its query, how often it runs, when it triggers or the
 * folder it's in. Changing its query or condition starts it again, as one not yet run, so it
 * triggers on its next run if it should, and runs on the next check. Changing who sees it takes
 * it out of its folder, unless it's moved into one of its new scope at the same time.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it or its new query, a 403 when they can't
 *   change it, when someone other than its owner changes who sees it, and when a viewer shares
 *   it with everyone, a 400 when a public alert would run a private query, and as
 *   {@link folderFor} does for its folder.
 */
export async function updateAlert(
  id: string,
  changes: z.output<typeof updateAlertRequest>,
  user: SessionUser,
): Promise<Alert> {
  const row = await findVisible(id, user);
  if (!canEdit(row, user)) {
    throw new HttpError(403, "Only its owner, or an editor or admin, can change this alert");
  }
  const scope = changes.scope ?? row.scope;
  if (scope !== row.scope) {
    // Making it private would hide it in someone else's list, and only they could undo that.
    if (row.ownerId !== user.id) {
      throw new HttpError(403, "Only the user who made this alert can change who sees it");
    }
    ensureCanShare(scope, user);
  }
  const savedQueryId = changes.savedQueryId ?? row.savedQueryId;
  if (savedQueryId !== row.savedQueryId || scope !== row.scope) {
    await ensureCanRun(savedQueryId, scope, user);
  }
  const folderId = await folderFor(
    { kind: "alert", scope, scopeChanged: scope !== row.scope, current: row.folderId },
    changes.folderId,
    user,
  );
  const triggerWhen = changes.triggerWhen ?? row.triggerWhen;
  const restart = savedQueryId !== row.savedQueryId || triggerWhen !== row.triggerWhen;

  await db
    .update(alerts)
    .set({
      name: changes.name ?? row.name,
      scope,
      savedQueryId,
      intervalMinutes: changes.intervalMinutes ?? row.intervalMinutes,
      triggerWhen,
      folderId,
      ...(restart ? { state: null, lastRunAt: null, lastError: null } : {}),
    })
    .where(eq(alerts.id, id));
  return answer(id, user);
}

/**
 * Deletes an alert, and its events with it.
 *
 * @throws {HttpError} a 404 when `user` doesn't see it, and a 403 when they can't change it.
 */
export async function deleteAlert(id: string, user: SessionUser): Promise<void> {
  const row = await findVisible(id, user);
  if (!canEdit(row, user)) {
    throw new HttpError(403, "Only its owner, or an editor or admin, can delete this alert");
  }
  await db.delete(alerts).where(eq(alerts.id, id));
}

// Which alerts' events `user` sees: those of the alerts they see.
function visibleTo(user: SessionUser) {
  return or(eq(alerts.scope, "public"), eq(alerts.ownerId, user.id));
}

const notACursor = "That's not where any events start";

/**
 * Where a page of alert events starts, as `next` and `before` carry it: just past the event made
 * at `at` with the id `id`, the last of the page before. Both, since events made in the same
 * millisecond share `at`.
 */
export const alertEventCursor = z
  .string()
  .transform((value) => value.split("_"))
  .pipe(
    z.tuple([z.iso.datetime({ message: notACursor }), z.uuid({ message: notACursor })], {
      message: notACursor,
    }),
  )
  .transform(([at, id]) => ({ at, id }));

/** What to list of alert events: one alert's only, those before a cursor, and how many. */
export interface AlertEventsWanted {
  alertId?: string;
  before?: z.output<typeof alertEventCursor>;
  /** Up to {@link ALERT_EVENT_LIMIT}, which it is unless said. */
  limit?: number;
}

/**
 * Answers the latest events of the alerts `user` sees, or of one of them, newest first, up to
 * {@link ALERT_EVENT_LIMIT}, after `before` when given, with where the next ones start.
 *
 * @throws {HttpError} a 404 when `alertId` names no alert `user` sees.
 */
export async function listAlertEvents(
  user: SessionUser,
  { alertId, before, limit = ALERT_EVENT_LIMIT }: AlertEventsWanted = {},
): Promise<AlertEventList> {
  if (alertId) await findVisible(alertId, user);
  const rows = await db
    .select({
      id: alertEvents.id,
      kind: alertEvents.kind,
      rowCount: alertEvents.rowCount,
      truncated: alertEvents.truncated,
      error: alertEvents.error,
      createdAt: alertEvents.createdAt,
      alertId: alerts.id,
      alertName: alerts.name,
      alertScope: alerts.scope,
      savedQueryId: alerts.savedQueryId,
    })
    .from(alertEvents)
    .innerJoin(alerts, eq(alerts.id, alertEvents.alertId))
    .where(
      and(
        visibleTo(user),
        alertId ? eq(alerts.id, alertId) : undefined,
        before
          ? sql`(${alertEvents.createdAt}, ${alertEvents.id}) < (${before.at}::timestamptz, ${before.id}::uuid)`
          : undefined,
      ),
    )
    // Ids are UUIDv7s, so they break a tie between events made together in their order.
    .orderBy(sql`${alertEvents.createdAt} DESC, ${alertEvents.id} DESC`)
    // One more than asked for, to tell whether there are more.
    .limit(Math.min(limit, ALERT_EVENT_LIMIT) + 1);
  const page = rows.slice(0, Math.min(limit, ALERT_EVENT_LIMIT));
  const last = rows.length > page.length ? page.at(-1) : undefined;
  const queries = await findVisibleSavedQueries(
    page.map((row) => row.savedQueryId),
    user,
  );
  const events = page.map((row): AlertEvent => {
    const query = queries.get(row.savedQueryId);
    return {
      id: row.id,
      alert: { id: row.alertId, name: row.alertName, scope: row.alertScope },
      savedQuery: query ? { id: query.id, name: query.name } : null,
      kind: row.kind,
      rowCount: row.rowCount,
      truncated: row.truncated,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
    };
  });
  return { events, next: last ? `${last.createdAt.toISOString()}_${last.id}` : null };
}

/**
 * Answers when the newest event `user` has seen on the activity page was made, and how many
 * events of the alerts they see were made since, up to {@link UNREAD_ACTIVITY_LIMIT}: the bell's
 * count.
 */
export async function getUnreadActivity(user: SessionUser): Promise<UnreadActivity> {
  const row = await db.query.users.findFirst({
    columns: { activitySeenAt: true, createdAt: true },
    where: { id: user.id },
  });
  if (!row) throw new HttpError(401, "Sign in first");
  // Someone who's never looked hasn't seen what happened since they joined.
  const seenAt = row.activitySeenAt ?? row.createdAt;
  // Counts only so many, so a long unread list costs no more than a short one.
  const unread = db
    .select({ id: alertEvents.id })
    .from(alertEvents)
    .innerJoin(alerts, eq(alerts.id, alertEvents.alertId))
    .where(and(visibleTo(user), gt(alertEvents.createdAt, seenAt)))
    .limit(UNREAD_ACTIVITY_LIMIT)
    .as("unread");
  const [counted] = await db.select({ count: sql<number>`count(*)::int` }).from(unread);
  return { count: counted?.count ?? 0, seenAt: seenAt.toISOString() };
}

/**
 * Counts the events made up to `at` as seen by `user`, answering their unread activity as it is
 * now. What they've seen only moves forward, so a tab opened earlier can't make events unread
 * again, and never past now.
 */
export async function markActivitySeen(user: SessionUser, at: string): Promise<UnreadActivity> {
  // Now by the API's clock, which events are made by, rather than the database's.
  const upTo = new Date(Math.min(Date.parse(at), Date.now()));
  await db
    .update(users)
    .set({
      activitySeenAt: sql`greatest(coalesce(${users.activitySeenAt}, ${users.createdAt}), ${upTo.toISOString()}::timestamptz)`,
    })
    .where(eq(users.id, user.id));
  return getUnreadActivity(user);
}
