import { http, HttpResponse } from "msw";
import { expect, userEvent, waitFor, within } from "storybook/test";

import preview from "../../.storybook/preview";
import { ActivityMenu } from "./ActivityMenu";

const meta = preview.meta({
  title: "Alerts/ActivityMenu",
  component: ActivityMenu,
  decorators: [
    (Story) => (
      <div className="flex justify-end">
        <Story />
      </div>
    ),
  ],
});

export const Closed = meta.story();

export const Open = meta.story({
  async play({ canvasElement }) {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Activity" }));
    const menu = await within(document.body).findByRole("menu");
    // It fades in.
    await waitFor(() => expect(menu).toBeVisible());
  },
});

export const OpenWithNothingYet = meta.story({
  beforeEach({ msw }) {
    msw.use(http.get("/api/alert-events", () => HttpResponse.json({ events: [] })));
  },
  async play({ canvasElement }) {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Activity" }));
    const menu = await within(document.body).findByRole("menu");
    // It fades in.
    await waitFor(() => expect(menu).toBeVisible());
  },
});
