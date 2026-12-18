import { http, HttpResponse } from "msw";
import { fn } from "storybook/test";

import preview from "../../.storybook/preview";
import { admin, alerts, savedQueries, viewer } from "../../test/fixtures";
import { EditAlertDialog, NewAlertDialog } from "./AlertDialogs";
import { AlertsPage } from "./AlertsPage";

const [signups] = alerts;
if (!signups) throw new Error("The fixtures have no alerts");

const meta = preview.meta({
  title: "Alerts/AlertsPage",
  component: AlertsPage,
  args: { user: admin },
});

export const Default = meta.story();

export const Empty = meta.story({
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/alerts", () => HttpResponse.json({ alerts: [] })),
      http.get("/api/alert-events", () => HttpResponse.json({ events: [] })),
    );
  },
});

// One alert of each state: triggered, fine, failed and not run yet.
export const EveryState = meta.story({
  beforeEach({ msw }) {
    const [, invoices] = alerts;
    if (!invoices) return;
    msw.use(
      http.get("/api/alerts", () =>
        HttpResponse.json({
          alerts: [
            signups,
            invoices,
            {
              ...signups,
              id: "0199a1b2-0000-7000-8000-000000000203",
              name: "Open orders",
              state: "ok",
            },
            {
              ...signups,
              id: "0199a1b2-0000-7000-8000-000000000204",
              name: "Stuck shipments",
              triggerWhen: "empty",
              intervalMinutes: 60,
              state: null,
              lastRunAt: null,
            },
          ],
        }),
      ),
    );
  },
});

// A viewer can change only their own alerts, here none.
export const ForAViewer = meta.story({
  args: { user: viewer },
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/alerts", () =>
        HttpResponse.json({
          alerts: alerts.filter((a) => a.scope === "public").map((a) => ({ ...a, canEdit: false })),
        }),
      ),
    );
  },
});

export const CouldNotLoad = meta.story({
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/alerts", () => HttpResponse.error()),
      http.get("/api/alert-events", () => HttpResponse.error()),
    );
  },
});

export const NewDialog = meta.story({
  render: () => (
    <NewAlertDialog
      user={admin}
      queries={{ kind: "loaded", value: savedQueries }}
      onOpenChange={fn()}
      onCreated={fn()}
    />
  ),
});

export const EditDialog = meta.story({
  render: () => (
    <EditAlertDialog
      user={admin}
      alert={signups}
      queries={{ kind: "loaded", value: savedQueries }}
      onOpenChange={fn()}
      onSaved={fn()}
    />
  ),
});
