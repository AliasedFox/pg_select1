import { http, HttpResponse } from "msw";

import preview from "../../.storybook/preview";
import { manyAlertEvents } from "../../test/fixtures";
import { ActivityPage } from "./ActivityPage";

const meta = preview.meta({
  title: "Alerts/ActivityPage",
  component: ActivityPage,
});

export const Default = meta.story();

export const ManyEvents = meta.story({
  beforeEach({ msw }) {
    msw.use(manyAlertEvents(450));
  },
});

export const Empty = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/alert-events", () => HttpResponse.json({ events: [], next: null })));
  },
});

export const CouldNotLoad = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/alert-events", () => HttpResponse.error()));
  },
});
