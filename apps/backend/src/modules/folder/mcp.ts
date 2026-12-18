import { createFolderRequest, type Folder, folder, updateFolderRequest } from "@pg_select1/shared";
import { z } from "zod";

import type { SessionUser } from "../../auth";
import { type McpTools, register, tool } from "../../mcp";
import { createFolder, deleteFolder, listFolders, updateFolder } from "./service";

const folderId = z
  .uuid({ message: "There's no such folder" })
  .describe(`The folder's id, from ${tool.listFolders}`);

/** The folder a saved query, dashboard or alert goes in, as the tools that make and change one take it. */
export const folderToPutIn = folderId
  .nullable()
  .describe(
    `The folder to put it in, from ${tool.listFolders}: one of its kind and scope that you can ` +
      "change, or null for the top",
  );

/**
 * The folder a saved query, dashboard or alert is in, by name, which the tools answer beside its
 * `folderId`.
 */
export const folderPath = z
  .string()
  .nullable()
  .describe(
    "The folder it's in, by its name after those of the folders it's in, like " +
      "`Reports / Chat`; null at the top",
  );

const folderWithPath = folder.extend({
  path: z.string().describe("Its name after those of the folders it's in, like `Reports / Chat`"),
});

/** Each of `folders` by id, with its path: its name after those of the folders it's in. */
export function folderPaths(folders: Folder[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const paths = new Map<string, string>();
  for (const f of folders) {
    const names: string[] = [];
    const seen = new Set<string>();
    // A loop, which only a hand-written row would make, ends the climb.
    for (let at: Folder | undefined = f; at && !seen.has(at.id);) {
      seen.add(at.id);
      names.unshift(at.name);
      at = at.parentId === null ? undefined : byId.get(at.parentId);
    }
    paths.set(f.id, names.join(" / "));
  }
  return paths;
}

/**
 * Answers `item` with the path of its folder, from {@link folderPaths}. Its folder is always one
 * its viewer sees, being of its scope and, when private, its owner's.
 */
export function located<T extends { folderId: string | null }>(
  item: T,
  paths: Map<string, string>,
) {
  return {
    ...item,
    folderPath: item.folderId === null ? null : (paths.get(item.folderId) ?? null),
  };
}

/** Answers a saved query, dashboard or alert `user` sees, with the path of its folder. */
export async function withFolder<T extends { folderId: string | null }>(
  item: Promise<T>,
  user: SessionUser,
) {
  const [found, folders] = await Promise.all([item, listFolders(user)]);
  return located(found, folderPaths(folders));
}

/** Registers the MCP tools that list, make, rename, move and delete folders. */
export const tools: McpTools = (server, user) => {
  register(
    server,
    tool.listFolders,
    {
      title: "List folders",
      description:
        "Lists the folders in pg_select1 that you see, by name: every public one and your " +
        "private ones. Each holds saved queries (`kind` `query`), dashboards (`dashboard`) or " +
        "alerts (`alert`) of its own `scope` only, and folders of the same kind and scope; `parentId` is the " +
        "folder it's in, null at the top, and `path` its name after theirs. `canEdit` is " +
        "whether you can rename, move or delete it and put things in it.",
      outputSchema: z.object({ folders: z.array(folderWithPath) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const folders = await listFolders(user);
      const paths = folderPaths(folders);
      return { folders: folders.map((f) => ({ ...f, path: paths.get(f.id) ?? f.name })) };
    },
  );

  register(
    server,
    tool.createFolder,
    {
      title: "Create folder",
      description:
        "Makes a folder of saved queries (`kind` `query`), dashboards (`dashboard`) or alerts " +
        "(`alert`), at the top or in `parentId`, a folder of the same kind and scope from " +
        `${tool.listFolders}. ` +
        "`scope` is `private`, for your own queries, dashboards or alerts, or `public`, for those " +
        "shared with everyone, which only editors and admins can make; it can't change " +
        "afterwards. The queries you save here are private, so they go in private folders.",
      inputSchema: createFolderRequest.extend({
        parentId: folderToPutIn
          .default(null)
          .describe(`The folder to make it in, from ${tool.listFolders}, or null for the top`),
      }),
      outputSchema: folder,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (input) => createFolder(input, user),
  );

  register(
    server,
    tool.updateFolder,
    {
      title: "Update folder",
      description:
        "Renames a folder you can change, or moves it, with everything in it, into another " +
        "folder of the same kind and scope, not inside itself, or to the top with a null " +
        "`parentId`. Its kind and scope never change.",
      inputSchema: updateFolderRequest.extend({
        id: folderId,
        parentId: folderToPutIn
          .optional()
          .describe(`The folder to move it into, from ${tool.listFolders}, or null for the top`),
      }),
      outputSchema: folder,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id, ...changes }) => updateFolder(id, changes, user),
  );

  register(
    server,
    tool.deleteFolder,
    {
      title: "Delete folder",
      description:
        "Deletes a folder you can change, once it's empty: move its folders, queries, " +
        `dashboards or alerts out first, with ${tool.updateFolder}, ${tool.updateSavedQuery}, ` +
        `${tool.updateDashboard} or ${tool.updateAlert}.`,
      inputSchema: z.object({ id: folderId }),
      outputSchema: z.object({ deleted: z.string() }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      await deleteFolder(id, user);
      return { deleted: id };
    },
  );
};
