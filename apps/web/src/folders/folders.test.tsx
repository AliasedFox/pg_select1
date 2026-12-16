import { expect, test } from "bun:test";

import {
  createFolderRequest,
  type Folder,
  updateDashboardRequest,
  updateFolderRequest,
  updateSavedQueryRequest,
} from "@pg_select1/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { folders, savedQueries, viewer } from "../../test/fixtures";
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
const [daily, open, unpaid] = savedQueries;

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

// The names of a region's rows, in order, each folder's with a slash.
function rowsOf(region: HTMLElement) {
  return within(region)
    .getAllByRole("row")
    .slice(1)
    .map((row) => {
      const toggle = row.querySelector("td")?.querySelector("button[aria-expanded]");
      // A folder's name is the text of its toggle, past its icons and before its count.
      const name = [...(toggle?.childNodes ?? [])].find((n) => n.nodeType === Node.TEXT_NODE);
      if (toggle) return `${name?.textContent ?? ""}/`;
      return within(row).getByRole("link").textContent;
    });
}

test("lists folders before queries, and opens one to show what's in it", async () => {
  withUnpaidInFinance();
  const user = userEvent.setup();
  renderApp("/queries");

  const toggle = await screen.findByRole("button", { name: /^Finance/ });
  const global = screen.getByRole("region", { name: "Global" });
  expect(rowsOf(global)).toEqual(["Finance/", "Daily signups"]);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.textContent).toContain("2");

  await user.click(toggle);

  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(rowsOf(global)).toEqual(["Finance/", "Month end/", "Unpaid invoices", "Daily signups"]);
  expect(rowsOf(screen.getByRole("region", { name: "Personal" }))).toEqual([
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
  const global = screen.getByRole("region", { name: "Global" });
  const collapse = screen.getByRole("button", { name: "Collapse all folders" });
  expect(collapse.hasAttribute("disabled")).toBe(true);

  await user.click(screen.getByRole("button", { name: "Expand all folders" }));

  expect(rowsOf(global)).toEqual(["Finance/", "Month end/", "Unpaid invoices", "Daily signups"]);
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

  expect(rowsOf(global)).toEqual(["Finance/", "Daily signups"]);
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
  await user.click(form.getByRole("radio", { name: /Global/ }));
  await user.click(make);

  const created = await screen.findByRole("button", { name: /^Ops/ });
  expect(screen.getByRole("region", { name: "Global" }).contains(created)).toBe(true);
  expect(sent).toEqual({ name: "Ops", kind: "query", scope: "global", parentId: null });
});

test("a viewer makes only personal folders", async () => {
  server.use(http.get("/api/me", () => HttpResponse.json(viewer)));
  const user = userEvent.setup();
  renderApp("/queries");

  await user.click(await screen.findByRole("button", { name: "New folder" }));
  const form = within(await screen.findByRole("form", { name: "New folder" }));

  expect(form.getByRole("radio", { name: /Global/ }).hasAttribute("disabled")).toBe(true);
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
  expect(sent).toEqual({ name: "Audits", kind: "query", scope: "global", parentId: finance.id });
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
  // Only the personal folders, since it's personal.
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Top level", "Scratch"]);
  await user.click(screen.getByRole("option", { name: "Scratch" }));
  await user.click(form.getByRole("button", { name: "Move" }));

  await waitFor(() => {
    expect(rowsOf(screen.getByRole("region", { name: "Personal" }))).toEqual([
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
    expect(rowsOf(screen.getByRole("region", { name: "Global" }))).toEqual([
      "Finance/",
      "Month end/",
      "Daily signups",
      "Unpaid invoices",
    ]);
  });
  expect(sent).toEqual({ parentId: null });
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
        scope: "global",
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
    expect(rowsOf(screen.getByRole("region", { name: "Global" }))).toEqual([
      "Teams/",
      "Shop overview",
    ]);
  });
  expect(sent).toEqual({ folderId: teams.id });
});

test("offers no move where there's nowhere to go", async () => {
  const user = userEvent.setup();
  renderApp("/dashboards");

  // There's no folder of personal dashboards.
  await user.click(await screen.findByRole("button", { name: "Actions for Weekly review" }));

  expect(await screen.findByRole("menuitem", { name: "Edit details" })).toBeDefined();
  expect(screen.queryByRole("menuitem", { name: "Move to folder…" })).toBeNull();
});
