import { expect, test } from "bun:test";

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { unread } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

test("counts the activity that's new since the user last looked", async () => {
  renderApp("/explore");

  const bell = await screen.findByRole("link", { name: "Activity, 1 new" });
  expect(bell.textContent).toBe("1");
});

test("counts no more than 99, and a plus past it", async () => {
  server.use(
    http.get("/api/alert-events/unread", () => HttpResponse.json({ ...unread, count: 100 })),
  );
  renderApp("/explore");

  const bell = await screen.findByRole("link", { name: "Activity, 99+ new" });
  expect(bell.textContent).toBe("99+");
});

test("shows no count when there's nothing new", async () => {
  server.use(
    http.get("/api/alert-events/unread", () => HttpResponse.json({ ...unread, count: 0 })),
  );
  renderApp("/explore");

  expect(await screen.findByRole("link", { name: "Activity" })).toBeDefined();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getByRole("link", { name: "Activity" }).textContent).toBe("");
});

test("drops the count once the activity page has shown what's new", async () => {
  const user = userEvent.setup();
  // Nothing's new once the page has said it was seen.
  let count = 1;
  server.use(
    http.get("/api/alert-events/unread", () => HttpResponse.json({ ...unread, count })),
    http.post("/api/alert-events/seen", () => {
      count = 0;
      return HttpResponse.json({ ...unread, count });
    }),
  );
  renderApp("/explore");

  await user.click(await screen.findByRole("link", { name: "Activity, 1 new" }));
  await screen.findByText("New");
  // Gone from the bell on the page, and still gone once it's left.
  expect(screen.getByRole("link", { name: "Activity" }).textContent).toBe("");
  await waitFor(() => {
    expect(count).toBe(0);
  });
  await user.click(screen.getAllByRole("link", { name: "Explore" })[0]!);
  await waitFor(() => {
    expect(window.location.pathname).toBe("/explore");
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getByRole("link", { name: "Activity" }).textContent).toBe("");
});
