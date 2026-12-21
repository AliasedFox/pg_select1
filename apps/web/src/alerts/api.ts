import {
  type Alert,
  alert,
  alertEventList,
  type AlertEventList,
  alertList,
  type CreateAlertRequest,
  type UnreadActivity,
  unreadActivity,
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

/** How many more events the activity page loads each time it's scrolled to its end. */
export const ALERT_EVENT_PAGE = 100;

/**
 * Asks the API for the latest events of the alerts the signed-in user sees, newest first: the
 * first page, as many as the API answers at once, or, given a page's `next` as `before`, the
 * {@link ALERT_EVENT_PAGE} before it, with where the ones before those start.
 */
export async function fetchAlertEvents(before?: string): Promise<AlertEventList> {
  const query = before
    ? `?${new URLSearchParams({ before, limit: String(ALERT_EVENT_PAGE) })}`
    : "";
  return callApi("GET", `/api/alert-events${query}`, alertEventList);
}

/**
 * Asks the API how many events of the alerts the signed-in user sees are new since they last
 * looked at the activity page, and when the newest they saw there was made.
 */
export function fetchUnreadActivity(): Promise<UnreadActivity> {
  return callApi("GET", "/api/alert-events/unread", unreadActivity);
}

/**
 * Tells the API the signed-in user has seen the events made up to `at`, answering how many are
 * still new. Use {@link markActivitySeen} from `./unread`, which tells the bell too.
 */
export function sendActivitySeen(at: string): Promise<UnreadActivity> {
  return callApi("POST", "/api/alert-events/seen", unreadActivity, { at });
}
