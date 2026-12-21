import { afterAll, describe, expect, test } from "bun:test";

import {
  alert,
  alertEventList,
  alertList,
  errorResponse,
  savedQuery,
  unreadActivity,
} from "@pg_select1/shared";
import { eq } from "drizzle-orm";
import { Client } from "pg";

import { request, signedInAs } from "../../../test/api";
import { addTarget, createTarget } from "../../../test/mcp";
import { db } from "../../db";
import { alertEvents, alerts, users } from "../../schema";
import { checkAlerts } from "./check";

function json(body: unknown, cookie: string, method = "POST"): RequestInit {
  return { method, body: JSON.stringify(body), headers: { cookie } };
}

const target = await createTarget("alert");
const shop = await addTarget(target);

// The target's owner, to change what the alerts' queries find between checks.
const owner = new Client({ ...target, database: target.dbname, user: target.username });
await owner.connect();
await owner.query("CREATE TABLE shop.failures (id int)");
afterAll(() => owner.end());

async function save(cookie: string, overrides: Record<string, unknown> = {}) {
  const res = await request(
    "/api/saved-queries",
    json({ name: "Big orders", sql: "SELECT 1", databaseId: shop.id, ...overrides }, cookie),
  );
  expect(res.status).toBe(201);
  return savedQuery.parse(await res.json());
}

async function create(cookie: string, body: Record<string, unknown>) {
  const res = await request(
    "/api/alerts",
    json({ name: "Big orders", intervalMinutes: 15, triggerWhen: "rows", ...body }, cookie),
  );
  expect(res.status).toBe(201);
  return alert.parse(await res.json());
}

async function get(id: string, cookie: string) {
  const res = await request(`/api/alerts/${id}`, { headers: { cookie } });
  expect(res.status).toBe(200);
  return alert.parse(await res.json());
}

async function eventsOf(id: string, cookie: string) {
  const res = await request(`/api/alert-events?alertId=${id}`, { headers: { cookie } });
  expect(res.status).toBe(200);
  return alertEventList.parse(await res.json()).events;
}

// Has an alert run again on the next check, as if its interval had passed.
async function due(id: string): Promise<void> {
  await db
    .update(alerts)
    .set({ lastRunAt: new Date(Date.now() - 86_400_000) })
    .where(eq(alerts.id, id));
}

describe("alerts", () => {
  test("make, list, get, change and delete one", async () => {
    const { cookie } = await signedInAs("editor");
    const query = await save(cookie);

    const created = await create(cookie, { savedQueryId: query.id });
    expect(created).toMatchObject({
      name: "Big orders",
      scope: "private",
      savedQuery: { id: query.id, name: "Big orders" },
      intervalMinutes: 15,
      triggerWhen: "rows",
      state: null,
      lastRunAt: null,
      canEdit: true,
    });

    const listed = await request("/api/alerts", { headers: { cookie } });
    expect(alertList.parse(await listed.json()).alerts.map((a) => a.id)).toContain(created.id);

    const changed = await request(
      `/api/alerts/${created.id}`,
      json({ name: "Huge orders", intervalMinutes: 60, scope: "public" }, cookie, "PATCH"),
    );
    // A public alert runs only a public query.
    expect(changed.status).toBe(400);
    const renamed = await request(
      `/api/alerts/${created.id}`,
      json({ name: "Huge orders", intervalMinutes: 60 }, cookie, "PATCH"),
    );
    expect(alert.parse(await renamed.json())).toMatchObject({
      name: "Huge orders",
      intervalMinutes: 60,
    });

    const deleted = await request(`/api/alerts/${created.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(deleted.status).toBe(204);
    const gone = await request(`/api/alerts/${created.id}`, { headers: { cookie } });
    expect(gone.status).toBe(404);
  });

  test("refuses intervals and conditions it doesn't have", async () => {
    const { cookie } = await signedInAs("editor");
    const query = await save(cookie);
    const res = await request(
      "/api/alerts",
      json({ name: "x", savedQueryId: query.id, intervalMinutes: 10, triggerWhen: "rows" }, cookie),
    );
    expect(res.status).toBe(400);
    expect(errorResponse.parse(await res.json()).error).toContain("every 5, 15 or 30 minutes");
  });

  test("shows a private alert to its owner only, and a public one to everyone", async () => {
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const shared = await save(editor.cookie, { scope: "public" });
    const mine = await create(editor.cookie, { savedQueryId: shared.id });
    const ours = await create(editor.cookie, { savedQueryId: shared.id, scope: "public" });

    const listed = await request("/api/alerts", { headers: { cookie: viewer.cookie } });
    const ids = alertList.parse(await listed.json()).alerts.map((a) => a.id);
    expect(ids).toContain(ours.id);
    expect(ids).not.toContain(mine.id);
    expect(
      (await request(`/api/alerts/${mine.id}`, { headers: { cookie: viewer.cookie } })).status,
    ).toBe(404);

    // A viewer sees a public alert but can't change it, or share one of their own.
    expect((await get(ours.id, viewer.cookie)).canEdit).toBe(false);
    const refused = await request(`/api/alerts/${ours.id}`, {
      method: "DELETE",
      headers: { cookie: viewer.cookie },
    });
    expect(refused.status).toBe(403);
    const sharing = await request(
      "/api/alerts",
      json(
        {
          name: "x",
          savedQueryId: shared.id,
          intervalMinutes: 5,
          triggerWhen: "rows",
          scope: "public",
        },
        viewer.cookie,
      ),
    );
    expect(sharing.status).toBe(403);
  });

  test("lists those on one saved query, as the caller sees them", async () => {
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const shared = await save(editor.cookie, { scope: "public" });
    const other = await save(editor.cookie, { scope: "public" });
    const mine = await create(editor.cookie, { savedQueryId: shared.id });
    const ours = await create(editor.cookie, { savedQueryId: shared.id, scope: "public" });
    await create(editor.cookie, { savedQueryId: other.id, scope: "public" });

    const on = async (cookie: string) => {
      const res = await request(`/api/alerts?savedQueryId=${shared.id}`, { headers: { cookie } });
      expect(res.status).toBe(200);
      return alertList.parse(await res.json()).alerts.map((a) => a.id);
    };
    expect((await on(editor.cookie)).toSorted()).toEqual([mine.id, ours.id].toSorted());
    expect(await on(viewer.cookie)).toEqual([ours.id]);

    const wrong = await request("/api/alerts?savedQueryId=nope", {
      headers: { cookie: editor.cookie },
    });
    expect(wrong.status).toBe(400);
  });

  test("can't run someone else's private query", async () => {
    const editor = await signedInAs("editor");
    const other = await signedInAs("editor");
    const theirs = await save(other.cookie);
    const res = await request(
      "/api/alerts",
      json(
        { name: "x", savedQueryId: theirs.id, intervalMinutes: 5, triggerWhen: "rows" },
        editor.cookie,
      ),
    );
    expect(res.status).toBe(404);
  });
});

describe("checking alerts", () => {
  test("keeps an event when one triggers and when it resolves, not on every run", async () => {
    const { cookie } = await signedInAs("viewer");
    const query = await save(cookie, { sql: "SELECT * FROM shop.orders WHERE quantity > 3" });
    const created = await create(cookie, { savedQueryId: query.id });

    await checkAlerts();
    const triggered = await get(created.id, cookie);
    expect(triggered.state).toBe("triggered");
    expect(triggered.lastRunAt).not.toBeNull();
    // It's when the alert was last changed, not run.
    expect(triggered.updatedAt).toBe(created.updatedAt);
    expect(await eventsOf(created.id, cookie)).toMatchObject([
      {
        kind: "triggered",
        rowCount: 1,
        truncated: false,
        alert: { id: created.id, scope: created.scope },
        savedQuery: { id: query.id, name: query.name },
      },
    ]);

    // Not due again until its interval has passed, and still triggered when it is.
    await checkAlerts();
    await due(created.id);
    await checkAlerts();
    expect(await eventsOf(created.id, cookie)).toHaveLength(1);

    // Its rows gone, it resolves.
    await request(
      `/api/saved-queries/${query.id}`,
      json({ sql: "SELECT * FROM shop.orders WHERE quantity > 100" }, cookie, "PATCH"),
    );
    await due(created.id);
    await checkAlerts();
    expect((await get(created.id, cookie)).state).toBe("ok");
    expect((await eventsOf(created.id, cookie)).map((e) => e.kind)).toEqual([
      "resolved",
      "triggered",
    ]);
  });

  test("triggers on no rows when asked to, and starts again when its condition changes", async () => {
    const { cookie } = await signedInAs("viewer");
    const query = await save(cookie, { sql: "SELECT * FROM shop.failures" });
    const created = await create(cookie, { savedQueryId: query.id, triggerWhen: "empty" });

    await checkAlerts();
    expect((await get(created.id, cookie)).state).toBe("triggered");

    const changed = await request(
      `/api/alerts/${created.id}`,
      json({ triggerWhen: "rows" }, cookie, "PATCH"),
    );
    expect(alert.parse(await changed.json())).toMatchObject({ state: null, lastRunAt: null });
    await checkAlerts();
    // Fine from the start: nothing to say.
    expect((await get(created.id, cookie)).state).toBe("ok");
    expect((await eventsOf(created.id, cookie)).map((e) => e.kind)).toEqual(["triggered"]);

    await owner.query("INSERT INTO shop.failures VALUES (1)");
    await due(created.id);
    await checkAlerts();
    await owner.query("DELETE FROM shop.failures");
    expect((await eventsOf(created.id, cookie)).map((e) => e.kind)).toEqual([
      "triggered",
      "triggered",
    ]);
  });

  test("keeps an error once, until its query works again", async () => {
    const { cookie } = await signedInAs("viewer");
    const query = await save(cookie, { sql: "SELECT nope FROM shop.orders" });
    const created = await create(cookie, { savedQueryId: query.id });

    await checkAlerts();
    await due(created.id);
    await checkAlerts();
    const failed = await get(created.id, cookie);
    expect(failed.state).toBe("error");
    expect(failed.lastError).toContain("nope");
    const events = await eventsOf(created.id, cookie);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "error", rowCount: null });
    expect(events[0]?.error).toContain("nope");
  });

  test("runs a public alert as everyone, so its query must stay public", async () => {
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const query = await save(editor.cookie, { scope: "public" });
    const created = await create(editor.cookie, { savedQueryId: query.id, scope: "public" });

    await request(
      `/api/saved-queries/${query.id}`,
      json({ scope: "private" }, editor.cookie, "PATCH"),
    );
    await checkAlerts();
    const failed = await get(created.id, viewer.cookie);
    expect(failed).toMatchObject({ state: "error", savedQuery: null });
    expect(failed.lastError).toContain("There's no such saved query");
    // Nor do its events lead the viewer to it.
    expect(await eventsOf(created.id, viewer.cookie)).toMatchObject([
      { kind: "error", savedQuery: null },
    ]);
  });

  test("shows only the events of alerts the caller sees", async () => {
    const editor = await signedInAs("editor");
    const viewer = await signedInAs("viewer");
    const query = await save(editor.cookie, { sql: "SELECT 1" });
    const created = await create(editor.cookie, { savedQueryId: query.id });
    await checkAlerts();

    const res = await request("/api/alert-events", { headers: { cookie: viewer.cookie } });
    const events = alertEventList.parse(await res.json()).events;
    expect(events.map((e) => e.alert.id)).not.toContain(created.id);
    const one = await request(`/api/alert-events?alertId=${created.id}`, {
      headers: { cookie: viewer.cookie },
    });
    expect(one.status).toBe(404);
  });

  test("answers events a page at a time, newest first, each after the last", async () => {
    const { cookie } = await signedInAs("viewer");
    const query = await save(cookie);
    const created = await create(cookie, { savedQueryId: query.id });
    // 250 events, three at a time in the same millisecond, which their ids put in order.
    const made = await db
      .insert(alertEvents)
      .values(
        Array.from({ length: 250 }, (_, index) => ({
          alertId: created.id,
          kind: "triggered" as const,
          rowCount: index,
          createdAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(index / 3) * 1000),
        })),
      )
      .returning({ id: alertEvents.id, createdAt: alertEvents.createdAt });
    const newestFirst = made
      .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .map((event) => event.id);

    async function page(search: string) {
      const res = await request(`/api/alert-events?alertId=${created.id}${search}`, {
        headers: { cookie },
      });
      expect(res.status).toBe(200);
      return alertEventList.parse(await res.json());
    }

    // As many as it answers at once, unless asked for fewer.
    const first = await page("");
    expect(first.events.map((e) => e.id)).toEqual(newestFirst.slice(0, 200));
    expect(first.next).not.toBeNull();

    const seen: string[] = [];
    let next: string | null = "";
    while (next !== null) {
      const answered = await page(`&limit=100${next ? `&before=${next}` : ""}`);
      seen.push(...answered.events.map((e) => e.id));
      next = answered.next;
    }
    expect(seen).toEqual(newestFirst);

    for (const search of ["&before=nope", "&before=2026-01-01T00:00:00.000Z_nope", "&limit=201"]) {
      const res = await request(`/api/alert-events?alertId=${created.id}${search}`, {
        headers: { cookie },
      });
      expect(res.status).toBe(400);
    }
  });
});

describe("unread activity", () => {
  async function unread(cookie: string) {
    const res = await request("/api/alert-events/unread", { headers: { cookie } });
    expect(res.status).toBe(200);
    return unreadActivity.parse(await res.json());
  }

  async function markSeen(at: string, cookie: string) {
    const res = await request("/api/alert-events/seen", json({ at }, cookie));
    expect(res.status).toBe(200);
    return unreadActivity.parse(await res.json());
  }

  // Makes `count` events of an alert, a second apart from `from` on.
  async function eventsAt(alertId: string, from: number, count: number) {
    await db.insert(alertEvents).values(
      Array.from({ length: count }, (_, index) => ({
        alertId,
        kind: "triggered" as const,
        createdAt: new Date(from + index * 1000),
      })),
    );
  }

  test("counts the events of alerts the user sees made since they joined, until they look", async () => {
    const viewer = await signedInAs("viewer");
    const editor = await signedInAs("editor");
    // Joined long ago, and never looked: what other tests' public alerts did since is unread too.
    const joined = Date.UTC(2020, 0, 1);
    await db
      .update(users)
      .set({ createdAt: new Date(joined) })
      .where(eq(users.id, viewer.id));
    const before = await unread(viewer.cookie);
    expect(before.seenAt).toBe(new Date(joined).toISOString());
    const mine = await create(viewer.cookie, { savedQueryId: (await save(viewer.cookie)).id });
    const theirs = await create(editor.cookie, { savedQueryId: (await save(editor.cookie)).id });
    await eventsAt(mine.id, joined + 10_000, 2);
    // Not those of someone else's private alert, nor those from before they joined.
    await eventsAt(theirs.id, joined + 10_000, 3);
    await eventsAt(mine.id, joined - 60_000, 1);

    expect(await unread(viewer.cookie)).toEqual({ count: before.count + 2, seenAt: before.seenAt });

    const seen = new Date(joined + 10_000).toISOString();
    expect(await markSeen(seen, viewer.cookie)).toEqual({ count: before.count + 1, seenAt: seen });
    // Never back, and never past now.
    expect(await markSeen(before.seenAt, viewer.cookie)).toEqual({
      count: before.count + 1,
      seenAt: seen,
    });
    const later = await markSeen(new Date(Date.now() + 86_400_000).toISOString(), viewer.cookie);
    expect(later.count).toBe(0);
    expect(Date.parse(later.seenAt)).toBeLessThanOrEqual(Date.now());
  });

  test("counts no more than 100", async () => {
    const { id, cookie } = await signedInAs("viewer");
    const created = await create(cookie, { savedQueryId: (await save(cookie)).id });
    await db
      .update(users)
      .set({ activitySeenAt: new Date(0) })
      .where(eq(users.id, id));
    await eventsAt(created.id, Date.UTC(2020, 0, 1), 120);

    expect((await unread(cookie)).count).toBe(100);
  });

  test("takes only a time", async () => {
    const { cookie } = await signedInAs("viewer");
    const res = await request("/api/alert-events/seen", json({ at: "yesterday" }, cookie));
    expect(res.status).toBe(400);
    errorResponse.parse(await res.json());
  });
});
