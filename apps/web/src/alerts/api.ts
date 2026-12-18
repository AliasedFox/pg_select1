import {
  type Alert,
  alert,
  type AlertEvent,
  alertEventList,
  alertList,
  type CreateAlertRequest,
  type UpdateAlertRequest,
} from "@pg_select1/shared";

import { callApi, sendApi } from "@/lib/api";

/** Asks the API for the alerts the signed-in user sees, by name. */
export async function fetchAlerts(): Promise<Alert[]> {
  const { alerts } = await callApi("GET", "/api/alerts", alertList);
  return alerts;
}

/** Asks the API for the alerts the signed-in user sees that run one saved query, by name. */
export async function fetchAlertsOn(savedQueryId: string): Promise<Alert[]> {
  const path = `/api/alerts?savedQueryId=${encodeURIComponent(savedQueryId)}`;
  const { alerts } = await callApi("GET", path, alertList);
  return alerts;
}

/** Makes an alert on a saved query. */
export function createAlert(input: CreateAlertRequest): Promise<Alert> {
  return callApi("POST", "/api/alerts", alert, input);
}

/**
 * Changes an alert's name, who sees it, its query, how often it runs or when it triggers.
 * Changing its query or condition starts it again, as one not yet run.
 */
export function updateAlert(id: string, changes: UpdateAlertRequest): Promise<Alert> {
  return callApi("PATCH", `/api/alerts/${id}`, alert, changes);
}

/** Deletes an alert, with its events. Its saved query stays. */
export async function deleteAlert(id: string): Promise<void> {
  await sendApi("DELETE", `/api/alerts/${id}`);
}

/** Asks the API for the latest events of the alerts the signed-in user sees, newest first. */
export async function fetchAlertEvents(): Promise<AlertEvent[]> {
  const { events } = await callApi("GET", "/api/alert-events", alertEventList);
  return events;
}
