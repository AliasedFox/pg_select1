import { afterEach, expect, test } from "bun:test";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { alertEvents, manyAlertEvents, unread } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

test("shows what the alerts did, newest first, and who sees each alert", async () => {
  renderApp("/activity");

  const table = await screen.findByRole("table");
  const rows = within(table).getAllByRole("row");
  // The header, then each event.
  const [header, ...events] = rows.map((row) => row.textContent);
  expect(header).toBe("WhenAlertVisibilityWhat happened");
  expect(events).toHaveLength(3);
  // The newest is new, with the line under it.
  expect(events[0]).toEndWith("New signupsDaily signupsPrivateNewTriggered· 3 rows");
  expect(events[1]).toEndWith(
    'Unpaid invoicesUnpaid invoicesPublicFailedrelation "invoices" does not exist',
  );
  expect(events[2]).toEndWith("New signupsDaily signupsPrivateResolved· 0 rows");
});

// happy-dom's observer never reports anything; this one has what it watches in sight at once, as
// the end of a list that fits the screen is.
const { IntersectionObserver } = globalThis;
class InSight extends IntersectionObserver {
  private readonly callback: IntersectionObserverCallback;
  private watching = true;
  constructor(callback: IntersectionObserverCallback) {
    super(callback);
    this.callback = callback;
  }
  override observe(target: Element) {
    const bounds = target.getBoundingClientRect();
    const entry = {
      isIntersecting: true,
      target,
      boundingClientRect: bounds,
      intersectionRect: bounds,
      intersectionRatio: 1,
      rootBounds: null,
      time: performance.now(),
    };
    queueMicrotask(() => {
      if (this.watching) this.callback([entry], this);
    });
  }
  override disconnect() {
    this.watching = false;
  }
}

afterEach(() => {
  globalThis.IntersectionObserver = IntersectionObserver;
});

// The events' rows in the table, without its header.
async function eventRows(count: number) {
  const table = await screen.findByRole("table");
  await waitFor(() => {
    expect(within(table).getAllByRole("row")).toHaveLength(count + 1);
  });
  return within(table).getAllByRole("row").slice(1);
}

test("loads 100 more events at a time as it's scrolled to its end, until there are none", async () => {
  globalThis.IntersectionObserver = InSight;
  const asked: string[] = [];
  server.events.on("request:start", ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/alert-events") asked.push(url.search);
  });
  server.use(manyAlertEvents(450));
  renderApp("/activity");

  await eventRows(450);
  expect(asked).toEqual([
    "",
    "?before=200&limit=100",
    "?before=300&limit=100",
    "?before=400&limit=100",
  ]);
  server.events.removeAllListeners();
});

test("says so when it can't load more, and tries again when asked", async () => {
  globalThis.IntersectionObserver = InSight;
  const user = userEvent.setup();
  // The first page after the first fails, once.
  let failed = false;
  server.use(
    http.get("/api/alert-events", ({ request }) => {
      if (failed || !new URL(request.url).searchParams.has("before")) return undefined;
      failed = true;
      return HttpResponse.error();
    }),
    manyAlertEvents(250),
  );
  renderApp("/activity");

  await eventRows(200);
  expect(await screen.findByText(/Couldn't load more of the activity/)).toBeDefined();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await eventRows(250);
  expect(screen.queryByText(/Couldn't load more of the activity/)).toBeNull();
});

test("opens an event's saved query in the explorer, by its row or its link", async () => {
  const user = userEvent.setup();
  renderApp("/activity");

  const table = await screen.findByRole("table");
  const [, first] = within(table).getAllByRole("row");
  await user.click(within(first!).getByText("Triggered"));
  await waitFor(() => {
    expect(window.location.pathname + window.location.search).toBe(
      `/explore?query=${alertEvents[0]!.savedQuery!.id}`,
    );
  });
});

test("doesn't lead to a saved query the user can't see", async () => {
  server.use(
    http.get("/api/alert-events", () =>
      HttpResponse.json({ events: [{ ...alertEvents[0], savedQuery: null }], next: null }),
    ),
  );
  renderApp("/activity");

  expect(await screen.findByText("A query you can't see")).toBeDefined();
  expect(screen.queryByRole("link", { name: "New signups" })).toBeNull();
});

// What the page told the API it saw, as it did.
function seenRequests(): string[] {
  const seen: string[] = [];
  server.events.on("request:start", ({ request }) => {
    if (new URL(request.url).pathname === "/api/alert-events/seen") {
      void request
        .clone()
        .json()
        .then((body: { at: string }) => seen.push(body.at));
    }
  });
  return seen;
}

test("draws a red line under what's new since the user last looked, and counts it seen", async () => {
  const seen = seenRequests();
  renderApp("/activity");

  const rows = await eventRows(3);
  const line = screen.getByText("New");
  expect(rows[0]!.contains(line)).toBe(true);
  expect(rows[0]!.className).toContain("border-b-destructive");
  expect(rows[1]!.className).not.toContain("border-b-destructive");
  await waitFor(() => {
    expect(seen).toEqual([alertEvents[0]!.createdAt]);
  });
  // The line stays while the page is open.
  expect(screen.getByText("New")).toBeDefined();
  server.events.removeAllListeners();
});

test("draws no line and counts nothing seen when there's nothing new", async () => {
  const seen = seenRequests();
  server.use(
    http.get("/api/alert-events/unread", () =>
      HttpResponse.json({ count: 0, seenAt: alertEvents[0]!.createdAt }),
    ),
  );
  renderApp("/activity");

  await eventRows(3);
  expect(screen.queryByText("New")).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(seen).toEqual([]);
  server.events.removeAllListeners();
});

test("draws the line on a later page when the whole first page is new", async () => {
  globalThis.IntersectionObserver = InSight;
  // manyAlertEvents' are an hour apart from the newest: the newest 250 are new.
  const newest = Date.parse("2026-01-10T09:15:00.000Z");
  server.use(
    manyAlertEvents(450),
    http.get("/api/alert-events/unread", () =>
      HttpResponse.json({ ...unread, seenAt: new Date(newest - 249.5 * 3_600_000).toISOString() }),
    ),
  );
  renderApp("/activity");

  const rows = await eventRows(450);
  const line = screen.getByText("New");
  expect(rows.findIndex((row) => row.contains(line))).toBe(249);
});

test("says so when nothing has happened yet", async () => {
  server.use(http.get("/api/alert-events", () => HttpResponse.json({ events: [], next: null })));
  renderApp("/activity");

  expect(await screen.findByText(/Alerts show up here when they trigger/)).toBeDefined();
});

test("opens from the bell in the header, which is marked while it's open", async () => {
  const user = userEvent.setup();
  renderApp("/explore");

  const bell = await screen.findByRole("link", { name: /^Activity/ });
  expect(bell.getAttribute("aria-current")).toBeNull();
  await user.click(bell);

  await waitFor(() => {
    expect(window.location.pathname).toBe("/activity");
  });
  expect(await screen.findByRole("heading", { name: "Activity" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Activity" }).getAttribute("aria-current")).toBe("page");
});
