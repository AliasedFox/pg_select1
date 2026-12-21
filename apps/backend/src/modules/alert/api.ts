import {
  ALERT_EVENT_LIMIT,
  createAlertRequest,
  markActivitySeenRequest,
  updateAlertRequest,
} from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import {
  createAlert,
  deleteAlert,
  getAlert,
  getUnreadActivity,
  alertEventCursor,
  listAlertEvents,
  listAlerts,
  markActivitySeen,
  updateAlert,
} from "./service";

const alertId = z.uuid({ message: "There's no such alert" });

const alertParams = z.object({ id: alertId });

const listQuery = z.object({
  savedQueryId: z.uuid({ message: "There's no such saved query" }).optional(),
});

const eventsQuery = z.object({
  alertId: alertId.optional(),
  before: alertEventCursor.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ALERT_EVENT_LIMIT, { message: `Ask for at most ${ALERT_EVENT_LIMIT} events at once` })
    .optional(),
});

/**
 * Alerts, for anyone signed in: listing the ones they see (every public one and their own
 * private ones), all of them or those on one saved query, making one on a saved query, changing it, deleting it, and the events of their
 * state changing, newest first, a page at a time, with how many of those are new to them since
 * they last looked and a way to mark them seen. Viewers make private alerts only; editors and admins can also
 * share them with everyone and change any public one.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/alerts",
    access: "user",
    handler: async (c, user) => {
      const { savedQueryId } = parseRequest(listQuery, c.req.query());
      return c.json({ alerts: await listAlerts(user, savedQueryId) });
    },
  },
  {
    method: "post",
    path: "/api/alerts",
    access: "user",
    handler: async (c, user) => {
      const input = parseRequest(createAlertRequest, await readBody(c));
      return c.json(await createAlert(input, user), 201);
    },
  },
  {
    method: "get",
    path: "/api/alerts/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(alertParams, c.req.param());
      return c.json(await getAlert(id, user));
    },
  },
  {
    method: "patch",
    path: "/api/alerts/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(alertParams, c.req.param());
      const changes = parseRequest(updateAlertRequest, await readBody(c));
      return c.json(await updateAlert(id, changes, user));
    },
  },
  {
    method: "delete",
    path: "/api/alerts/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(alertParams, c.req.param());
      await deleteAlert(id, user);
      return c.body(null, 204);
    },
  },
  {
    method: "get",
    path: "/api/alert-events",
    access: "user",
    handler: async (c, user) => {
      return c.json(await listAlertEvents(user, parseRequest(eventsQuery, c.req.query())));
    },
  },
  {
    method: "get",
    path: "/api/alert-events/unread",
    access: "user",
    handler: async (c, user) => c.json(await getUnreadActivity(user)),
  },
  {
    method: "post",
    path: "/api/alert-events/seen",
    access: "user",
    handler: async (c, user) => {
      const { at } = parseRequest(markActivitySeenRequest, await readBody(c));
      return c.json(await markActivitySeen(user, at));
    },
  },
];
