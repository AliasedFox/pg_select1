import { http, HttpResponse } from "msw";

import preview from "../../.storybook/preview";
import { unread } from "../../test/fixtures";
import { ActivityLink } from "./ActivityLink";

const meta = preview.meta({
  title: "Alerts/ActivityLink",
  component: ActivityLink,
  decorators: [
    (Story) => (
      <div className="flex justify-end">
        <Story />
      </div>
    ),
  ],
});

export const Default = meta.story({ args: { current: false } });

export const ManyNew = meta.story({
  args: { current: false },
  beforeEach({ msw }) {
    msw.use(
      http.get("/api/alert-events/unread", () => HttpResponse.json({ ...unread, count: 100 })),
    );
  },
});

export const NothingNew = meta.story({
  args: { current: false },
  beforeEach({ msw }) {
    msw.use(http.get("/api/alert-events/unread", () => HttpResponse.json({ ...unread, count: 0 })));
  },
});

export const OnTheActivityPage = meta.story({ args: { current: true } });
