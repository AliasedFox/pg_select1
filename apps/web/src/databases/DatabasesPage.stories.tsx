import { http, HttpResponse } from "msw";
import { fn } from "storybook/test";

import preview from "../../.storybook/preview";
import { databases } from "../../test/fixtures";
import { EditDatabaseDialog } from "./DatabaseDialogs";
import { DatabasesPage } from "./DatabasesPage";

const meta = preview.meta({
  title: "Databases/DatabasesPage",
  component: DatabasesPage,
});

export const Default = meta.story();

export const NoDatabases = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/databases", () => HttpResponse.json({ databases: [] })));
  },
});

export const CouldNotLoad = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/databases", () => HttpResponse.error()));
  },
});

export const EditDatabase = meta.story({
  render: () => <EditDatabaseDialog database={databases[0]!} onOpenChange={fn()} onSaved={fn()} />,
});

export const TestFails = meta.story({
  beforeEach({ msw }) {
    msw.use(
      http.post("/api/databases/test", () =>
        HttpResponse.json({ ok: false, error: "Nothing is accepting connections at db:5432" }),
      ),
    );
  },
  render: () => <EditDatabaseDialog database={databases[0]!} onOpenChange={fn()} onSaved={fn()} />,
});
