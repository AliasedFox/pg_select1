import { expect, test } from "bun:test";

import { screen } from "@testing-library/react";

import { signedOut } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

test("points to AliasedFox's open roles and the issues on GitHub from Careers", async () => {
  renderApp("/careers");

  expect(await screen.findByRole("heading", { level: 1, name: "Careers" })).toBeDefined();
  expect(screen.getByRole("link", { name: /See open roles/ }).getAttribute("href")).toBe(
    "https://aliasedfox.com",
  );
  expect(screen.getByRole("link", { name: /See issues on GitHub/ }).getAttribute("href")).toBe(
    "https://github.com/AliasedFox/pg_select1/issues",
  );
});

test("opens Careers signed out too", async () => {
  server.use(signedOut);
  renderApp("/careers");

  expect(await screen.findByRole("heading", { level: 1, name: "Careers" })).toBeDefined();
  expect(screen.getByRole("link", { name: /See open roles/ })).toBeDefined();
});
