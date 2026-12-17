import {
  type CreateSavedQueryRequest,
  type SavedQuery,
  savedQuery,
  savedQueryList,
  type SavedQueryRevision,
  savedQueryRevisionList,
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

/**
 * Changes a saved query's name, description, SQL, who sees it or how it's shown, or gives one
 * whose database was deleted another to run on.
 */
export function updateSavedQuery(
  id: string,
  changes: UpdateSavedQueryRequest,
): Promise<SavedQuery> {
  return callApi("PATCH", `/api/saved-queries/${id}`, savedQuery, changes);
}

/** Asks the API for a saved query's history, newest first. */
export async function fetchSavedQueryRevisions(id: string): Promise<SavedQueryRevision[]> {
  const { revisions } = await callApi(
    "GET",
    `/api/saved-queries/${id}/revisions`,
    savedQueryRevisionList,
  );
  return revisions;
}

/** Sets a saved query's field back to its value in one revision, which adds one on top. */
export function restoreSavedQueryRevision(id: string, revisionId: string): Promise<SavedQuery> {
  return callApi("POST", `/api/saved-queries/${id}/revisions/${revisionId}/restore`, savedQuery);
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
    database && database !== MULTI_DATABASE ? { database: database } : {},
  );
  if (queryId) params.set("query", queryId);
  const search = params.toString();
  // `?multi` by itself, not `?multi=`.
  if (database === MULTI_DATABASE) return `/explore?multi${search ? `&${search}` : ""}`;
  return search ? `/explore?${search}` : "/explore";
}

/**
 * The explorer's address with a saved query open, on every database for a multi-database one,
 * else on its database if it has one.
 */
export function explorePathOf(query: SavedQuery): string {
  return explorePath(query.fdw ? MULTI_DATABASE : query.database?.name, query.id);
}

/**
 * Where a saved query runs, as the explorer says where a run goes: a database's id, or
 * {@link MULTI_DATABASE} for every database at once. `undefined` when its database was
 * deleted or isn't one the signed-in user can explore.
 */
export function placeOf(query: SavedQuery): string | undefined {
  return query.fdw ? MULTI_DATABASE : query.database?.id;
}

/**
 * How the API takes where a query runs, from where the explorer runs it: a database's id, or
 * {@link MULTI_DATABASE} for every database at once.
 */
export function placeFor(on: string): { fdw: boolean; databaseId: string | null } {
  return on === MULTI_DATABASE ? { fdw: true, databaseId: null } : { fdw: false, databaseId: on };
}
