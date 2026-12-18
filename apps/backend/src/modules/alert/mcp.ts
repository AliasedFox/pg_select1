import { alert, alertEvent, createAlertRequest, updateAlertRequest } from "@pg_select1/shared";
import { z } from "zod";

import { type McpTools, register, tool } from "../../mcp";
import {
  createAlert,
  deleteAlert,
  getAlert,
  listAlertEvents,
  listAlerts,
  updateAlert,
} from "./service";

const alertId = z
  .uuid({ message: "There's no such alert" })
  .describe(`The alert's id, from ${tool.listAlerts}`);

// What each alert tool says about the fields it takes, so a client fills them in right.
const alertFields =
  `\`savedQueryId\` is the saved query it runs, from ${tool.listSavedQueries}, read-only ` +
  `like ${tool.runSavedQuery}. \`intervalMinutes\` is how often: 5, 15, 30, 60, 240 or 1440. ` +
  "`triggerWhen` is `rows` to trigger when the query answers any rows, or `empty` when it " +
  "answers none. `scope` is `private` (only you see it) or `public` (everyone signed in; only " +
  "editors and admins can share one, and only on a public query). It's recorded as an event " +
  "only when it goes from fine to triggered, back to fine (resolved), or its query starts " +
  "failing; there are no notifications yet.";

/** Registers the MCP tools that list, get, make, change and delete alerts, and list their events. */
export const tools: McpTools = (server, user) => {
  register(
    server,
    tool.listAlerts,
    {
      title: "List alerts",
      description:
        "Lists the alerts in pg_select1 that you see, by name: every public one and your " +
        "private ones, each with its saved query, how often it runs, when it triggers, how " +
        "its last run went and whether you can change it.",
      outputSchema: z.object({ alerts: z.array(alert) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({ alerts: await listAlerts(user) }),
  );

  register(
    server,
    tool.getAlert,
    {
      title: "Get alert",
      description:
        "Answers one alert: its saved query, how often it runs, when it triggers, and how its " +
        `last run went. ${tool.listAlertEvents} answers what it did before.`,
      inputSchema: z.object({ id: alertId }),
      outputSchema: alert,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) => getAlert(id, user),
  );

  register(
    server,
    tool.createAlert,
    {
      title: "Create alert",
      description:
        "Makes an alert on a saved query you see, private unless `scope` says public. It " +
        `first runs within 5 minutes. ${alertFields}`,
      inputSchema: createAlertRequest,
      outputSchema: alert,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (input) => createAlert(input, user),
  );

  register(
    server,
    tool.updateAlert,
    {
      title: "Update alert",
      description:
        "Changes the fields given of an alert you can change. Changing its query or " +
        "`triggerWhen` starts it again, as one not yet run. Only its owner can change its " +
        `\`scope\`. ${alertFields}`,
      inputSchema: updateAlertRequest.extend({ id: alertId }),
      outputSchema: alert,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id, ...changes }) => updateAlert(id, changes, user),
  );

  register(
    server,
    tool.deleteAlert,
    {
      title: "Delete alert",
      description: "Deletes an alert you can change, for good, with its events. Its query stays.",
      inputSchema: z.object({ id: alertId }),
      outputSchema: z.object({ deleted: z.string() }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      await deleteAlert(id, user);
      return { deleted: id };
    },
  );

  register(
    server,
    tool.listAlertEvents,
    {
      title: "List alert events",
      description:
        "Lists the latest events of the alerts you see, or of one with `alertId`, newest " +
        "first, up to 200: each time one triggered, with how many rows its query answered, " +
        "resolved, or its query started failing, with the error.",
      inputSchema: z.object({ alertId: alertId.optional() }),
      outputSchema: z.object({ events: z.array(alertEvent) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ alertId: id }) => ({ events: await listAlertEvents(user, id) }),
  );
};
