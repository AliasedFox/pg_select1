import { expect, test } from "bun:test";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { alertEvents } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

test("shows what the alerts did, newest first", async () => {
  renderApp("/activity");

  const table = await screen.findByRole("table");
  const rows = within(table).getAllByRole("row");
  // The header, then each event.
  const [header, ...events] = rows.map((row) => row.textContent);
  expect(header).toBe("WhenAlertWhat happened");
  expect(events).toHaveLength(3);
  expect(events[0]).toEndWith("New signupsDaily signupsTriggered· 3 rows");
  expect(events[1]).toEndWith(
    'Unpaid invoicesUnpaid invoicesFailedrelation "invoices" does not exist',
  );
  expect(events[2]).toEndWith("New signupsDaily signupsResolved· 0 rows");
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

test("opens the latest activity from the bell in the header, and all of it from there", async () => {
  const user = userEvent.setup();
  renderApp("/explore");

  await user.click(await screen.findByRole("button", { name: "Activity" }));
  const menu = within(await screen.findByRole("menu"));
  const items = await menu.findAllByRole("menuitem");
  const texts = items.map((item) => item.textContent);
  expect(texts).toHaveLength(4);
  expect(texts[0]).toStartWith("New signupsTriggered · 3 rows");
  expect(texts[1]).toStartWith('Unpaid invoicesFailed · relation "invoices" does not exist');
  expect(texts[2]).toStartWith("New signupsResolved · 0 rows");
  expect(texts[3]).toBe("All activity");

  await user.click(menu.getByRole("menuitem", { name: "All activity" }));
  await waitFor(() => {
    expect(window.location.pathname).toBe("/activity");
  });
});
