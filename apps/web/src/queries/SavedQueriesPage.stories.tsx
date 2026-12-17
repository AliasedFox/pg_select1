import { http, HttpResponse } from "msw";
import { fn } from "storybook/test";

import preview from "../../.storybook/preview";
import { admin, folders, multiDatabaseQuery, savedQueries, viewer } from "../../test/fixtures";
import { OPEN_FOLDERS_STORAGE_KEY } from "../folders/useFolders";
import { SavedQueriesPage } from "./SavedQueriesPage";
import { SaveQueryDialog } from "./SavedQueryDialogs";
import { SavedQueryHistoryDialog } from "./SavedQueryHistoryDialog";

const meta = preview.meta({
  title: "Queries/SavedQueriesPage",
  component: SavedQueriesPage,
  args: { user: admin },
});

export const Default = meta.story();

export const Empty = meta.story({
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/saved-queries", () => HttpResponse.json({ savedQueries: [] })),
      http.get("/api/folders", () => HttpResponse.json({ folders: [] })),
    );
  },
});

// Unpaid invoices in Finance, open, with Month end in it too.
export const InFolders = meta.story({
  beforeEach({ msw }) {
    const [finance] = folders;
    localStorage.setItem(OPEN_FOLDERS_STORAGE_KEY, JSON.stringify([finance?.id]));
    msw.use(
      http.get("/api/saved-queries", () =>
        HttpResponse.json({
          savedQueries: savedQueries.map((q) =>
            q.name === "Unpaid invoices" ? { ...q, folderId: finance?.id ?? null } : q,
          ),
        }),
      ),
    );
    return () => {
      localStorage.removeItem(OPEN_FOLDERS_STORAGE_KEY);
    };
  },
});

// Each query's result shown its own way: as a line chart, a number and a table.
export const ShownAs = meta.story({
  beforeEach({ msw }) {
    const [daily, open, unpaid] = savedQueries;
    msw.use(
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
  },
});

// A viewer can change only their own queries, here none.
export const ForAViewer = meta.story({
  args: { user: viewer },
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/saved-queries", () =>
        HttpResponse.json({
          savedQueries: savedQueries
            .filter((q) => q.scope === "public")
            .map((q) => ({ ...q, canEdit: false })),
        }),
      ),
    );
  },
});

// With a multi-database query, which runs on every database rather than one of its own.
export const WithMultiDatabase = meta.story({
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/saved-queries", () =>
        HttpResponse.json({
          savedQueries: [...savedQueries, multiDatabaseQuery].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        }),
      ),
    );
  },
});

export const CouldNotLoad = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/saved-queries", () => HttpResponse.error()));
  },
});

export const SaveDialog = meta.story({
  render: () => (
    <SaveQueryDialog
      user={admin}
      sql="select 1"
      on="0199a1b2-0000-7000-8000-0000000000c2"
      display={{ type: "table" }}
      onOpenChange={fn()}
      onSaved={fn()}
    />
  ),
});

export const SaveDialogForAViewer = meta.story({
  render: () => (
    <SaveQueryDialog
      user={viewer}
      sql="select 1"
      on="0199a1b2-0000-7000-8000-0000000000c2"
      display={{ type: "table" }}
      onOpenChange={fn()}
      onSaved={fn()}
    />
  ),
});

// Daily signups' history: its older SQL can be restored.
export const HistoryDialog = meta.story({
  render: () => (
    <SavedQueryHistoryDialog
      user={admin}
      query={savedQueries[0]!}
      onOpenChange={fn()}
      onRestored={fn()}
    />
  ),
});

export const HistoryDialogForAViewer = meta.story({
  render: () => (
    <SavedQueryHistoryDialog
      user={viewer}
      query={{ ...savedQueries[0]!, canEdit: false }}
      onOpenChange={fn()}
      onRestored={fn()}
    />
  ),
});
