import { http, HttpResponse } from "msw";

import preview from "../../.storybook/preview";
import { ActivityPage } from "./ActivityPage";

const meta = preview.meta({
  title: "Alerts/ActivityPage",
  component: ActivityPage,
});

export const Default = meta.story();

export const Empty = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/alert-events", () => HttpResponse.json({ events: [] })));
  },
});

export const CouldNotLoad = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/alert-events", () => HttpResponse.error()));
  },
});
