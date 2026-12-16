import { http, HttpResponse } from "msw";
import { fn } from "storybook/test";

import preview from "../../.storybook/preview";
import { admin, dashboardSummaries, folders, viewer } from "../../test/fixtures";
import { OPEN_FOLDERS_STORAGE_KEY } from "../folders/useFolders";
import { NewDashboardDialog } from "./DashboardDialogs";
import { DashboardsPage } from "./DashboardsPage";

const meta = preview.meta({
  title: "Dashboards/DashboardsPage",
  component: DashboardsPage,
  args: { user: admin },
});

export const Default = meta.story();

export const Empty = meta.story({
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/dashboards", () => HttpResponse.json({ dashboards: [] })),
      http.get("/api/folders", () => HttpResponse.json({ folders: [] })),
    );
  },
});

// Shop overview in the Teams folder, open.
export const InFolders = meta.story({
  beforeEach({ msw }) {
    localStorage.setItem(OPEN_FOLDERS_STORAGE_KEY, JSON.stringify([folders[3]?.id]));
    msw.use(
      http.get("/api/dashboards", () =>
        HttpResponse.json({
          dashboards: dashboardSummaries.map((d) =>
            d.scope === "global" ? { ...d, folderId: folders[3]?.id ?? null } : d,
          ),
        }),
      ),
    );
    return () => {
      localStorage.removeItem(OPEN_FOLDERS_STORAGE_KEY);
    };
  },
});

// A viewer can change only their own dashboards, here none.
export const ForAViewer = meta.story({
  args: { user: viewer },
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/dashboards", () =>
        HttpResponse.json({
          dashboards: dashboardSummaries
            .filter((d) => d.scope === "global")
            .map((d) => ({ ...d, canEdit: false })),
        }),
      ),
    );
  },
});

export const CouldNotLoad = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/dashboards", () => HttpResponse.error()));
  },
});

export const NewDialog = meta.story({
  render: () => <NewDashboardDialog user={admin} onOpenChange={fn()} onCreated={fn()} />,
});
