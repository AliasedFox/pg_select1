import { lt } from "drizzle-orm";

import { db } from "../../db";
import type { Job } from "../../job";
import { sessions, verifications } from "../../schema";

/**
 * Deletes the sessions and set-password links that have expired. Better Auth refuses them
 * already, but deletes an expired session only if its browser comes back, so a session would
 * otherwise keep its IP address and user agent forever.
 */
export async function deleteExpiredSignIns(): Promise<void> {
  const now = new Date();
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(verifications).where(lt(verifications.expiresAt, now));
}

/** Deletes expired sessions and set-password links every night, at 03:00 UTC. */
export const deleteExpiredSignInsJob: Job = {
  name: "user-delete-expired-sign-ins",
  schedule: "0 3 * * *",
  handler: deleteExpiredSignIns,
};
