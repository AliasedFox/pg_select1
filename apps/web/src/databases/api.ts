import {
  type Database,
  database,
  databaseList,
  type CreateDatabaseRequest,
  type TestDatabaseRequest,
  type TestConnectionResult,
  testConnectionResult,
  type UpdateDatabaseRequest,
} from "@pg_select1/shared";

import { callApi, sendApi } from "@/lib/api";

/** Asks the API for every database, by name. Admins only. */
export async function fetchDatabases(): Promise<Database[]> {
  const { databases } = await callApi("GET", "/api/databases", databaseList);
  return databases;
}

/** Adds a database. */
export function createDatabase(input: CreateDatabaseRequest): Promise<Database> {
  return callApi("POST", "/api/databases", database, input);
}

/** Changes a database's settings, password or visibility. */
export function updateDatabase(id: string, changes: UpdateDatabaseRequest): Promise<Database> {
  return callApi("PATCH", `/api/databases/${id}`, database, changes);
}

/** Deletes a database. */
export async function deleteDatabase(id: string): Promise<void> {
  await sendApi("DELETE", `/api/databases/${id}`);
}

/** Tries connecting to a saved database from pg_select1's server. */
export function testDatabase(id: string): Promise<TestConnectionResult> {
  return callApi("POST", `/api/databases/${id}/test`, testConnectionResult);
}

/** Tries connecting with settings that may not be saved yet, as a form has them. */
export function testSettings(input: TestDatabaseRequest): Promise<TestConnectionResult> {
  return callApi("POST", "/api/databases/test", testConnectionResult, input);
}
