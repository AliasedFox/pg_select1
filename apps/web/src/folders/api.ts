import {
  type CreateFolderRequest,
  type Folder,
  folder,
  folderList,
  type UpdateFolderRequest,
} from "@pg_select1/shared";

import { callApi, sendApi } from "@/lib/api";

/** Asks the API for the folders the signed-in user sees, of every kind, by name. */
export async function fetchFolders(): Promise<Folder[]> {
  const { folders } = await callApi("GET", "/api/folders", folderList);
  return folders;
}

/** Makes a folder of saved queries, of dashboards or of alerts. */
export function createFolder(input: CreateFolderRequest): Promise<Folder> {
  return callApi("POST", "/api/folders", folder, input);
}

/** Renames a folder, or moves it into another one or to the top. */
export function updateFolder(id: string, changes: UpdateFolderRequest): Promise<Folder> {
  return callApi("PATCH", `/api/folders/${id}`, folder, changes);
}

/** Deletes a folder, which the API does only once it's empty. */
export async function deleteFolder(id: string): Promise<void> {
  await sendApi("DELETE", `/api/folders/${id}`);
}
