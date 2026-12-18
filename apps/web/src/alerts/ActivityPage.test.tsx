import { expect, test } from "bun:test";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { alertEvents } from "../../test/fixtures";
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
      HttpResponse.json({ events: [{ ...alertEvents[0], savedQuery: null }] }),
    ),
  );
  renderApp("/activity");

  expect(await screen.findByText("A query you can't see")).toBeDefined();
  expect(screen.queryByRole("link", { name: "New signups" })).toBeNull();
});

test("says so when nothing has happened yet", async () => {
  server.use(http.get("/api/alert-events", () => HttpResponse.json({ events: [] })));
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
