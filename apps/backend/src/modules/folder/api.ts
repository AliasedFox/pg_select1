import { createFolderRequest, updateFolderRequest } from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import { createFolder, deleteFolder, listFolders, updateFolder } from "./service";

const folderParams = z.object({ id: z.uuid({ message: "There's no such folder" }) });

/**
 * Folders of saved queries, of dashboards and of alerts, for anyone signed in: listing the ones they see
 * (every public one and their own private ones), making one, renaming or moving it, and
 * deleting it once it's empty. Who may make and change public ones goes as for saved queries.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/folders",
    access: "user",
    handler: async (c, user) => {
      return c.json({ folders: await listFolders(user) });
    },
  },
  {
    method: "post",
    path: "/api/folders",
    access: "user",
    handler: async (c, user) => {
      const input = parseRequest(createFolderRequest, await readBody(c));
      return c.json(await createFolder(input, user), 201);
    },
  },
  {
    method: "patch",
    path: "/api/folders/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(folderParams, c.req.param());
      const changes = parseRequest(updateFolderRequest, await readBody(c));
      return c.json(await updateFolder(id, changes, user));
    },
  },
  {
    method: "delete",
    path: "/api/folders/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(folderParams, c.req.param());
      await deleteFolder(id, user);
      return c.body(null, 204);
    },
  },
];
