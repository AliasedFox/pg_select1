import { expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import { request, signedInAs } from "../../../test/api";
import { db } from "../../db";
import { sessions, verifications } from "../../schema";
import { deleteExpiredSignIns } from "./housekeeping";
import { createSetPasswordLink } from "./service";

test("deleteExpiredSignIns deletes expired sessions and links, and keeps the rest", async () => {
  const gone = await signedInAs("viewer");
  const kept = await signedInAs("viewer");
  const past = new Date(Date.now() - 1000);
  await db.update(sessions).set({ expiresAt: past }).where(eq(sessions.userId, gone.id));
  await createSetPasswordLink(gone.id);
  await db.update(verifications).set({ expiresAt: past }).where(eq(verifications.value, gone.id));
  await createSetPasswordLink(kept.id);

  await deleteExpiredSignIns();

  expect(await db.query.sessions.findMany({ where: { userId: gone.id } })).toEqual([]);
  expect(await db.query.verifications.findMany({ where: { value: gone.id } })).toEqual([]);
  expect(await db.query.sessions.findMany({ where: { userId: kept.id } })).toHaveLength(1);
  expect(await db.query.verifications.findMany({ where: { value: kept.id } })).toHaveLength(1);
  expect((await request("/api/me", { headers: { cookie: kept.cookie } })).status).toBe(200);
});
