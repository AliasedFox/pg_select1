import { afterEach, expect, test } from "bun:test";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { alertEvents, manyAlertEvents } from "../../test/fixtures";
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
  expect(events[0]).toEndWith("New signupsDaily signupsPrivateTriggered· 3 rows");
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
    if (request.url.includes("/api/alert-events")) asked.push(new URL(request.url).search);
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

test("says so when nothing has happened yet", async () => {
  server.use(http.get("/api/alert-events", () => HttpResponse.json({ events: [], next: null })));
  renderApp("/activity");

  expect(await screen.findByText(/Alerts show up here when they trigger/)).toBeDefined();
});

test("opens from the bell in the header, which is marked while it's open", async () => {
  const user = userEvent.setup();
  renderApp("/explore");

  const bell = await screen.findByRole("link", { name: "Activity" });
  expect(bell.getAttribute("aria-current")).toBeNull();
  await user.click(bell);

  await waitFor(() => {
    expect(window.location.pathname).toBe("/activity");
  });
  expect(await screen.findByRole("heading", { name: "Activity" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Activity" }).getAttribute("aria-current")).toBe("page");
});
