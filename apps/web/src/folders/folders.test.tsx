import { expect, test } from "bun:test";

import {
  createFolderRequest,
  type Folder,
  updateAlertRequest,
  updateDashboardRequest,
  updateFolderRequest,
  updateSavedQueryRequest,
} from "@pg_select1/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { alerts, folders, savedQueries, viewer } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

function folderNamed(name: string): Folder {
  const found = folders.find((f) => f.name === name);
  if (!found) throw new Error(`There's no folder ${name} in the fixtures`);
  return found;
}

const finance = folderNamed("Finance");
const monthEnd = folderNamed("Month end");
const scratch = folderNamed("Scratch");
const teams = folderNamed("Teams");
const billing = folderNamed("Billing");
const [daily, open, unpaid] = savedQueries;
const [signups, unpaidAlert] = alerts;

// The saved queries with Unpaid invoices in Finance.
function withUnpaidInFinance() {
  server.use(
    http.get("/api/saved-queries", () =>
      HttpResponse.json({
        savedQueries: [daily, open, { ...unpaid, folderId: finance.id }],
      }),
    ),
  );
}

// The names of a region's rows, in order, each folder's with a slash. A thing's name is the bold
// text in its first cell: the link to a query or dashboard, or an alert's name.
function rowsOf(region: HTMLElement) {
  return within(region)
    .getAllByRole("row")
    .slice(1)
    .map((row) => {
      const toggle = row.querySelector("td")?.querySelector("button[aria-expanded]");
      // A folder's name is the text of its toggle, past its icons and before its count.
      const name = [...(toggle?.childNodes ?? [])].find((n) => n.nodeType === Node.TEXT_NODE);
      if (toggle) return `${name?.textContent ?? ""}/`;
      return row.querySelector("td .font-medium")?.textContent;
    });
}

test("a search shows what it finds in folders, opened only while it lasts", async () => {
  withUnpaidInFinance();
  const user = userEvent.setup();
  renderApp("/queries");

  await screen.findByRole("button", { name: /^Finance/ });
  const search = screen.getByRole("searchbox", { name: "Search saved queries" });
  // The list is drawn again for each search, so it fades in.
  const publicRows = () => rowsOf(screen.getByRole("region", { name: "Public" }));
  await user.type(search, "UNPAID");

  await waitFor(() => {
    expect(publicRows()).toEqual(["Finance/", "Unpaid invoices"]);
  });
  expect(screen.getByRole("region", { name: "Private" }).textContent).toContain(
    "Nothing here has “UNPAID” in it.",
  );
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Expand all folders" }).disabled,
  ).toBe(true);

  // Closing a folder during a search leaves the list's own open folders alone.
  await user.click(screen.getByRole("button", { name: /^Finance/ }));
  expect(publicRows()).toEqual(["Finance/"]);

  await user.type(search, "{Escape}");
  expect(publicRows()).toEqual(["Finance/", "Daily signups"]);
  expect(screen.getByRole("button", { name: /^Finance/ }).getAttribute("aria-expanded")).toBe(
    "false",
  );
});

test("lists folders before queries, and opens one to show what's in it", async () => {
  withUnpaidInFinance();
  const user = userEvent.setup();
  renderApp("/queries");

  const toggle = await screen.findByRole("button", { name: /^Finance/ });
  const publicRegion = screen.getByRole("region", { name: "Public" });
  expect(rowsOf(publicRegion)).toEqual(["Finance/", "Daily signups"]);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.textContent).toContain("2");

  await user.click(toggle);

  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(rowsOf(publicRegion)).toEqual([
    "Finance/",
    "Month end/",
    "Unpaid invoices",
    "Daily signups",
  ]);
  expect(rowsOf(screen.getByRole("region", { name: "Private" }))).toEqual([
    "Scratch/",
    "Open orders",
  ]);
});

test("keeps folders open when the list is opened again", async () => {
  withUnpaidInFinance();
  const user = userEvent.setup();
  const { unmount } = renderApp("/queries");
  await user.click(await screen.findByRole("button", { name: /^Finance/ }));
  unmount();

  withUnpaidInFinance();
  renderApp("/queries");

  expect(await screen.findByRole("link", { name: "Unpaid invoices" })).toBeDefined();
});

test("expands and collapses every folder at once", async () => {
  withUnpaidInFinance();
  const user = userEvent.setup();
  renderApp("/queries");

  await screen.findByRole("button", { name: /^Finance/ });
  const publicRegion = screen.getByRole("region", { name: "Public" });
  const collapse = screen.getByRole("button", { name: "Collapse all folders" });
  expect(collapse.hasAttribute("disabled")).toBe(true);

  await user.click(screen.getByRole("button", { name: "Expand all folders" }));

  expect(rowsOf(publicRegion)).toEqual([
    "Finance/",
    "Month end/",
    "Unpaid invoices",
    "Daily signups",
  ]);
  expect(screen.getByRole("button", { name: /^Month end/ }).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(screen.getByRole("button", { name: /^Scratch/ }).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(screen.getByRole("button", { name: "Expand all folders" }).hasAttribute("disabled")).toBe(
    true,
  );

  await user.click(collapse);

  expect(rowsOf(publicRegion)).toEqual(["Finance/", "Daily signups"]);
  expect(collapse.hasAttribute("disabled")).toBe(true);
});

test("makes a folder, choosing who sees it for good", async () => {
  let sent: unknown;
  server.use(
    http.post("/api/folders", async ({ request }) => {
      sent = createFolderRequest.parse(await request.json());
      return HttpResponse.json({ ...finance, id: "f-new", name: "Ops" }, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "New folder" }));
  const form = within(await screen.findByRole("form", { name: "New folder" }));
  await user.type(form.getByLabelText("Name"), "Ops");
  const make = form.getByRole("button", { name: "Make folder" });
  expect(make.hasAttribute("disabled")).toBe(true);
  await user.click(form.getByRole("radio", { name: /Public/ }));
  await user.click(make);

  const created = await screen.findByRole("button", { name: /^Ops/ });
  expect(screen.getByRole("region", { name: "Public" }).contains(created)).toBe(true);
  expect(sent).toEqual({ name: "Ops", kind: "query", scope: "public", parentId: null });
});

test("a viewer makes only private folders", async () => {
  server.use(http.get("/api/me", () => HttpResponse.json(viewer)));
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "New folder" }));
  const form = within(await screen.findByRole("form", { name: "New folder" }));

  expect(form.getByRole("radio", { name: /Public/ }).hasAttribute("disabled")).toBe(true);
  expect(form.getByText("Only editors and admins can make folders for everyone.")).toBeDefined();
});

test("makes a folder inside another, seen by whoever sees that one", async () => {
  let sent: unknown;
  server.use(
    http.post("/api/folders", async ({ request }) => {
      sent = createFolderRequest.parse(await request.json());
      return HttpResponse.json(
        { ...monthEnd, id: "f-new", name: "Audits", parentId: finance.id },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for folder Finance" }));
  await user.click(await screen.findByRole("menuitem", { name: "New folder inside" }));
  const form = within(await screen.findByRole("form", { name: "New folder" }));
  expect(form.queryByRole("radio")).toBeNull();
  await user.type(form.getByLabelText("Name"), "Audits");
  await user.click(form.getByRole("button", { name: "Make folder" }));

  // Finance opens to show it.
  expect(await screen.findByRole("button", { name: /^Audits/ })).toBeDefined();
  expect(sent).toEqual({ name: "Audits", kind: "query", scope: "public", parentId: finance.id });
});

test("renames a folder", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/folders/:id", async ({ request }) => {
      sent = updateFolderRequest.parse(await request.json());
      return HttpResponse.json({ ...scratch, name: "Drafts" });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for folder Scratch" }));
  await user.click(await screen.findByRole("menuitem", { name: "Rename" }));
  const form = within(await screen.findByRole("form", { name: "Rename Scratch" }));
  await user.clear(form.getByLabelText("Name"));
  await user.type(form.getByLabelText("Name"), "Drafts");
  await user.click(form.getByRole("button", { name: "Save" }));

  expect(await screen.findByRole("button", { name: /^Drafts/ })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Scratch/ })).toBeNull();
  expect(sent).toEqual({ name: "Drafts" });
});

test("moves a query into a folder of its scope, which opens to show it", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/saved-queries/:id", async ({ request }) => {
      sent = updateSavedQueryRequest.parse(await request.json());
      return HttpResponse.json({ ...open, folderId: scratch.id });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for Open orders" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move to folder…" }));
  const form = within(await screen.findByRole("form", { name: "Move Open orders" }));
  await user.click(form.getByRole("combobox", { name: "Folder" }));
  // Only the private folders, since it's private.
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Top level", "Scratch"]);
  await user.click(screen.getByRole("option", { name: "Scratch" }));
  await user.click(form.getByRole("button", { name: "Move" }));

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Private" }))).toEqual([
      "Scratch/",
      "Open orders",
    ]);
  });
  expect(screen.getByRole("button", { name: /^Scratch/ }).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(sent).toEqual({ folderId: scratch.id });
});

test("moves a folder, but not into itself or a folder inside it", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/folders/:id", async ({ request }) => {
      sent = updateFolderRequest.parse(await request.json());
      return HttpResponse.json({ ...monthEnd, parentId: null });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for folder Finance" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move to folder…" }));
  let form = within(await screen.findByRole("form", { name: "Move Finance" }));
  await user.click(form.getByRole("combobox", { name: "Folder" }));
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Top level"]);
  await user.keyboard("{Escape}");
  await user.keyboard("{Escape}");

  await user.click(screen.getByRole("button", { name: /^Finance/ }));
  await user.click(await screen.findByRole("button", { name: "Actions for folder Month end" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move to folder…" }));
  form = within(await screen.findByRole("form", { name: "Move Month end" }));
  await user.click(form.getByRole("combobox", { name: "Folder" }));
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Top level", "Finance"]);
  await user.click(screen.getByRole("option", { name: "Top level" }));
  await user.click(form.getByRole("button", { name: "Move" }));

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Public" }))).toEqual([
      "Finance/",
      "Month end/",
      "Daily signups",
      "Unpaid invoices",
    ]);
  });
  expect(sent).toEqual({ parentId: null });
});

// Drags the row `from` is in over `to`, and drops it there if it may go there, as a browser does:
// whether it may is whether the drag over it was let through.
function drag(from: HTMLElement, to: HTMLElement): boolean {
  const row = from.closest("tr");
  if (!row) throw new Error("It isn't in a row");
  const dataTransfer = new DataTransfer();
  fireEvent.dragStart(row, { dataTransfer });
  const allowed = !fireEvent.dragOver(to, { dataTransfer });
  if (allowed) fireEvent.drop(to, { dataTransfer });
  fireEvent.dragEnd(row, { dataTransfer });
  return allowed;
}

// A region's header row, which takes what's dropped on it to the top.
function headerOf(region: HTMLElement) {
  const [header] = within(region).getAllByRole("row");
  if (!header) throw new Error("It has no rows");
  return header;
}

test("drags a query into a folder of its scope, which opens to show it", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/saved-queries/:id", async ({ request }) => {
      sent = updateSavedQueryRequest.parse(await request.json());
      return HttpResponse.json({ ...open, folderId: scratch.id });
    }),
  );
  renderApp("/queries");
  const query = await screen.findByRole("link", { name: "Open orders" });

  // Not into a public folder, since it's private, nor to the top it's already at.
  expect(drag(query, screen.getByRole("button", { name: /^Finance/ }))).toBe(false);
  expect(drag(query, headerOf(screen.getByRole("region", { name: "Private" })))).toBe(false);
  expect(drag(query, screen.getByRole("button", { name: /^Scratch/ }))).toBe(true);

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Private" }))).toEqual([
      "Scratch/",
      "Open orders",
    ]);
  });
  expect(screen.getByRole("button", { name: /^Scratch/ }).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(sent).toEqual({ folderId: scratch.id });
});

test("drags a query onto another, into the folder that one's in", async () => {
  withUnpaidInFinance();
  const sent: unknown[] = [];
  server.use(
    http.patch("/api/saved-queries/:id", async ({ params, request }) => {
      const changes = updateSavedQueryRequest.parse(await request.json());
      sent.push(changes);
      const query = [daily, unpaid].find((q) => q?.id === params.id);
      return HttpResponse.json({ ...query, ...changes });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");
  await user.click(await screen.findByRole("button", { name: /^Finance/ }));
  const publicRegion = screen.getByRole("region", { name: "Public" });

  // Unpaid invoices is in Finance, so it goes to the top beside Daily signups.
  expect(
    drag(
      screen.getByRole("link", { name: "Unpaid invoices" }),
      screen.getByRole("link", { name: "Daily signups" }),
    ),
  ).toBe(true);
  await waitFor(() => {
    expect(rowsOf(publicRegion)).toEqual([
      "Finance/",
      "Month end/",
      "Daily signups",
      "Unpaid invoices",
    ]);
  });

  // Daily signups is at the top already, so beside Unpaid invoices or on the header it can't go.
  expect(
    drag(
      screen.getByRole("link", { name: "Daily signups" }),
      screen.getByRole("link", { name: "Unpaid invoices" }),
    ),
  ).toBe(false);
  expect(drag(screen.getByRole("link", { name: "Daily signups" }), headerOf(publicRegion))).toBe(
    false,
  );
  expect(
    drag(
      screen.getByRole("link", { name: "Daily signups" }),
      screen.getByRole("button", { name: /^Month end/ }),
    ),
  ).toBe(true);

  await waitFor(() => {
    expect(rowsOf(publicRegion)).toEqual([
      "Finance/",
      "Month end/",
      "Daily signups",
      "Unpaid invoices",
    ]);
  });
  expect(screen.getByRole("button", { name: /^Month end/ }).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(sent).toEqual([{ folderId: null }, { folderId: monthEnd.id }]);
});

test("drags a folder, but not into itself or a folder inside it", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/folders/:id", async ({ request }) => {
      sent = updateFolderRequest.parse(await request.json());
      return HttpResponse.json({ ...monthEnd, parentId: null });
    }),
  );
  const user = userEvent.setup();
  renderApp("/queries");
  const financeToggle = await screen.findByRole("button", { name: /^Finance/ });
  await user.click(financeToggle);
  const monthEndToggle = screen.getByRole("button", { name: /^Month end/ });

  expect(drag(financeToggle, monthEndToggle)).toBe(false);
  expect(drag(financeToggle, financeToggle)).toBe(false);
  expect(drag(monthEndToggle, headerOf(screen.getByRole("region", { name: "Public" })))).toBe(true);

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Public" }))).toEqual([
      "Finance/",
      "Month end/",
      "Daily signups",
      "Unpaid invoices",
    ]);
  });
  expect(sent).toEqual({ parentId: null });
});

test("says why a dragged query couldn't be moved", async () => {
  server.use(
    http.patch("/api/saved-queries/:id", () =>
      HttpResponse.json({ error: "That folder is gone" }, { status: 404 }),
    ),
  );
  renderApp("/queries");

  drag(
    await screen.findByRole("link", { name: "Open orders" }),
    screen.getByRole("button", { name: /^Scratch/ }),
  );

  expect((await screen.findByRole("alert")).textContent).toBe(
    "Couldn't move Open orders: That folder is gone",
  );
});

test("drags only what its user can change", async () => {
  server.use(
    http.get("/api/me", () => HttpResponse.json(viewer)),
    http.get("/api/folders", () =>
      HttpResponse.json({ folders: [{ ...finance, canEdit: false }, scratch] }),
    ),
    http.get("/api/saved-queries", () =>
      HttpResponse.json({ savedQueries: [{ ...daily, canEdit: false }, open] }),
    ),
  );
  renderApp("/queries");

  const draggable = (element: HTMLElement) => element.closest("tr")?.getAttribute("draggable");
  expect(draggable(await screen.findByRole("link", { name: "Daily signups" }))).toBeNull();
  expect(draggable(screen.getByRole("button", { name: /^Finance/ }))).toBeNull();
  expect(draggable(screen.getByRole("button", { name: /^Scratch/ }))).toBe("true");
});

test("drags dashboards into folders of dashboards", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/dashboards/:id", async ({ request, params }) => {
      sent = updateDashboardRequest.parse(await request.json());
      return HttpResponse.json({
        id: params.id,
        name: "Shop overview",
        description: null,
        scope: "public",
        itemCount: 0,
        refreshMinutes: null,
        folderId: teams.id,
        owner: null,
        canEdit: true,
        createdAt: "2026-01-08T09:00:00.000Z",
        updatedAt: "2026-01-08T09:00:00.000Z",
        items: [],
      });
    }),
  );
  renderApp("/dashboards");

  expect(
    drag(
      await screen.findByRole("link", { name: "Shop overview" }),
      screen.getByRole("button", { name: /^Teams/ }),
    ),
  ).toBe(true);

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Public" }))).toEqual([
      "Teams/",
      "Shop overview",
    ]);
  });
  expect(sent).toEqual({ folderId: teams.id });
});

test("deletes only an empty folder", async () => {
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for folder Finance" }));
  const refused = await screen.findByRole("menuitem", { name: "Delete (empty it first)" });
  expect(refused.getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Escape}");

  await user.click(screen.getByRole("button", { name: "Actions for folder Scratch" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  await user.click(dialog.getByRole("button", { name: "Delete" }));

  await waitFor(() => {
    expect(screen.queryByRole("button", { name: /^Scratch/ })).toBeNull();
  });
});

test("says why a folder couldn't be deleted", async () => {
  server.use(
    http.delete("/api/folders/:id", () =>
      HttpResponse.json(
        { error: "Only an empty folder can be deleted: move what's in it out first" },
        { status: 409 },
      ),
    ),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "Actions for folder Scratch" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  await user.click(dialog.getByRole("button", { name: "Delete" }));

  expect((await dialog.findByRole("alert")).textContent).toContain("Only an empty folder");
});

test("offers no changes to a folder its user can't change", async () => {
  server.use(
    http.get("/api/me", () => HttpResponse.json(viewer)),
    http.get("/api/folders", () =>
      HttpResponse.json({ folders: [{ ...finance, canEdit: false }] }),
    ),
  );
  renderApp("/queries");

  expect(await screen.findByRole("button", { name: /^Finance/ })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Actions for folder Finance" })).toBeNull();
});

test("says a query leaves its folder when who sees it changes", async () => {
  server.use(
    http.get("/api/saved-queries", () =>
      HttpResponse.json({ savedQueries: [{ ...open, folderId: scratch.id }] }),
    ),
  );
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: /^Scratch/ }));
  await user.click(await screen.findByRole("button", { name: "Actions for Open orders" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit details" }));
  const form = within(await screen.findByRole("form", { name: "Edit Open orders" }));
  expect(form.queryByText(/moves out of its folder/)).toBeNull();
  await user.click(form.getByRole("switch", { name: "Share with everyone" }));

  expect(form.getByText("It moves out of its folder, to the top.")).toBeDefined();
});

test("files dashboards in folders of dashboards", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/dashboards/:id", async ({ request, params }) => {
      sent = updateDashboardRequest.parse(await request.json());
      return HttpResponse.json({
        id: params.id,
        name: "Shop overview",
        description: null,
        scope: "public",
        itemCount: 0,
        refreshMinutes: null,
        folderId: teams.id,
        owner: null,
        canEdit: true,
        createdAt: "2026-01-08T09:00:00.000Z",
        updatedAt: "2026-01-08T09:00:00.000Z",
        items: [],
      });
    }),
  );
  const user = userEvent.setup();
  renderApp("/dashboards");

  // Only folders of dashboards: Teams, not Finance.
  expect(await screen.findByRole("button", { name: /^Teams/ })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Finance/ })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Actions for Shop overview" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move to folder…" }));
  const form = within(await screen.findByRole("form", { name: "Move Shop overview" }));
  await user.click(form.getByRole("combobox", { name: "Folder" }));
  await user.click(await screen.findByRole("option", { name: "Teams" }));
  await user.click(form.getByRole("button", { name: "Move" }));

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Public" }))).toEqual([
      "Teams/",
      "Shop overview",
    ]);
  });
  expect(sent).toEqual({ folderId: teams.id });
});

test("offers no move where there's nowhere to go", async () => {
  const user = userEvent.setup();
  renderApp("/dashboards");

  // There's no folder of private dashboards.
  await user.click(await screen.findByRole("button", { name: "Actions for Weekly review" }));

  expect(await screen.findByRole("menuitem", { name: "Edit details" })).toBeDefined();
  expect(screen.queryByRole("menuitem", { name: "Move to folder…" })).toBeNull();
});

test("files alerts in folders of alerts", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/alerts/:id", async ({ request }) => {
      sent = updateAlertRequest.parse(await request.json());
      return HttpResponse.json({ ...unpaidAlert, folderId: billing.id });
    }),
  );
  const user = userEvent.setup();
  renderApp("/alerts");

  // Only folders of alerts: Billing, not Finance or Teams.
  expect(await screen.findByRole("button", { name: /^Billing/ })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Finance/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Teams/ })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Actions for Unpaid invoices" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move to folder…" }));
  const form = within(await screen.findByRole("form", { name: "Move Unpaid invoices" }));
  await user.click(form.getByRole("combobox", { name: "Folder" }));
  await user.click(await screen.findByRole("option", { name: "Billing" }));
  await user.click(form.getByRole("button", { name: "Move" }));

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Public" }))).toEqual([
      "Billing/",
      "Unpaid invoices",
    ]);
  });
  expect(sent).toEqual({ folderId: billing.id });
});

test("drags alerts into folders of alerts", async () => {
  let sent: unknown;
  server.use(
    http.patch("/api/alerts/:id", async ({ request }) => {
      sent = updateAlertRequest.parse(await request.json());
      return HttpResponse.json({ ...unpaidAlert, folderId: billing.id });
    }),
  );
  renderApp("/alerts");

  expect(
    drag(
      await screen.findByText("Unpaid invoices", { selector: "p" }),
      screen.getByRole("button", { name: /^Billing/ }),
    ),
  ).toBe(true);

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Public" }))).toEqual([
      "Billing/",
      "Unpaid invoices",
    ]);
  });
  expect(sent).toEqual({ folderId: billing.id });
});

test("makes a folder of alerts", async () => {
  let sent: unknown;
  server.use(
    http.post("/api/folders", async ({ request }) => {
      sent = createFolderRequest.parse(await request.json());
      return HttpResponse.json(
        { ...billing, id: "0199a1b2-0000-7000-8000-0000000000f9", name: "On call" },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();
  renderApp("/alerts");

  await user.click(await screen.findByRole("button", { name: "New folder" }));
  const form = within(await screen.findByRole("form", { name: "New folder" }));
  await user.type(form.getByLabelText("Name"), "On call");
  await user.click(form.getByRole("radio", { name: /Public/ }));
  await user.click(form.getByRole("button", { name: "Make folder" }));

  const created = await screen.findByRole("button", { name: /^On call/ });
  expect(screen.getByRole("region", { name: "Public" }).contains(created)).toBe(true);
  expect(sent).toEqual({ name: "On call", kind: "alert", scope: "public", parentId: null });
});

test("says an alert leaves its folder when who sees it changes", async () => {
  server.use(
    http.get("/api/alerts", () =>
      HttpResponse.json({ alerts: [{ ...signups, folderId: billing.id, scope: "public" }] }),
    ),
  );
  const user = userEvent.setup();
  renderApp("/alerts");

  await user.click(await screen.findByRole("button", { name: /^Billing/ }));
  await user.click(await screen.findByRole("button", { name: "Actions for New signups" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
  const form = within(await screen.findByRole("form", { name: "Edit New signups" }));
  expect(form.queryByText(/moves out of its folder/)).toBeNull();
  await user.click(form.getByRole("switch", { name: "Share with everyone" }));

  expect(form.getByText("It moves out of its folder, to the top.")).toBeDefined();
});
