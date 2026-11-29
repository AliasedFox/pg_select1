import {
  type CreateSavedQueryRequest,
  type SavedQuery,
  savedQuery,
  savedQueryList,
  type UpdateSavedQueryRequest,
} from "@pg_select1/shared";

import { MULTI_DATABASE } from "@/explore/DatabaseSelect";
import { callApi, sendApi } from "@/lib/api";

/** Asks the API for the saved queries the signed-in user sees, by name. */
export async function fetchSavedQueries(): Promise<SavedQuery[]> {
  const { savedQueries } = await callApi("GET", "/api/saved-queries", savedQueryList);
  return savedQueries;
}

/** Asks the API for one saved query. */
export function fetchSavedQuery(id: string): Promise<SavedQuery> {
  return callApi("GET", `/api/saved-queries/${id}`, savedQuery);
}

/** Saves a query. */
export function createSavedQuery(input: CreateSavedQueryRequest): Promise<SavedQuery> {
  return callApi("POST", "/api/saved-queries", savedQuery, input);
}

/** Changes a saved query's name, description, SQL, where it runs, who sees it or how it's shown. */
export function updateSavedQuery(
  id: string,
  changes: UpdateSavedQueryRequest,
): Promise<SavedQuery> {
  return callApi("PATCH", `/api/saved-queries/${id}`, savedQuery, changes);
}

/** Deletes a saved query. */
export async function deleteSavedQuery(id: string): Promise<void> {
  await sendApi("DELETE", `/api/saved-queries/${id}`);
}

/**
 * The explorer's address on a database, by its name, or on every one at once for
 * {@link MULTI_DATABASE}, with a saved query open or not.
 */
export function explorePath(database: string | undefined, queryId: string | null): string {
  const params = new URLSearchParams(
    database && database !== MULTI_DATABASE ? { connection: database } : {},
  );
  if (queryId) params.set("query", queryId);
  const search = params.toString();
  // `?multi` by itself, not `?multi=`.
  if (database === MULTI_DATABASE) return `/explore?multi${search ? `&${search}` : ""}`;
  return search ? `/explore?${search}` : "/explore";
}

/**
 * The explorer's address with a saved query open, on every database for a multi-database one,
 * else on its connection if it has one.
 */
export function explorePathOf(query: SavedQuery): string {
  return explorePath(query.fdw ? MULTI_DATABASE : query.connection?.name, query.id);
}

/**
 * Where a saved query runs, as the explorer says where a run goes: a connection's id, or
 * {@link MULTI_DATABASE} for every database at once. `undefined` when its connection was
 * deleted or isn't one the signed-in user can explore.
 */
export function placeOf(query: SavedQuery): string | undefined {
  return query.fdw ? MULTI_DATABASE : query.connection?.id;
}

/**
 * How the API takes where a query runs, from where the explorer runs it: a connection's id, or
 * {@link MULTI_DATABASE} for every database at once.
 */
export function placeFor(on: string): { fdw: boolean; connectionId: string | null } {
  return on === MULTI_DATABASE
    ? { fdw: true, connectionId: null }
    : { fdw: false, connectionId: on };
}
