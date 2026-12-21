import { expect, test } from "bun:test";

import { CATALOG_REFRESH_MINUTES } from "@pg_select1/shared";

import { catalogRefreshDue } from "./catalog";

const at = (time: string) => new Date(`2026-12-21T${time}Z`);

test("the catalog is due on the checks that fall on its interval since midnight UTC", () => {
  expect(catalogRefreshDue(at("10:15:00"), 15)).toBe(true);
  expect(catalogRefreshDue(at("10:15:00"), 60)).toBe(false);
  expect(catalogRefreshDue(at("10:00:00"), 60)).toBe(true);
  expect(catalogRefreshDue(at("10:00:00"), 240)).toBe(false);
  expect(catalogRefreshDue(at("08:00:00"), 240)).toBe(true);
  expect(catalogRefreshDue(at("08:00:00"), 1440)).toBe(false);
  expect(catalogRefreshDue(at("00:00:00"), 1440)).toBe(true);
});

test("a check that runs a few minutes late keeps to its slot", () => {
  expect(catalogRefreshDue(at("10:03:20"), 60)).toBe(true);
  expect(catalogRefreshDue(at("10:18:00"), 60)).toBe(false);
  expect(catalogRefreshDue(at("00:06:59"), 1440)).toBe(true);
  // Just before midnight is the closest check to it.
  expect(catalogRefreshDue(at("23:58:00"), 1440)).toBe(true);
});

test("every interval an admin can pick is due on some of the checks, every 15 minutes", () => {
  for (const minutes of CATALOG_REFRESH_MINUTES) {
    const due = Array.from({ length: 96 }, (_, i) =>
      catalogRefreshDue(new Date(Date.UTC(2026, 11, 21, 0, i * 15)), minutes),
    ).filter(Boolean).length;
    expect(due).toBe(1440 / minutes);
  }
});
