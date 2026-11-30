import { expect, test } from "bun:test";

import { screen, within } from "@testing-library/react";

import { signedOut } from "../../test/fixtures";
import { renderApp } from "../../test/render";
import { server } from "../../test/server";

test("answers common questions on the FAQ", async () => {
  renderApp("/faq");

  expect(await screen.findByRole("heading", { level: 1, name: "FAQ" })).toBeDefined();
  expect(screen.getByText("Is it safe to point at production?")).toBeDefined();
});

test("points to the issues on GitHub and to support's email from Support", async () => {
  renderApp("/support");

  expect(await screen.findByRole("heading", { level: 1, name: "Support" })).toBeDefined();
  // The footer links to the issues too, so look only in the page.
  const page = within(screen.getByRole("main"));
  expect(page.getByRole("link", { name: /See issues on GitHub/ }).getAttribute("href")).toBe(
    "https://github.com/AliasedFox/pg_select1/issues",
  );
  expect(page.getByRole("link", { name: "select1@aliasedfox.com" }).getAttribute("href")).toBe(
    "mailto:select1@aliasedfox.com",
  );
});

test("points to the source on GitHub and AliasedFox from About", async () => {
  renderApp("/about");

  expect(await screen.findByRole("heading", { level: 1, name: "About pg_select1" })).toBeDefined();
  // The footer links to both too, so look only in the page.
  const page = within(screen.getByRole("main"));
  expect(page.getByRole("link", { name: /Source on GitHub/ }).getAttribute("href")).toBe(
    "https://github.com/AliasedFox/pg_select1",
  );
  expect(page.getByRole("link", { name: /AliasedFox/ }).getAttribute("href")).toBe(
    "https://aliasedfox.com",
  );
});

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
