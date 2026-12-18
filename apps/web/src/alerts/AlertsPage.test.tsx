import { expect, test } from "bun:test";

import { createAlertRequest, updateAlertRequest } from "@pg_select1/shared";
import { screen, waitFor, waitForElementToBeRemoved, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { alerts } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

const [signups] = alerts;

test("lists private alerts, then public ones, with how each last ran", async () => {
  renderApp("/alerts");

  const privateRegion = await screen.findByRole("region", { name: "Private" });
  const publicRegion = screen.getByRole("region", { name: "Public" });
  const signupsRow = within(privateRegion).getByText("New signups").closest("tr");
  expect(within(signupsRow!).getByText("Triggered")).toBeDefined();
  expect(within(signupsRow!).getByText("Every 15 minutes")).toBeDefined();
  expect(within(signupsRow!).getByRole("link", { name: "Daily signups" })).toBeDefined();
  const invoicesRow = within(publicRegion)
    .getByText("Unpaid invoices", { selector: "p" })
    .closest("tr");
  expect(within(invoicesRow!).getByText("Failed")).toBeDefined();
  expect(within(invoicesRow!).getByText('relation "invoices" does not exist')).toBeDefined();

  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Alerts" }).getAttribute("aria-current")).toBe(
    "page",
  );
});

test("searches alerts' names and their queries' names, case aside", async () => {
  const user = userEvent.setup();
  renderApp("/alerts");

  await screen.findByText("New signups");
  const search = screen.getByRole("searchbox", { name: "Search alerts" });

  await user.type(search, "daily");
  await waitForElementToBeRemoved(() => screen.queryByText("Unpaid invoices", { selector: "p" }));
  expect(screen.getByText("New signups")).toBeDefined();

  await user.clear(search);
  await user.type(search, "Invoices");
  await waitForElementToBeRemoved(() => screen.queryByText("New signups"));
  expect(screen.getByText("Unpaid invoices", { selector: "p" })).toBeDefined();
});

test("says so when there are none", async () => {
  server.use(
    http.get("/api/alerts", () => HttpResponse.json({ alerts: [] })),
    http.get("/api/folders", () => HttpResponse.json({ folders: [] })),
  );
  renderApp("/alerts");

  expect(await screen.findByText(/No alerts yet/)).toBeDefined();
});

test("makes an alert on a saved query", async () => {
  let sent: unknown;
  server.use(
    http.post("/api/alerts", async ({ request }) => {
      sent = createAlertRequest.parse(await request.json());
      return HttpResponse.json(
        {
          ...signups,
          id: "0199a1b2-0000-7000-8000-000000000299",
          name: "Stuck orders",
          state: null,
        },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();
  renderApp("/alerts");

  await user.click(await screen.findByRole("button", { name: "New alert" }));
  const form = within(await screen.findByRole("form", { name: "New alert" }));
  await user.type(form.getByLabelText("Name"), "Stuck orders");
  await user.click(form.getByRole("combobox", { name: "Saved query" }));
  await user.click(await screen.findByRole("option", { name: "Open orders" }));
  await user.click(form.getByRole("combobox", { name: "Run" }));
  await user.click(await screen.findByRole("option", { name: "Every hour" }));
  await user.click(form.getByRole("combobox", { name: "Trigger when it" }));
  await user.click(await screen.findByRole("option", { name: "Returns no rows" }));
  await user.click(form.getByRole("button", { name: "Create" }));

  expect(await screen.findByText("Stuck orders")).toBeDefined();
  expect(screen.getByText("Not run yet")).toBeDefined();
  expect(sent).toEqual({
    name: "Stuck orders",
    scope: "private",
    savedQueryId: "0199a1b2-0000-7000-8000-0000000000a2",
    intervalMinutes: 60,
    triggerWhen: "empty",
    folderId: null,
  });
});

test("asks for a query before making an alert", async () => {
  const user = userEvent.setup();
  renderApp("/alerts");

  await user.click(await screen.findByRole("button", { name: "New alert" }));
  const form = within(await screen.findByRole("form", { name: "New alert" }));
  await user.type(form.getByLabelText("Name"), "Nothing");
  await user.click(form.getByRole("button", { name: "Create" }));

  expect(await form.findByText("Pick a query")).toBeDefined();
});

test("changes an alert", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/alerts/:id", async ({ request }) => {
      sent = updateAlertRequest.parse(await request.json());
      return HttpResponse.json({ ...signups, name: "Signups", intervalMinutes: 240 });
    }),
  );
  const user = userEvent.setup();
  renderApp("/alerts");

  await user.click(await screen.findByRole("button", { name: "Actions for New signups" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
  const form = within(await screen.findByRole("form", { name: "Edit New signups" }));
  await user.clear(form.getByLabelText("Name"));
  await user.type(form.getByLabelText("Name"), "Signups");
  await user.click(form.getByRole("combobox", { name: "Run" }));
  await user.click(await screen.findByRole("option", { name: "Every 4 hours" }));
  await user.click(form.getByRole("button", { name: "Save" }));

  expect(await screen.findByText("Every 4 hours")).toBeDefined();
  expect(sent).toEqual({
    name: "Signups",
    scope: "private",
    savedQueryId: signups?.savedQueryId,
    intervalMinutes: 240,
    triggerWhen: "rows",
  });
});

test("deletes an alert", async () => {
  const user = userEvent.setup();
  renderApp("/alerts");

  await user.click(await screen.findByRole("button", { name: "Actions for New signups" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  await user.click(await screen.findByRole("button", { name: "Delete" }));

  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Actions for New signups" })).toBeNull();
  });
});
