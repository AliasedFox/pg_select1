import { expect, test } from "bun:test";

import { EditorView } from "@codemirror/view";
import { updateSavedQueryRequest } from "@pg_select1/shared";
import { screen, waitFor, waitForElementToBeRemoved, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import {
  folders,
  multiDatabaseQuery,
  savedQueries,
  savedQueryRevisions,
  viewer,
} from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

const [daily, open, unpaid] = savedQueries;

function sqlOf(editor: HTMLElement): string {
  return EditorView.findFromDOM(editor)?.state.doc.toString() ?? "";
}

test("lists private saved queries, then public ones", async () => {
  renderApp("/queries");

  const dailyRow = (await screen.findByRole("link", { name: "Daily signups" })).closest("tr");
  const unpaidRow = screen.getByRole("link", { name: "Unpaid invoices" }).closest("tr");
  const privateRegion = screen.getByRole("region", { name: "Private" });
  const publicRegion = screen.getByRole("region", { name: "Public" });
  expect(
    privateRegion.compareDocumentPosition(publicRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(within(privateRegion).getByRole("link", { name: "Open orders" })).toBeDefined();
  expect(publicRegion.contains(dailyRow)).toBe(true);
  expect(within(dailyRow!).getByText("shop")).toBeDefined();
  expect(within(dailyRow!).getByText("New customers per day, oldest first")).toBeDefined();
  // Its database was deleted.
  expect(within(unpaidRow!).getByText("none")).toBeDefined();
  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Queries" }).getAttribute("aria-current")).toBe(
    "page",
  );
});

test("a multi-database query runs on every database, and opens there", async () => {
  server.use(
    http.get("/api/saved-queries", () =>
      HttpResponse.json({ savedQueries: [...savedQueries, multiDatabaseQuery] }),
    ),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  const link = await screen.findByRole("link", { name: multiDatabaseQuery.name });
  expect(within(link.closest("tr")!).getByText("multi-database")).toBeDefined();
  await user.click(link);

  expect(window.location.search).toBe(`?multi&query=${multiDatabaseQuery.id}`);
});

test("says how each query's result is shown", async () => {
  server.use(
    http.get("/api/saved-queries", () =>
      HttpResponse.json({
        savedQueries: [
          { ...daily, display: { type: "chart", kind: "line" } },
          { ...open, display: { type: "number" } },
          unpaid,
        ],
      }),
    ),
  );
  renderApp("/queries");

  const shownAs = async (name: string) =>
    (await screen.findByRole("link", { name })).closest("tr")?.cells[2]?.textContent;
  expect(await shownAs("Daily signups")).toBe("Line chart");
  expect(await shownAs("Open orders")).toBe("Number");
  expect(await shownAs("Unpaid invoices")).toBe("Table");
});

test("searches queries' names and descriptions, case aside", async () => {
  const user = userEvent.setup();
  renderApp("/queries");

  await screen.findByRole("link", { name: "Daily signups" });
  const search = screen.getByRole("searchbox", { name: "Search saved queries" });

  await user.type(search, "Oldest");
  await waitForElementToBeRemoved(() => screen.queryByRole("link", { name: "Unpaid invoices" }));
  expect(screen.getByRole("link", { name: "Daily signups" })).toBeDefined();
  expect(screen.queryByRole("link", { name: "Open orders" })).toBeNull();

  await user.clear(search);
  await user.type(search, "  open ");
  await waitForElementToBeRemoved(() => screen.queryByRole("link", { name: "Daily signups" }));
  expect(screen.getByRole("link", { name: "Open orders" })).toBeDefined();

  await user.clear(search);
  expect(screen.getByRole("link", { name: "Unpaid invoices" })).toBeDefined();
});

test("says so when there are none", async () => {
  server.use(
    http.get("/api/saved-queries", () => HttpResponse.json({ savedQueries: [] })),
    http.get("/api/folders", () => HttpResponse.json({ folders: [] })),
  );
  renderApp("/queries");

  expect(await screen.findByText(/No saved queries yet/)).toBeDefined();
});

test("says so when there are no private ones", async () => {
  server.use(
    http.get("/api/saved-queries", () =>
      HttpResponse.json({ savedQueries: savedQueries.filter((q) => q.scope === "public") }),
    ),
    http.get("/api/folders", () =>
      HttpResponse.json({ folders: folders.filter((f) => f.scope === "public") }),
    ),
  );
  renderApp("/queries");

  const privateRegion = await screen.findByRole("region", { name: "Private" });
  expect(within(privateRegion).getByText(/None yet/)).toBeDefined();
  expect(
    within(screen.getByRole("region", { name: "Public" })).getByRole("link", {
      name: "Daily signups",
    }),
  ).toBeDefined();
});

test("opens a saved query in the explorer, with its SQL and database", async () => {
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("link", { name: "Daily signups" }));

  expect(window.location.pathname).toBe("/explore");
  expect(window.location.search).toBe(`?database=shop&query=${daily?.id}`);
  expect(await screen.findByRole("heading", { name: "Daily signups" })).toBeDefined();
  const editor = screen.getByRole("textbox", { name: "SQL" });
  await waitFor(() => {
    expect(sqlOf(editor)).toBe(daily?.sql ?? "");
  });
  expect(screen.getByRole("combobox", { name: "Database" }).textContent).toContain("shop");
});

test("changes a query's name, description and scope", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/saved-queries/:id", async ({ request }) => {
      sent = updateSavedQueryRequest.parse(await request.json());
      return HttpResponse.json({ ...open, name: "All open orders", scope: "public" });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Open orders" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit details" }));
  const form = within(await screen.findByRole("form", { name: "Edit Open orders" }));
  await user.clear(form.getByLabelText("Name"));
  await user.type(form.getByLabelText("Name"), "All open orders");
  await user.click(form.getByRole("switch", { name: "Share with everyone" }));
  await user.click(form.getByRole("button", { name: "Save" }));

  const link = await screen.findByRole("link", { name: "All open orders" });
  expect(screen.getByRole("region", { name: "Public" }).contains(link)).toBe(true);
  expect(sent).toEqual({ name: "All open orders", description: null, scope: "public" });
});

test("only its owner sees who sees a query when editing it", async () => {
  server.use(http.get("/api/saved-queries", () => HttpResponse.json({ savedQueries: [unpaid] })));
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Unpaid invoices" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit details" }));

  const form = within(await screen.findByRole("form", { name: "Edit Unpaid invoices" }));
  expect(form.queryByRole("switch")).toBeNull();
});

test("deletes a query after asking", async () => {
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Daily signups" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  expect(dialog.getByText(/gone for everyone/)).toBeDefined();
  await user.click(dialog.getByRole("button", { name: "Delete" }));

  await waitFor(() => {
    expect(screen.queryByRole("link", { name: "Daily signups" })).toBeNull();
  });
});

test("offers no changes to a query its user can't change", async () => {
  server.use(
    http.get("/api/me", () => HttpResponse.json(viewer)),
    http.get("/api/saved-queries", () =>
      HttpResponse.json({ savedQueries: [{ ...daily, canEdit: false }] }),
    ),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Daily signups" }));

  expect(await screen.findByRole("menuitem", { name: "Open in explorer" })).toBeDefined();
  expect(screen.queryByRole("menuitem", { name: "Edit details" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
});

test("shows a query's history from its menu, and restores an older value", async () => {
  const older = savedQueryRevisions.find((r) => r.field === "sql" && r.value !== daily!.sql)!;
  let restored: string | undefined;
  server.use(
    http.post("/api/saved-queries/:id/revisions/:revisionId/restore", ({ params }) => {
      restored = String(params.revisionId);
      return HttpResponse.json({ ...daily, sql: older.value });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Daily signups" }));
  await user.click(await screen.findByRole("menuitem", { name: "History" }));
  const dialog = within(await screen.findByRole("dialog", { name: "History of Daily signups" }));
  expect(await dialog.findByText("Sharing")).toBeDefined();
  const restores = dialog.getAllByRole("button", { name: "Restore" });
  // Only the older SQL differs from what it has now.
  expect(restores).toHaveLength(1);
  await user.click(restores[0]!);

  await waitFor(() => {
    expect(restored).toBe(older.id);
  });
});

test("someone who can't change a query sees its history, with nothing to restore", async () => {
  server.use(
    http.get("/api/me", () => HttpResponse.json(viewer)),
    http.get("/api/saved-queries", () =>
      HttpResponse.json({ savedQueries: [{ ...daily, canEdit: false }] }),
    ),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Daily signups" }));
  await user.click(await screen.findByRole("menuitem", { name: "History" }));
  const dialog = within(await screen.findByRole("dialog", { name: "History of Daily signups" }));

  expect(await dialog.findAllByRole("listitem")).toHaveLength(savedQueryRevisions.length);
  expect(dialog.queryByRole("button", { name: "Restore" })).toBeNull();
});
