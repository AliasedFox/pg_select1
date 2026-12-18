import { expect, test } from "bun:test";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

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
  expect(events[0]).toEndWith("New signupsTriggered· 3 rows");
  expect(events[1]).toEndWith('Unpaid invoicesFailedrelation "invoices" does not exist');
  expect(events[2]).toEndWith("New signupsResolved· 0 rows");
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
